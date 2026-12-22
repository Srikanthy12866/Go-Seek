const fs = require('node:fs/promises');
const path = require('node:path');
const { isLinux, isWindows, readSafely, execFileAsync } = require('./platform.cjs');

const SAFE_DEVICE = /^(\/dev\/[A-Za-z0-9/_-]+|\\\\\.\\PhysicalDrive\d+)$/;

/** Extracts the commonly used health fields from `smartctl -j -a` JSON output. */
function parseSmartctlJson(json = {}) {
  const attrs = json.ata_smart_attributes?.table || [];
  const attr = (id) => attrs.find((a) => a.id === id);
  const raw = (id) => {
    const a = attr(id);
    return a && Number.isFinite(a.raw?.value) ? a.raw.value : null;
  };
  const nvme = json.nvme_smart_health_information_log || null;
  return {
    model: json.model_name || null,
    serial: json.serial_number || null,
    firmware: json.firmware_version || null,
    protocol: json.device?.protocol || null,
    passed: typeof json.smart_status?.passed === 'boolean' ? json.smart_status.passed : null,
    temperatureC: json.temperature?.current ?? nvme?.temperature ?? null,
    powerOnHours: json.power_on_time?.hours ?? nvme?.power_on_hours ?? null,
    powerCycles: json.power_cycle_count ?? nvme?.power_cycles ?? null,
    reallocatedSectors: raw(5),
    pendingSectors: raw(197),
    uncorrectableSectors: raw(198),
    crcErrors: raw(199),
    percentageUsed: nvme?.percentage_used ?? null,
    availableSpare: nvme?.available_spare ?? null,
    availableSpareThreshold: nvme?.available_spare_threshold ?? null,
    mediaErrors: nvme?.media_errors ?? null,
    unsafeShutdowns: nvme?.unsafe_shutdowns ?? null,
    criticalWarning: nvme?.critical_warning ?? null,
    dataWrittenBytes: Number.isFinite(nvme?.data_units_written) ? nvme.data_units_written * 512000 : null,
    attributes: attrs.map((a) => ({
      id: a.id,
      name: a.name,
      value: a.value,
      worst: a.worst,
      threshold: a.thresh,
      raw: a.raw?.string ?? a.raw?.value ?? null,
      failing: Boolean(a.when_failed),
    })),
  };
}

/** Rolls the raw health fields up into a single assessment with human-readable reasons. */
function assessSmart(disk = {}) {
  const reasons = [];
  let level = 0; // 0 healthy, 1 warning, 2 failing
  const bump = (l, reason) => { level = Math.max(level, l); reasons.push(reason); };

  if (disk.passed === false) bump(2, 'Drive reports overall SMART self-assessment FAILED');
  if (/predicted failure|fail/i.test(disk.smartStatus || '')) bump(2, `OS reports SMART status: ${disk.smartStatus}`);
  if (disk.criticalWarning > 0) bump(2, `NVMe critical warning flag set (0x${Number(disk.criticalWarning).toString(16)})`);
  if (Number.isFinite(disk.availableSpare) && Number.isFinite(disk.availableSpareThreshold) && disk.availableSpare <= disk.availableSpareThreshold) bump(2, `Available spare ${disk.availableSpare}% is at or below threshold ${disk.availableSpareThreshold}%`);
  if (disk.mediaErrors > 0) bump(1, `${disk.mediaErrors} media / data integrity errors recorded`);
  if (disk.percentageUsed >= 100) bump(2, `Rated endurance exhausted (${disk.percentageUsed}% used)`);
  else if (disk.percentageUsed >= 80) bump(1, `${disk.percentageUsed}% of rated endurance used`);
  if (disk.reallocatedSectors > 0) bump(disk.reallocatedSectors > 50 ? 2 : 1, `${disk.reallocatedSectors} reallocated sectors`);
  if (disk.pendingSectors > 0) bump(1, `${disk.pendingSectors} sectors pending reallocation`);
  if (disk.uncorrectableSectors > 0) bump(2, `${disk.uncorrectableSectors} uncorrectable sectors`);
  if (disk.crcErrors > 0) bump(1, `${disk.crcErrors} interface CRC errors (check cable/connector)`);
  if (Number.isFinite(disk.temperatureC) && disk.temperatureC >= 70) bump(1, `Drive temperature high (${disk.temperatureC} °C)`);
  (disk.attributes || []).filter((a) => a.failing).forEach((a) => bump(2, `Attribute ${a.name} has failed`));

  const hasData = disk.passed != null || disk.smartStatus || disk.percentageUsed != null || disk.reallocatedSectors != null || disk.temperatureC != null;
  const assessment = !hasData ? 'unknown' : ['healthy', 'warning', 'failing'][level];
  if (assessment === 'healthy') reasons.push('No SMART warnings reported');
  return { assessment, reasons };
}

/**
 * Reads NVMe controller model names and hwmon temperatures from Linux `/sys/class/nvme`.
 * @returns {Promise<Array<object>>} NVMe sysfs entries, or `[]` on non-Linux.
 */
async function readLinuxNvmeSysfs() {
  if (!isLinux) return [];
  const controllers = await readSafely(() => fs.readdir('/sys/class/nvme'), []);
  return Promise.all(controllers.map(async (controller) => {
    const dir = path.join('/sys/class/nvme', controller);
    const hwmons = await readSafely(() => fs.readdir(path.join(dir, 'device', 'hwmon')), []);
    let temperatureC = null;
    for (const h of hwmons) {
      const milli = await readSafely(() => fs.readFile(path.join(dir, 'device', 'hwmon', h, 'temp1_input'), 'utf8').then((v) => Number(v.trim())), null);
      if (Number.isFinite(milli)) { temperatureC = milli / 1000; break; }
    }
    if (temperatureC == null) {
      const hw = await readSafely(() => fs.readdir(dir), []);
      for (const h of hw.filter((d) => d.startsWith('hwmon'))) {
        const milli = await readSafely(() => fs.readFile(path.join(dir, h, 'temp1_input'), 'utf8').then((v) => Number(v.trim())), null);
        if (Number.isFinite(milli)) { temperatureC = milli / 1000; break; }
      }
    }
    const model = await readSafely(() => fs.readFile(path.join(dir, 'model'), 'utf8').then((v) => v.trim()), null);
    return { controller, model, temperatureC };
  }));
}

/**
 * Invokes `smartctl -j -a` on a validated block device path and returns parsed JSON or an error descriptor.
 * @param {string} device - Block device path (e.g. `/dev/nvme0n1`).
 * @returns {Promise<{ json?: object, error?: string, missingTool?: boolean }>} Command result.
 */
async function trySmartctl(device) {
  if (!SAFE_DEVICE.test(device)) return { error: 'Unsupported device path' };
  try {
    const { stdout } = await execFileAsync('smartctl', ['-j', '-a', device], { timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
    return { json: JSON.parse(stdout) };
  } catch (error) {
    // smartctl uses non-zero exit codes as a bitmask even on success; stdout may still hold JSON.
    if (error?.stdout) {
      try {
        const json = JSON.parse(error.stdout);
        const messages = (json.smartctl?.messages || []).map((m) => m.string).join('; ');
        if (json.smart_status || json.ata_smart_attributes || json.nvme_smart_health_information_log) return { json };
        if (/permission denied|operation not permitted|open device/i.test(messages)) return { error: 'smartctl needs administrator privileges to read this drive' };
        return { error: messages || 'smartctl returned no SMART data' };
      } catch (_) { /* fall through */ }
    }
    if (error?.code === 'ENOENT') return { error: 'smartctl (smartmontools) is not installed', missingTool: true };
    return { error: error?.message || 'smartctl failed' };
  }
}

/**
 * Queries Windows `Get-StorageReliabilityCounter` via PowerShell for per-disk wear and temperature metrics.
 * @returns {Promise<Array<object>>} Reliability records, or `[]` on non-Windows or error.
 */
async function readWindowsReliability() {
  if (!isWindows) return [];
  const script = 'Get-PhysicalDisk | ForEach-Object { $r = $_ | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue; [pscustomobject]@{ DeviceId=$_.DeviceId; FriendlyName=$_.FriendlyName; HealthStatus=[string]$_.HealthStatus; MediaType=[string]$_.MediaType; Temperature=$r.Temperature; Wear=$r.Wear; PowerOnHours=$r.PowerOnHours; ReadErrorsUncorrected=$r.ReadErrorsUncorrected; StartStopCycleCount=$r.StartStopCycleCount } } | ConvertTo-Json -Compress';
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 20000, windowsHide: true });
    const parsed = JSON.parse(stdout || '[]');
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (_) {
    return [];
  }
}

/**
 * Disk SMART health. Sources (best available first): smartctl JSON, Windows storage
 * reliability counters, Linux NVMe sysfs/hwmon, and the OS SMART status flag.
 */
async function getSmartHealth({ si }) {
  const [layout, blockDevices, nvmeSysfs, winReliability] = await Promise.all([
    readSafely(() => si.diskLayout(), []),
    readSafely(() => si.blockDevices(), []),
    readLinuxNvmeSysfs(),
    readWindowsReliability(),
  ]);

  const disks = [];
  let toolMissing = false;
  let permissionLimited = false;

  for (const [index, disk] of (layout || []).entries()) {
    const device = disk.device || (isLinux ? `/dev/${blockDevices.find((b) => b.type === 'disk' && b.model === disk.name)?.name || ''}` : null);
    let parsed = {};
    let source = 'os-status';
    let note = null;

    if (!isWindows && device && device !== '/dev/') {
      const result = await trySmartctl(device);
      if (result.json) { parsed = parseSmartctlJson(result.json); source = 'smartctl'; }
      else {
        note = result.error;
        if (result.missingTool) toolMissing = true;
        if (/privilege/i.test(result.error || '')) permissionLimited = true;
      }
    }

    if (isWindows) {
      const rel = winReliability[index] || winReliability.find((r) => r.FriendlyName === disk.name);
      if (rel) {
        source = 'windows-reliability';
        parsed = {
          temperatureC: rel.Temperature || null,
          percentageUsed: Number.isFinite(rel.Wear) ? rel.Wear : null,
          powerOnHours: rel.PowerOnHours || null,
          uncorrectableSectors: rel.ReadErrorsUncorrected || null,
          powerCycles: rel.StartStopCycleCount || null,
          smartStatus: rel.HealthStatus,
        };
      }
    }

    if (parsed.temperatureC == null) {
      const nvme = nvmeSysfs.find((n) => n.model && disk.name && n.model.trim() === disk.name.trim()) || (disk.type === 'NVMe' ? nvmeSysfs[0] : null);
      if (nvme?.temperatureC != null) parsed.temperatureC = nvme.temperatureC;
      else if (Number.isFinite(disk.temperature) && disk.temperature > 0) parsed.temperatureC = disk.temperature;
    }

    const merged = {
      device: device && device !== '/dev/' ? device : null,
      name: disk.name || parsed.model || `Disk ${index + 1}`,
      vendor: disk.vendor || null,
      type: disk.type || null,
      interfaceType: disk.interfaceType || null,
      sizeBytes: Number.isFinite(disk.size) ? disk.size : null,
      firmware: parsed.firmware || disk.firmwareRevision || null,
      serial: parsed.serial || disk.serialNum || null,
      smartStatus: parsed.smartStatus || disk.smartStatus || null,
      source,
      note,
      ...parsed,
    };
    merged.name = disk.name || parsed.model || merged.name;
    disks.push({ ...merged, ...assessSmart(merged) });
  }

  return {
    capturedAt: Date.now(),
    disks,
    toolMissing,
    permissionLimited,
    guidance: toolMissing
      ? 'Install smartmontools (e.g. "sudo apt install smartmontools") for full SMART attributes.'
      : permissionLimited
        ? 'Full SMART attributes require elevated access. Run "sudo smartctl -a <device>" or grant the app access to the block device.'
        : null,
  };
}

module.exports = { getSmartHealth, parseSmartctlJson, assessSmart };
