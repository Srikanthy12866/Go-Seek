const routeByRoot = {
  alerts: '/health',
  anomalies: '/intelligence',
  applications: '/applications',
  baseboard: '/board',
  battery: '/telemetry',
  bench: '/compute',
  bios: '/board',
  cpu: '/compute',
  cpuInventory: '/compute',
  display: '/display',
  dynamicTelemetry: '/compute',
  graphics: '/compute',
  mainboard: '/board',
  memory: '/memory',
  monitors: '/display',
  network: '/connectivity',
  networkTest: '/health',
  networkTraffic: '/connectivity',
  pci: '/devices',
  plugins: '/intelligence',
  processes: '/processes',
  reports: '/reports',
  sensors: '/telemetry',
  smart: '/health',
  soc: '/compute',
  staticTelemetry: '/board',
  storage: '/storage',
  storageIO: '/storage',
  system: '/board',
  thermals: '/telemetry',
  usb: '/devices',
};

const diagnosticFeatureCatalog = [
  { key: 'feature.telemetry.charts', label: 'Historical CPU / GPU / RAM / Disk / Network Charts', value: 'Telemetry & thermals (1m–1h ring buffer)', route: '/telemetry', keywords: 'history telemetry chart cpu gpu ram disk network graph' },
  { key: 'feature.telemetry.thermals', label: 'Temperature & Fan-Speed Monitoring', value: 'hwmon sensors, thermal zones, throttling & fan RPM/PWM', route: '/telemetry', keywords: 'temperature thermal fan rpm pwm cooling throttling hwmon' },
  { key: 'feature.telemetry.battery', label: 'Battery Health & Charge-Cycle Tracking', value: 'Wear %, cycle count, capacity & 80% health projection', route: '/telemetry', keywords: 'battery health wear charge cycle capacity projection' },
  { key: 'feature.processes.monitor', label: 'Process-Level Resource Monitor', value: 'Live sortable CPU, memory & RSS per process', route: '/processes', keywords: 'process pid cpu rss memory task monitor' },
  { key: 'feature.health.alerts', label: 'Custom Hardware Threshold Alerts', value: 'Configurable rules, hold duration, cooldowns & notifications', route: '/health', keywords: 'alert threshold notification warning critical rule' },
  { key: 'feature.health.smart', label: 'Disk SMART Health Monitoring', value: 'smartctl / NVMe / Windows drive health & wear attributes', route: '/health', keywords: 'smart disk ssd nvme health reallocated sectors wear' },
  { key: 'feature.health.networkTest', label: 'Network Speed, Latency & Packet-Loss Testing', value: 'ICMP/TCP ping, jitter, loss % & download/upload throughput', route: '/health', keywords: 'network speed latency ping jitter packet loss throughput test' },
  { key: 'feature.display.monitors', label: 'Multi-Monitor System Overview', value: 'Virtual desktop layout diagram, scaling, refresh & rotation', route: '/display', keywords: 'multi monitor display layout arrangement scaling refresh rate' },
  { key: 'feature.reports.scheduled', label: 'Scheduled Diagnostic Reports', value: 'Automated JSON/Markdown captures & retention management', route: '/reports', keywords: 'scheduled report automated export markdown json' },
  { key: 'feature.reports.privacy', label: 'Privacy-Controlled Report Sharing', value: 'Full / Standard / Strict redaction presets', route: '/reports', keywords: 'privacy redact share anonymous serial ip mac' },
  { key: 'feature.reports.compare', label: 'Snapshot Comparison Across Devices', value: 'Side-by-side hardware diff & numeric deltas', route: '/reports', keywords: 'compare snapshot diff device side by side' },
  { key: 'feature.intelligence.anomalies', label: 'Hardware Anomaly Detection', value: 'Rolling z-score spikes, throttling & memory-creep detection', route: '/intelligence', keywords: 'anomaly detection zscore spike throttling memory leak' },
  { key: 'feature.intelligence.plugins', label: 'Sensor Plugins & Extensibility', value: 'Custom file, JSON-file & built-in sensor manifests', route: '/intelligence', keywords: 'plugin sensor custom manifest sysfs extensible' },
];

const hiddenKeys = new Set(['capturedAt', 'updatedAt', 'userAgent']);

/**
 * Normalizes a string to lowercase alphanumeric characters for fuzzy matching.
 * @param {*} value - Input value.
 * @returns {string} Normalized alphanumeric string.
 */
const normalize = (value) => String(value).toLocaleLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Formats a nested snapshot key path into a human-readable slash-separated label.
 * @param {Array<string>} parts - Property path segments.
 * @returns {string} Formatted label.
 */
const formatLabel = (parts) => parts.map((part) => {
  if (/^\d+$/.test(part)) return `#${Number(part) + 1}`;
  return part
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/^./, character => character.toUpperCase());
}).join(' / ');

/**
 * Formats a leaf snapshot value into a display string for search results.
 * @param {*} value - Leaf value.
 * @returns {string} Human-readable value string.
 */
const formatValue = (value) => {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
};

/**
 * Searches hardware snapshot fields and diagnostic features matching a query string.
 * @param {object|null} snapshot - Current hardware snapshot.
 * @param {string} query - User search text.
 * @param {number} [limit=10] - Maximum number of matches to return.
 * @returns {Array<{key: string, label: string, value: string, route: string}>} Matching search results.
 */
export function searchParameters(snapshot, query, limit = 10) {
  const search = normalize(query.trim());
  if (!snapshot || !search) return [];

  const matches = [];
  const visit = (value, parts) => {
    if (value == null || value instanceof Date) return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, [...parts, String(index)]));
      return;
    }
    if (typeof value === 'object') {
      Object.entries(value).forEach(([key, item]) => {
        if (!hiddenKeys.has(key)) visit(item, [...parts, key]);
      });
      return;
    }

    const label = formatLabel(parts);
    const formattedValue = formatValue(value);
    if (!normalize(label).includes(search) && !normalize(formattedValue).includes(search)) return;

    matches.push({
      key: parts.join('.'),
      label,
      value: formattedValue.length > 120 ? `${formattedValue.slice(0, 117)}...` : formattedValue,
      route: routeByRoot[parts[0]] || '/environment',
    });
  };

  visit(snapshot, []);

  // Also include matching Phase 1-4 diagnostics suite parameters/features
  for (const item of diagnosticFeatureCatalog) {
    if (matches.length >= limit) break;
    const haystack = normalize(`${item.label} ${item.value} ${item.keywords}`);
    if (haystack.includes(search)) {
      matches.push({
        key: item.key,
        label: item.label,
        value: item.value,
        route: item.route,
      });
    }
  }

  return matches.slice(0, limit);
}
