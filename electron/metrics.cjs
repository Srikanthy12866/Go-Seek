/**
 * Catalog of numeric telemetry metrics produced by the background sampler.
 * Metric ids are dotted paths into a sample object; plugin sensors use
 * `plugin:<pluginId>/<sensorId>`.
 */
const METRIC_CATALOG = [
  { metric: 'cpu.load', label: 'CPU utilization', unit: '%', kind: 'percent' },
  { metric: 'cpu.temp', label: 'CPU temperature', unit: '°C', kind: 'temperature' },
  { metric: 'cpu.speedGhz', label: 'CPU average clock', unit: 'GHz', kind: 'ghz' },
  { metric: 'gpu.load', label: 'GPU utilization', unit: '%', kind: 'percent' },
  { metric: 'gpu.temp', label: 'GPU temperature', unit: '°C', kind: 'temperature' },
  { metric: 'gpu.memUsedPct', label: 'GPU memory used', unit: '%', kind: 'percent' },
  { metric: 'memory.usedPct', label: 'Memory used', unit: '%', kind: 'percent' },
  { metric: 'memory.swapPct', label: 'Swap used', unit: '%', kind: 'percent' },
  { metric: 'disk.readBps', label: 'Disk read', unit: 'B/s', kind: 'bytesPerSecond' },
  { metric: 'disk.writeBps', label: 'Disk write', unit: 'B/s', kind: 'bytesPerSecond' },
  { metric: 'disk.maxUsedPct', label: 'Fullest filesystem', unit: '%', kind: 'percent' },
  { metric: 'net.rxBps', label: 'Network download', unit: 'B/s', kind: 'bytesPerSecond' },
  { metric: 'net.txBps', label: 'Network upload', unit: 'B/s', kind: 'bytesPerSecond' },
  { metric: 'battery.percent', label: 'Battery charge', unit: '%', kind: 'percent' },
  { metric: 'battery.dischargingPercent', label: 'Battery charge (on battery)', unit: '%', kind: 'percent' },
  { metric: 'fans.minRpm', label: 'Slowest fan', unit: 'RPM', kind: 'rpm' },
  { metric: 'fans.maxRpm', label: 'Fastest fan', unit: 'RPM', kind: 'rpm' },
];

/**
 * Extracts a finite numeric metric value from a telemetry sample using a dotted path or `plugin:` key.
 * @param {object} sample - Telemetry sample object.
 * @param {string} metric - Metric path (e.g. `'cpu.load'` or `'plugin:id/sensor'`).
 * @returns {number|null} Finite numeric value, or `null` if unavailable.
 */
function getMetricValue(sample, metric) {
  if (!sample || !metric) return null;
  if (metric.startsWith('plugin:')) {
    const value = sample.plugins?.[metric.slice('plugin:'.length)];
    return Number.isFinite(value) ? value : null;
  }
  const value = metric.split('.').reduce((node, key) => (node == null ? undefined : node[key]), sample);
  return Number.isFinite(value) ? value : null;
}

module.exports = { METRIC_CATALOG, getMetricValue };
