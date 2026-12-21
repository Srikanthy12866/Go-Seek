const fs = require('node:fs/promises');
const path = require('node:path');
const { isLinux, readSafely } = require('./platform.cjs');

/** Reads and trims a UTF-8 text value from a sysfs file, returning `null` on failure. */
const readText = (file) => readSafely(() => fs.readFile(file, 'utf8').then((v) => v.trim()), null);
/** Reads a numeric value from a sysfs file, returning `null` if unreadable or non-finite. */
const readNumber = (file) => readSafely(() => fs.readFile(file, 'utf8').then((v) => {
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : null;
}), null);

/** Classifies a temperature reading against its limits. */
function classifyTemperature(valueC, { highC = null, critC = null } = {}) {
  if (!Number.isFinite(valueC)) return 'unknown';
  if (Number.isFinite(critC) && valueC >= critC - 5) return 'critical';
  if (Number.isFinite(highC) && valueC >= highC) return 'hot';
  if (!Number.isFinite(highC) && !Number.isFinite(critC)) {
    if (valueC >= 95) return 'critical';
    if (valueC >= 80) return 'hot';
  }
  if (valueC >= 65) return 'warm';
  return 'normal';
}

/**
 * Reads all temperature sensors and thresholds from Linux `/sys/class/hwmon`.
 * @returns {Promise<Array<object>>} Normalized hwmon temperature readings, or `[]` on non-Linux.
 */
async function readLinuxHwmonTemperatures() {
  if (!isLinux) return [];
  const chips = await readSafely(() => fs.readdir('/sys/class/hwmon'), []);
  const readings = await Promise.all(chips.map(async (chip) => {
    const dir = path.join('/sys/class/hwmon', chip);
    const [name, files] = await Promise.all([readText(path.join(dir, 'name')), readSafely(() => fs.readdir(dir), [])]);
    const inputs = files.filter((f) => /^temp\d+_input$/.test(f));
    return Promise.all(inputs.map(async (file) => {
      const n = file.match(/\d+/)[0];
      const [milli, label, max, crit] = await Promise.all([
        readNumber(path.join(dir, file)),
        readText(path.join(dir, `temp${n}_label`)),
        readNumber(path.join(dir, `temp${n}_max`)),
        readNumber(path.join(dir, `temp${n}_crit`)),
      ]);
      if (!Number.isFinite(milli)) return null;
      const valueC = Number((milli / 1000).toFixed(1));
      const highC = Number.isFinite(max) && max > 0 ? max / 1000 : null;
      const critC = Number.isFinite(crit) && crit > 0 ? crit / 1000 : null;
      return {
        id: `${name || chip}:temp${n}`,
        chip: name || chip,
        label: label || `Sensor ${n}`,
        valueC,
        highC,
        critC,
        status: classifyTemperature(valueC, { highC, critC }),
        source: 'hwmon',
      };
    }));
  }));
  return readings.flat().filter(Boolean);
}

/**
 * Reads thermal zone temperatures and cooling device states from Linux `/sys/class/thermal`.
 * @returns {Promise<{ zones: Array<object>, coolingDevices: Array<object> }>} Thermal zone and cooling data.
 */
async function readLinuxThermalZones() {
  if (!isLinux) return { zones: [], coolingDevices: [] };
  const entries = await readSafely(() => fs.readdir('/sys/class/thermal'), []);
  const zones = await Promise.all(entries.filter((e) => e.startsWith('thermal_zone')).map(async (zone) => {
    const dir = path.join('/sys/class/thermal', zone);
    const [type, milli, policy] = await Promise.all([
      readText(path.join(dir, 'type')),
      readNumber(path.join(dir, 'temp')),
      readText(path.join(dir, 'policy')),
    ]);
    if (!Number.isFinite(milli)) return null;
    return { zone, type, valueC: Number((milli / 1000).toFixed(1)), policy };
  }));
  const coolingDevices = await Promise.all(entries.filter((e) => e.startsWith('cooling_device')).map(async (device) => {
    const dir = path.join('/sys/class/thermal', device);
    const [type, cur, max] = await Promise.all([
      readText(path.join(dir, 'type')),
      readNumber(path.join(dir, 'cur_state')),
      readNumber(path.join(dir, 'max_state')),
    ]);
    return { device, type, currentState: cur, maxState: max, active: Number.isFinite(cur) && cur > 0 };
  }));
  return { zones: zones.filter(Boolean), coolingDevices: coolingDevices.filter(Boolean) };
}

/**
 * Temperature & fan monitoring. Combines systeminformation (all platforms)
 * with Linux hwmon / thermal-zone readings. Unavailable values stay null.
 */
async function getThermalData({ si, readFans, latestSample }) {
  const [cpuTemp, hwmon, thermal, fans] = await Promise.all([
    readSafely(() => si.cpuTemperature(), {}),
    readLinuxHwmonTemperatures(),
    readLinuxThermalZones(),
    readSafely(readFans, []),
  ]);

  const sensors = [...hwmon];
  if (!sensors.length) {
    if (Number.isFinite(cpuTemp.main)) sensors.push({ id: 'cpu:package', chip: 'cpu', label: 'CPU package', valueC: cpuTemp.main, highC: null, critC: null, status: classifyTemperature(cpuTemp.main), source: 'systeminformation' });
    (cpuTemp.cores || []).forEach((value, index) => {
      if (Number.isFinite(value)) sensors.push({ id: `cpu:core${index}`, chip: 'cpu', label: `Core ${index}`, valueC: value, highC: null, critC: null, status: classifyTemperature(value), source: 'systeminformation' });
    });
    if (Number.isFinite(cpuTemp.chipset)) sensors.push({ id: 'chipset', chip: 'chipset', label: 'Chipset', valueC: cpuTemp.chipset, highC: null, critC: null, status: classifyTemperature(cpuTemp.chipset), source: 'systeminformation' });
  }
  const gpuTemp = latestSample?.gpu?.temp;
  if (Number.isFinite(gpuTemp) && !sensors.some((s) => /gpu|amdgpu|nouveau|radeon/i.test(s.chip))) {
    sensors.push({ id: 'gpu:primary', chip: 'gpu', label: 'GPU', valueC: gpuTemp, highC: null, critC: null, status: classifyTemperature(gpuTemp), source: 'driver' });
  }

  const hottest = sensors.reduce((max, s) => (max == null || s.valueC > max.valueC ? s : max), null);
  const throttling = thermal.coolingDevices.filter((d) => d.active && /processor|powerclamp|intel_tcc/i.test(d.type || ''));

  return {
    capturedAt: Date.now(),
    cpu: {
      packageC: Number.isFinite(cpuTemp.main) ? cpuTemp.main : null,
      maxC: Number.isFinite(cpuTemp.max) ? cpuTemp.max : null,
      cores: (cpuTemp.cores || []).filter(Number.isFinite),
    },
    sensors,
    zones: thermal.zones,
    coolingDevices: thermal.coolingDevices,
    throttlingActive: throttling.length > 0,
    throttlingDevices: throttling.map((d) => `${d.type} (${d.currentState}/${d.maxState})`),
    hottest,
    fans: (fans || []).map((f) => ({
      label: f.label || f.controller || 'Fan',
      controller: f.controller || null,
      rpm: Number.isFinite(f.rpm) ? f.rpm : null,
      pwmDutyPercent: Number.isFinite(f.pwmDutyPercent) ? f.pwmDutyPercent : null,
    })),
  };
}

module.exports = { getThermalData, classifyTemperature, readLinuxHwmonTemperatures };
