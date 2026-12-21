const { readSafely } = require('../../../platform.cjs');
const { readLinuxHwmonTemperatures } = require('../../../thermals.cjs');
const { readLinuxFanSpeeds } = require('../../../menus/devices.cjs');

/**
 * Temperature & fan collector. Handles missing sensors gracefully (returns null
 * rather than fabricating values). On Linux reads hwmon directly without spawning
 * `sensors` subprocesses.
 */
function createTemperatureCollector({ si }) {
  return {
    name: 'temperature',
    async collect() {
      const [hwmon, fans] = await Promise.all([
        readLinuxHwmonTemperatures(),
        readSafely(() => readLinuxFanSpeeds(), []),
      ]);

      let cpuTemp = null;
      let perCoreTemp = [];

      if (hwmon.length) {
        const pkg = hwmon.find((s) => /package|tctl|tdie/i.test(s.label)) || hwmon.find((s) => /coretemp|k10temp|zenpower/i.test(s.chip)) || hwmon[0];
        cpuTemp = pkg?.valueC ?? null;
        perCoreTemp = hwmon.filter((s) => /^core\s*\d+/i.test(s.label)).map((s) => s.valueC);
      } else {
        const temp = await readSafely(() => si.cpuTemperature(), {});
        cpuTemp = Number.isFinite(temp?.main) && temp.main > 0 ? temp.main : null;
        perCoreTemp = (temp?.cores || []).filter(Number.isFinite);
      }

      const fanRpms = (fans || []).map((f) => f.rpm).filter(Number.isFinite);
      return {
        cpuTemp,
        perCoreTemp,
        sensors: hwmon,
        fans: {
          list: (fans || []).map((f) => ({ label: f.label || f.controller || 'Fan', rpm: f.rpm, pwmDutyPercent: f.pwmDutyPercent ?? null })),
          minRpm: fanRpms.length ? Math.min(...fanRpms) : null,
          maxRpm: fanRpms.length ? Math.max(...fanRpms) : null,
        },
      };
    },
  };
}

module.exports = { createTemperatureCollector };
