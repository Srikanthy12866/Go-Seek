const fs = require('node:fs/promises');
const os = require('node:os');
const { isLinux, readSafely } = require('../../../platform.cjs');

/**
 * Parses `/proc/stat` for aggregate context switches (`ctxt`) and interrupts (`intr`).
 */
function parseLinuxProcStatCounters(text = '') {
  const ctxtMatch = String(text).match(/^ctxt\s+(\d+)/m);
  const intrMatch = String(text).match(/^intr\s+(\d+)/m);
  const procsRunningMatch = String(text).match(/^procs_running\s+(\d+)/m);
  const procsBlockedMatch = String(text).match(/^procs_blocked\s+(\d+)/m);
  return {
    ctxt: ctxtMatch ? Number(ctxtMatch[1]) : null,
    intr: intrMatch ? Number(intrMatch[1]) : null,
    procsRunning: procsRunningMatch ? Number(procsRunningMatch[1]) : null,
    procsBlocked: procsBlockedMatch ? Number(procsBlockedMatch[1]) : null,
  };
}

/**
 * Dedicated SoC live telemetry collector.
 * Reads live per-core cpufreq clocks, governor/driver/boost, RAPL package power (Watts),
 * context switches/sec, interrupts/sec, load averages, and ARM device-tree identity.
 * Runs in < 2ms via direct sysfs/procfs reads with zero subprocess spawning.
 */
function createSocCollector() {
  let prevStat = null;
  let prevStatTime = 0;
  let prevRaplUj = null;
  let prevRaplTime = 0;
  let cachedDeviceTreeModel = undefined;

  /** Reads and caches the ARM/Linux device-tree board model string from `/proc/device-tree/model`. */
  async function readDeviceTreeModel() {
    if (cachedDeviceTreeModel !== undefined) return cachedDeviceTreeModel;
    if (!isLinux) {
      cachedDeviceTreeModel = null;
      return null;
    }
    const raw = await readSafely(() => fs.readFile('/proc/device-tree/model', 'utf8'), null);
    cachedDeviceTreeModel = raw ? raw.replace(/\0/g, '').trim() : null;
    return cachedDeviceTreeModel;
  }

  /** Reads current per-core scaling frequencies in GHz from Linux cpufreq sysfs. */
  async function readLinuxPerCoreGhz(cpuCount) {
    if (!isLinux || !cpuCount) return [];
    const freqs = await Promise.all(
      Array.from({ length: cpuCount }, (_, idx) =>
        readSafely(
          () => fs.readFile(`/sys/devices/system/cpu/cpu${idx}/cpufreq/scaling_cur_freq`, 'utf8')
            .then((v) => {
              const khz = Number(v.trim());
              return Number.isFinite(khz) && khz > 0 ? Number((khz / 1e6).toFixed(2)) : null;
            }),
          null
        )
      )
    );
    return freqs.some(Number.isFinite) ? freqs : [];
  }

  return {
    name: 'soc',
    async collect() {
      const cpuCount = os.cpus().length;
      const loadavg = os.loadavg().map((v) => Number(v.toFixed(2)));
      const deviceTreeModel = await readDeviceTreeModel();

      if (!isLinux) {
        return {
          deviceTreeModel,
          loadAverage1m: loadavg[0],
          loadAverage5m: loadavg[1],
          loadAverage15m: loadavg[2],
          packagePowerWatts: null,
          contextSwitchesPerSec: null,
          interruptsPerSec: null,
          procsRunning: null,
          procsBlocked: null,
          perCoreGhz: [],
          governor: null,
          scalingDriver: null,
          boostEnabled: null,
          epp: null,
        };
      }

      const now = Date.now();
      const [perCoreGhz, governor, scalingDriver, epp, boostRaw, noTurboRaw, raplRaw, statRaw] = await Promise.all([
        readLinuxPerCoreGhz(cpuCount),
        readSafely(() => fs.readFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/devices/system/cpu/cpu0/cpufreq/scaling_driver', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/devices/system/cpu/cpu0/cpufreq/energy_performance_preference', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/devices/system/cpu/cpufreq/boost', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/devices/system/cpu/intel_pstate/no_turbo', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/class/powercap/intel-rapl:0/energy_uj', 'utf8').then((v) => Number(v.trim())), null),
        readSafely(() => fs.readFile('/proc/stat', 'utf8'), null),
      ]);

      let boostEnabled = null;
      if (boostRaw != null) boostEnabled = boostRaw === '1';
      else if (noTurboRaw != null) boostEnabled = noTurboRaw === '0';

      // Live RAPL package power draw in Watts from microjoule delta
      let packagePowerWatts = null;
      if (Number.isFinite(raplRaw)) {
        if (prevRaplUj != null && now > prevRaplTime && raplRaw >= prevRaplUj) {
          const dtSec = (now - prevRaplTime) / 1000;
          packagePowerWatts = Number((((raplRaw - prevRaplUj) / 1e6) / dtSec).toFixed(2));
        }
        prevRaplUj = raplRaw;
        prevRaplTime = now;
      }

      // Live context switches/sec and hardware interrupts/sec
      let contextSwitchesPerSec = null;
      let interruptsPerSec = null;
      let procsRunning = null;
      let procsBlocked = null;
      if (statRaw) {
        const cur = parseLinuxProcStatCounters(statRaw);
        procsRunning = cur.procsRunning;
        procsBlocked = cur.procsBlocked;
        if (prevStat && now > prevStatTime) {
          const dtSec = (now - prevStatTime) / 1000;
          if (cur.ctxt != null && prevStat.ctxt != null && cur.ctxt >= prevStat.ctxt) {
            contextSwitchesPerSec = Math.round((cur.ctxt - prevStat.ctxt) / dtSec);
          }
          if (cur.intr != null && prevStat.intr != null && cur.intr >= prevStat.intr) {
            interruptsPerSec = Math.round((cur.intr - prevStat.intr) / dtSec);
          }
        }
        prevStat = cur;
        prevStatTime = now;
      }

      return {
        deviceTreeModel,
        loadAverage1m: loadavg[0],
        loadAverage5m: loadavg[1],
        loadAverage15m: loadavg[2],
        packagePowerWatts,
        contextSwitchesPerSec,
        interruptsPerSec,
        procsRunning,
        procsBlocked,
        perCoreGhz,
        governor,
        scalingDriver,
        boostEnabled,
        epp,
      };
    },
  };
}

module.exports = { createSocCollector, parseLinuxProcStatCounters };
