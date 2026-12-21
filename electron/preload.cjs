const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('deviceHardware', {
  // Core hardware snapshot & menu collectors
  getSnapshot: () => ipcRenderer.invoke('device:get-hardware-snapshot'),
  getOverview: () => ipcRenderer.invoke('device:get-overview'),
  getCompute: () => ipcRenderer.invoke('device:get-compute'),
  getApplications: () => ipcRenderer.invoke('device:get-applications'),
  getMemory: () => ipcRenderer.invoke('device:get-memory'),
  getBoard: () => ipcRenderer.invoke('device:get-board'),
  getDisplay: () => ipcRenderer.invoke('device:get-display'),
  getStorage: () => ipcRenderer.invoke('device:get-storage'),
  getConnectivity: () => ipcRenderer.invoke('device:get-connectivity'),
  getDevices: () => ipcRenderer.invoke('device:get-devices'),

  // Phase 1: Real-time telemetry history, processes, thermals, battery health
  getTelemetryHistory: (sinceT) => ipcRenderer.invoke('device:get-telemetry-history', sinceT),
  getProcesses: () => ipcRenderer.invoke('device:get-processes'),
  getThermals: () => ipcRenderer.invoke('device:get-thermals'),
  getBatteryHealth: () => ipcRenderer.invoke('device:get-battery-health'),
  onTelemetrySample: (cb) => subscribe('telemetry:sample', cb),

  // Phase 2: Threshold alerts, Disk SMART, Network tests, Multi-monitor overview
  getMetricCatalog: () => ipcRenderer.invoke('device:get-metric-catalog'),
  getAlertConfig: () => ipcRenderer.invoke('device:get-alert-config'),
  setAlertConfig: (config) => ipcRenderer.invoke('device:set-alert-config', config),
  getAlertHistory: () => ipcRenderer.invoke('device:get-alert-history'),
  clearAlertHistory: () => ipcRenderer.invoke('device:clear-alert-history'),
  onAlertEvent: (cb) => subscribe('alerts:event', cb),
  getSmartHealth: () => ipcRenderer.invoke('device:get-smart-health'),
  runLatencyTest: (options) => ipcRenderer.invoke('device:run-latency-test', options),
  runSpeedTest: (options) => ipcRenderer.invoke('device:run-speed-test', options),
  onNetworkTestProgress: (cb) => subscribe('network-test:progress', cb),
  getMonitors: () => ipcRenderer.invoke('device:get-monitors'),

  // Phase 3: Scheduled diagnostic reports & privacy controls
  getReportSchedule: () => ipcRenderer.invoke('device:get-report-schedule'),
  setReportSchedule: (config) => ipcRenderer.invoke('device:set-report-schedule', config),
  runScheduledReport: (overrideConfig) => ipcRenderer.invoke('device:run-scheduled-report', overrideConfig),
  listScheduledReports: () => ipcRenderer.invoke('device:list-scheduled-reports'),
  readScheduledReport: (filename) => ipcRenderer.invoke('device:read-scheduled-report', filename),
  deleteScheduledReport: (filename) => ipcRenderer.invoke('device:delete-scheduled-report', filename),
  openReportsFolder: () => ipcRenderer.invoke('device:open-reports-folder'),
  redactSnapshot: (snapshot, presetOrOptions) => ipcRenderer.invoke('device:redact-snapshot', snapshot, presetOrOptions),

  // Phase 4: Anomaly detection & sensor plugins
  getAnomalies: () => ipcRenderer.invoke('device:get-anomalies'),
  clearAnomalies: () => ipcRenderer.invoke('device:clear-anomalies'),
  onAnomalyEvent: (cb) => subscribe('anomalies:event', cb),
  listPlugins: () => ipcRenderer.invoke('device:list-plugins'),
  installPlugin: (manifest) => ipcRenderer.invoke('device:install-plugin', manifest),
  installSamplePlugin: () => ipcRenderer.invoke('device:install-sample-plugin'),
  removePlugin: (pluginId) => ipcRenderer.invoke('device:remove-plugin', pluginId),
  setPluginEnabled: (pluginId, enabled) => ipcRenderer.invoke('device:set-plugin-enabled', pluginId, enabled),
  reloadPlugins: () => ipcRenderer.invoke('device:reload-plugins'),
});
