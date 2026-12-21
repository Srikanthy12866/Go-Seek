const fs = require('node:fs/promises');
const path = require('node:path');
const { isLinux, readSafely } = require('./platform.cjs');

const DAY_MS = 24 * 60 * 60 * 1000;
/** Reads a numeric value from a sysfs file, returning `null` if unreadable or non-finite. */
const readNumber = (file) => readSafely(() => fs.readFile(file, 'utf8').then((v) => {
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : null;
}), null);
/** Reads and trims a UTF-8 text value from a sysfs file, returning `null` on failure. */
const readText = (file) => readSafely(() => fs.readFile(file, 'utf8').then((v) => v.trim()), null);

/**
 * Reads detailed battery capacity, power, voltage, and cycle metrics from Linux `/sys/class/power_supply`.
 * @returns {Promise<object|null>} Parsed sysfs battery metrics, or `null` on non-Linux or when absent.
 */
async function readLinuxBatterySysfs() {
  if (!isLinux) return null;
  const supplies = await readSafely(() => fs.readdir('/sys/class/power_supply'), []);
  for (const supply of supplies) {
    const dir = path.join('/sys/class/power_supply', supply);
    const type = await readText(path.join(dir, 'type'));
    if (type !== 'Battery') continue;
    const [cycleCount, energyFullDesign, energyFull, energyNow, chargeFullDesign, chargeFull, chargeNow, powerNow, currentNow, voltageNow, status, technology, capacityLevel] = await Promise.all([
      'cycle_count', 'energy_full_design', 'energy_full', 'energy_now', 'charge_full_design', 'charge_full', 'charge_now',
      'power_now', 'current_now', 'voltage_now',
    ].map((f) => readNumber(path.join(dir, f))).concat([
      readText(path.join(dir, 'status')),
      readText(path.join(dir, 'technology')),
      readText(path.join(dir, 'capacity_level')),
    ]));
    const useEnergy = Number.isFinite(energyFullDesign) && energyFullDesign > 0;
    // sysfs reports µWh / µAh / µW / µA / µV
    let powerWatts = null;
    if (Number.isFinite(powerNow) && powerNow > 0) powerWatts = powerNow / 1e6;
    else if (Number.isFinite(currentNow) && Number.isFinite(voltageNow) && currentNow > 0) powerWatts = (currentNow / 1e6) * (voltageNow / 1e6);
    return {
      name: supply,
      cycleCount: Number.isFinite(cycleCount) && cycleCount > 0 ? cycleCount : null,
      designCapacity: useEnergy ? energyFullDesign / 1000 : (Number.isFinite(chargeFullDesign) ? chargeFullDesign / 1000 : null),
      fullCapacity: useEnergy ? (Number.isFinite(energyFull) ? energyFull / 1000 : null) : (Number.isFinite(chargeFull) ? chargeFull / 1000 : null),
      currentCapacity: useEnergy ? (Number.isFinite(energyNow) ? energyNow / 1000 : null) : (Number.isFinite(chargeNow) ? chargeNow / 1000 : null),
      capacityUnit: useEnergy ? 'mWh' : 'mAh',
      powerWatts: powerWatts != null ? Number(powerWatts.toFixed(2)) : null,
      voltage: Number.isFinite(voltageNow) ? Number((voltageNow / 1e6).toFixed(2)) : null,
      status,
      technology,
      capacityLevel,
    };
  }
  return null;
}

/** Combines systeminformation battery data with Linux sysfs details. */
function buildBatteryReading(siBattery = {}, sysfs = null) {
  const hasBattery = Boolean(siBattery.hasBattery || sysfs);
  if (!hasBattery) return { hasBattery: false };
  const designCapacity = sysfs?.designCapacity ?? (siBattery.designedCapacity > 0 ? siBattery.designedCapacity : null);
  const fullCapacity = sysfs?.fullCapacity ?? (siBattery.maxCapacity > 0 ? siBattery.maxCapacity : null);
  const healthPercent = designCapacity > 0 && fullCapacity > 0 ? Number(Math.min((fullCapacity / designCapacity) * 100, 100).toFixed(1)) : null;
  return {
    hasBattery: true,
    percent: Number.isFinite(siBattery.percent) ? siBattery.percent : null,
    isCharging: Boolean(siBattery.isCharging),
    acConnected: siBattery.acConnected ?? null,
    timeRemainingMinutes: siBattery.timeRemaining > 0 ? siBattery.timeRemaining : null,
    cycleCount: sysfs?.cycleCount ?? (siBattery.cycleCount > 0 ? siBattery.cycleCount : null),
    designCapacity,
    fullCapacity,
    currentCapacity: sysfs?.currentCapacity ?? (siBattery.currentCapacity > 0 ? siBattery.currentCapacity : null),
    capacityUnit: sysfs?.capacityUnit || siBattery.capacityUnit || 'mWh',
    healthPercent,
    wearPercent: healthPercent != null ? Number((100 - healthPercent).toFixed(1)) : null,
    voltage: sysfs?.voltage ?? (siBattery.voltage > 0 ? siBattery.voltage : null),
    powerWatts: sysfs?.powerWatts ?? null,
    status: sysfs?.status || (siBattery.isCharging ? 'Charging' : null),
    technology: sysfs?.technology || siBattery.type || null,
    model: siBattery.model || null,
    manufacturer: siBattery.manufacturer || null,
    condition: healthPercent == null ? 'unknown' : healthPercent >= 80 ? 'good' : healthPercent >= 60 ? 'fair' : 'replace',
  };
}

/**
 * Appends one health record per day (or immediately when the cycle count changes).
 * Returns the (possibly unchanged) history array, capped to `limit` entries.
 */
function recordBatteryHealth(history = [], reading, now = Date.now(), limit = 400) {
  if (!reading?.hasBattery || (reading.healthPercent == null && reading.cycleCount == null)) return history;
  const last = history[history.length - 1];
  const sameDay = last && new Date(last.t).toDateString() === new Date(now).toDateString();
  const cycleChanged = last && reading.cycleCount != null && reading.cycleCount !== last.cycleCount;
  if (last && sameDay && !cycleChanged) return history;
  const next = [...history, {
    t: now,
    cycleCount: reading.cycleCount,
    healthPercent: reading.healthPercent,
    fullCapacity: reading.fullCapacity,
    designCapacity: reading.designCapacity,
  }];
  return next.slice(-limit);
}

/** Least-squares trend of health over time, projecting when health reaches 80%. */
function projectBatteryHealth(history = [], now = Date.now()) {
  const points = history.filter((h) => Number.isFinite(h.healthPercent));
  const cyclePoints = history.filter((h) => Number.isFinite(h.cycleCount));
  let cyclesPerMonth = null;
  if (cyclePoints.length >= 2) {
    const first = cyclePoints[0];
    const last = cyclePoints[cyclePoints.length - 1];
    const days = (last.t - first.t) / DAY_MS;
    if (days >= 1) cyclesPerMonth = Number((((last.cycleCount - first.cycleCount) / days) * 30).toFixed(1));
  }
  if (points.length < 2) return { cyclesPerMonth, healthLossPerMonth: null, daysUntil80: null };
  const xs = points.map((p) => (p.t - points[0].t) / DAY_MS);
  const ys = points.map((p) => p.healthPercent);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (sxx === 0) return { cyclesPerMonth, healthLossPerMonth: null, daysUntil80: null };
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx; // % per day
  const current = ys[ys.length - 1];
  let daysUntil80 = null;
  if (slope < 0 && current > 80) daysUntil80 = Math.round((current - 80) / -slope);
  return {
    cyclesPerMonth,
    healthLossPerMonth: Number((-slope * 30).toFixed(2)),
    daysUntil80,
    projectedDate: daysUntil80 != null ? new Date(now + daysUntil80 * DAY_MS).toISOString().slice(0, 10) : null,
  };
}

/**
 * Collects current battery health metrics, persists daily/cycle history, and computes wear projections.
 * @param {{ si: object, store?: object }} deps - Systeminformation instance and optional state store.
 * @returns {Promise<object>} Battery reading merged with history and wear projection.
 */
async function getBatteryHealth({ si, store }) {
  const [siBattery, sysfs] = await Promise.all([
    readSafely(() => si.battery(), {}),
    readLinuxBatterySysfs(),
  ]);
  const reading = buildBatteryReading(siBattery, sysfs);
  let history = store ? store.get('batteryHistory', []) : [];
  const updated = recordBatteryHealth(history, reading);
  if (store && updated !== history) store.set('batteryHistory', updated);
  history = updated;
  return { ...reading, history, projection: projectBatteryHealth(history) };
}

module.exports = { getBatteryHealth, buildBatteryReading, recordBatteryHealth, projectBatteryHealth };
