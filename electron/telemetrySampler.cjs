const fs = require('node:fs/promises');
const path = require('node:path');
const { isLinux, readSafely } = require('./platform.cjs');

const EXCLUDED_FS_TYPES = new Set(['squashfs', 'tmpfs', 'devtmpfs', 'overlay', 'iso9660', 'ramfs', 'efivarfs', 'autofs']);

/** Returns the input number if finite, otherwise `null`. */
const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);
/** Rounds a finite number to `digits` decimal places, returning `null` for non-finite values. */
const round = (value, digits = 1) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null);

/** Reads amdgpu-style busy percentage and hwmon temperature for DRM cards (Linux only, cheap sysfs reads). */
async function readLinuxDrmGpu() {
  if (!isLinux) return null;
  const cards = (await readSafely(() => fs.readdir('/sys/class/drm'), [])).filter((name) => /^card\d+$/.test(name));
  for (const card of cards) {
    const deviceDir = path.join('/sys/class/drm', card, 'device');
    const busy = await readSafely(() => fs.readFile(path.join(deviceDir, 'gpu_busy_percent'), 'utf8').then((v) => Number(v.trim())), null);
    const hwmons = await readSafely(() => fs.readdir(path.join(deviceDir, 'hwmon')), []);
    let temp = null;
    for (const hwmon of hwmons) {
      const milli = await readSafely(() => fs.readFile(path.join(deviceDir, 'hwmon', hwmon, 'temp1_input'), 'utf8').then((v) => Number(v.trim())), null);
      if (Number.isFinite(milli)) { temp = milli / 1000; break; }
    }
    const [vramUsed, vramTotal] = await Promise.all([
      readSafely(() => fs.readFile(path.join(deviceDir, 'mem_info_vram_used'), 'utf8').then((v) => Number(v.trim())), null),
      readSafely(() => fs.readFile(path.join(deviceDir, 'mem_info_vram_total'), 'utf8').then((v) => Number(v.trim())), null),
    ]);
    if (Number.isFinite(busy) || Number.isFinite(temp)) {
      return {
        load: finiteOrNull(busy),
        temp: round(temp),
        memUsedPct: Number.isFinite(vramUsed) && vramTotal > 0 ? round((vramUsed / vramTotal) * 100) : null,
      };
    }
  }
  return null;
}

/**
 * Extracts utilization, temperature, and VRAM usage percentage from the busiest GPU controller.
 * @param {object} graphics - `systeminformation.graphics()` result.
 * @returns {{ load: number|null, temp: number|null, memUsedPct: number|null }|null} Primary GPU metrics or `null`.
 */
function pickGpuFromGraphics(graphics) {
  const controllers = (graphics?.controllers || []).filter((c) => Number.isFinite(c.utilizationGpu) || Number.isFinite(c.temperatureGpu));
  if (!controllers.length) return null;
  const gpu = controllers.sort((a, b) => (b.utilizationGpu || 0) - (a.utilizationGpu || 0))[0];
  return {
    load: finiteOrNull(gpu.utilizationGpu),
    temp: finiteOrNull(gpu.temperatureGpu),
    memUsedPct: Number.isFinite(gpu.memoryUsed) && gpu.memoryTotal > 0 ? round((gpu.memoryUsed / gpu.memoryTotal) * 100) : null,
  };
}

/**
 * Computes the highest usage percentage among real local filesystems larger than 1 GiB.
 * @param {Array<object>} [filesystems=[]] - `systeminformation.fsSize()` entries.
 * @returns {number|null} Maximum usage percentage, or `null` if none qualify.
 */
function maxFilesystemUse(filesystems = []) {
  const relevant = filesystems.filter((f) => f && f.size > 1024 ** 3 && !EXCLUDED_FS_TYPES.has(String(f.type).toLowerCase()) && !String(f.mount || '').startsWith('/snap'));
  if (!relevant.length) return null;
  return round(Math.max(...relevant.map((f) => (Number.isFinite(f.use) ? f.use : (f.used / f.size) * 100))));
}

/**
 * Background telemetry sampler. Keeps a fixed-size ring buffer of compact samples
 * that power historical charts, alerts and anomaly detection.
 */
function createTelemetrySampler({
  si,
  readFans = async () => [],
  readPlugins = async () => ({}),
  intervalMs = 2000,
  capacity = 1800,
  onSample = () => {},
  now = () => Date.now(),
} = {}) {
  const history = [];
  let timer = null;
  let tick = 0;
  let sampling = false;
  let lastGpu = null;
  let lastDiskMaxUsed = null;

  /** Collects a single telemetry sample across CPU, GPU, memory, disk, network, battery, fans, and plugins. */
  async function sample() {
    const slowTick = tick % 5 === 0; // GPU via vendor tools is expensive (nvidia-smi)
    const fsTick = tick % 15 === 0;
    tick += 1;

    const [load, speed, temp, mem, fsStats, netStats, battery, fans, drmGpu, graphics, fsSize, plugins] = await Promise.all([
      readSafely(() => si.currentLoad(), {}),
      readSafely(() => si.cpuCurrentSpeed(), {}),
      readSafely(() => si.cpuTemperature(), {}),
      readSafely(() => si.mem(), {}),
      readSafely(() => si.fsStats(), {}),
      readSafely(() => si.networkStats('*'), []),
      readSafely(() => si.battery(), {}),
      readSafely(readFans, []),
      readSafely(readLinuxDrmGpu, null),
      slowTick ? readSafely(() => si.graphics(), null) : Promise.resolve(null),
      fsTick ? readSafely(() => si.fsSize(), null) : Promise.resolve(null),
      readSafely(readPlugins, {}),
    ]);

    if (graphics) lastGpu = pickGpuFromGraphics(graphics);
    if (fsSize) lastDiskMaxUsed = maxFilesystemUse(fsSize);
    const gpu = drmGpu || lastGpu || { load: null, temp: null, memUsedPct: null };

    const externalNet = (Array.isArray(netStats) ? netStats : [netStats]).filter((n) => n && n.iface !== 'lo' && !/^lo\d*$/.test(n.iface || ''));
    const sumNet = (key) => {
      const values = externalNet.map((n) => n[key]).filter((v) => Number.isFinite(v) && v >= 0);
      return values.length ? Math.round(values.reduce((a, b) => a + b, 0)) : null;
    };

    const usedBytes = Number.isFinite(mem.total) && Number.isFinite(mem.available) ? mem.total - mem.available : null;
    const fanRpms = (fans || []).map((f) => f.rpm).filter(Number.isFinite);
    const coreTemps = (temp.cores || []).filter(Number.isFinite);
    const cpuTemp = Number.isFinite(temp.main) && temp.main > 0 ? temp.main : (coreTemps.length ? Math.max(...coreTemps) : null);

    const entry = {
      t: now(),
      cpu: {
        load: round(load.currentLoad),
        temp: round(cpuTemp),
        maxCoreTemp: coreTemps.length ? round(Math.max(...coreTemps)) : null,
        speedGhz: round(speed.avg, 2),
      },
      gpu,
      memory: {
        usedPct: usedBytes != null && mem.total > 0 ? round((usedBytes / mem.total) * 100) : null,
        usedBytes,
        totalBytes: finiteOrNull(mem.total),
        swapPct: mem.swaptotal > 0 ? round((mem.swapused / mem.swaptotal) * 100) : null,
      },
      disk: {
        readBps: Number.isFinite(fsStats.rx_sec) && fsStats.rx_sec >= 0 ? Math.round(fsStats.rx_sec) : null,
        writeBps: Number.isFinite(fsStats.wx_sec) && fsStats.wx_sec >= 0 ? Math.round(fsStats.wx_sec) : null,
        maxUsedPct: lastDiskMaxUsed,
      },
      net: { rxBps: sumNet('rx_sec'), txBps: sumNet('tx_sec') },
      battery: battery.hasBattery ? {
        percent: finiteOrNull(battery.percent),
        charging: Boolean(battery.isCharging),
        acConnected: battery.acConnected ?? null,
        dischargingPercent: !battery.isCharging && battery.acConnected === false ? finiteOrNull(battery.percent) : null,
      } : null,
      fans: {
        list: (fans || []).map((f) => ({ label: f.label || f.controller || 'Fan', rpm: f.rpm })),
        minRpm: fanRpms.length ? Math.min(...fanRpms) : null,
        maxRpm: fanRpms.length ? Math.max(...fanRpms) : null,
      },
      plugins: plugins || {},
    };

    history.push(entry);
    if (history.length > capacity) history.splice(0, history.length - capacity);
    return entry;
  }

  /** Executes one non-overlapping sampling cycle and invokes the `onSample` callback. */
  async function run() {
    if (sampling) return;
    sampling = true;
    try {
      const entry = await sample();
      await onSample(entry, history);
    } catch (_) {
      // keep sampling even when one read fails
    } finally {
      sampling = false;
    }
  }

  return {
    start() {
      if (timer) return;
      run();
      timer = setInterval(run, intervalMs);
      if (typeof timer.unref === 'function') timer.unref();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
    sample,
    latest: () => history[history.length - 1] || null,
    getHistory(sinceT = 0) {
      if (!sinceT) return history.slice();
      return history.filter((entry) => entry.t > sinceT);
    },
    intervalMs,
    capacity,
  };
}

module.exports = { createTelemetrySampler, maxFilesystemUse, pickGpuFromGraphics };
