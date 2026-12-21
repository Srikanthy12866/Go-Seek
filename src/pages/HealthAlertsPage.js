import { useEffect, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import { useHardware } from '../context/HardwareContext';
import { formatBytes } from '../lib/formatters';

/**
 * Desktop diagnostics page for configuring hardware threshold alerts, inspecting Disk SMART health, and running network latency/speed tests.
 */
export default function HealthAlertsPage() {
  const { hardware } = useHardware();

  // Alerts state
  const [catalog, setCatalog] = useState([]);
  const [alertConfig, setAlertConfig] = useState(null);
  const [alertHistory, setAlertHistory] = useState({ active: [], history: [] });
  const [newRule, setNewRule] = useState({
    metric: 'cpu.load',
    operator: '>',
    threshold: 85,
    durationSec: 15,
    severity: 'warning',
  });

  // SMART state
  const [smart, setSmart] = useState(null);
  const [smartLoading, setSmartLoading] = useState(false);
  const [expandedDisk, setExpandedDisk] = useState(null);

  // Network test state
  const [customHost, setCustomHost] = useState('');
  const [latencyResult, setLatencyResult] = useState(null);
  const [speedResult, setSpeedResult] = useState(null);
  const [netProgress, setNetProgress] = useState(null);
  const [testingLatency, setTestingLatency] = useState(false);
  const [testingSpeed, setTestingSpeed] = useState(false);

  const loadSmart = async () => {
    const api = window.deviceHardware;
    if (!api?.getSmartHealth) return;
    setSmartLoading(true);
    try {
      setSmart(await api.getSmartHealth());
    } finally {
      setSmartLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    const api = window.deviceHardware;
    if (!api) return undefined;

    api.getMetricCatalog?.().then((c) => { if (mounted && Array.isArray(c)) setCatalog(c); }).catch(() => {});
    api.getAlertConfig?.().then((cfg) => { if (mounted && cfg) setAlertConfig(cfg); }).catch(() => {});
    api.getAlertHistory?.().then((h) => { if (mounted && h) setAlertHistory(h); }).catch(() => {});
    loadSmart();

    const unsubAlert = api.onAlertEvent?.(() => {
      api.getAlertHistory?.().then((h) => { if (mounted && h) setAlertHistory(h); }).catch(() => {});
    }) || (() => {});

    const unsubNet = api.onNetworkTestProgress?.((p) => {
      if (mounted) setNetProgress(p);
    }) || (() => {});

    return () => {
      mounted = false;
      unsubAlert();
      unsubNet();
    };
  }, []);

  if (!hardware) return null;

  if (hardware.runtime !== 'desktop') {
    return (
      <DataPanel title="Hardware health, alerts & network testing" icon="wifi">
        <DataRow label="Access" value="Custom threshold alerts, Disk SMART diagnostics, and ICMP/TCP network testing require the desktop app." />
      </DataPanel>
    );
  }

  const saveAlertConfig = async (next) => {
    setAlertConfig(next);
    if (window.deviceHardware?.setAlertConfig) {
      const saved = await window.deviceHardware.setAlertConfig(next);
      setAlertConfig(saved);
    }
  };

  const toggleRule = (id) => {
    if (!alertConfig) return;
    saveAlertConfig({
      ...alertConfig,
      rules: alertConfig.rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    });
  };

  const updateRuleThreshold = (id, value) => {
    if (!alertConfig) return;
    const num = Number(value);
    if (!Number.isFinite(num)) return;
    saveAlertConfig({
      ...alertConfig,
      rules: alertConfig.rules.map((r) => (r.id === id ? { ...r, threshold: num } : r)),
    });
  };

  const removeRule = (id) => {
    if (!alertConfig) return;
    saveAlertConfig({
      ...alertConfig,
      rules: alertConfig.rules.filter((r) => r.id !== id),
    });
  };

  const addRule = (event) => {
    event.preventDefault();
    if (!alertConfig) return;
    const created = {
      ...newRule,
      id: `custom-${Date.now()}`,
      threshold: Number(newRule.threshold),
      durationSec: Number(newRule.durationSec) || 0,
      enabled: true,
    };
    saveAlertConfig({
      ...alertConfig,
      rules: [...alertConfig.rules, created],
    });
  };

  const clearAlerts = async () => {
    await window.deviceHardware?.clearAlertHistory?.();
    setAlertHistory((prev) => ({ ...prev, history: [] }));
  };

  const handleLatencyTest = async () => {
    if (!window.deviceHardware?.runLatencyTest) return;
    setTestingLatency(true);
    setNetProgress({ phase: 'latency', target: 'Starting…' });
    try {
      const targets = [
        { label: 'Cloudflare DNS', host: '1.1.1.1', port: 443 },
        { label: 'Google DNS', host: '8.8.8.8', port: 443 },
      ];
      if (customHost.trim()) {
        targets.push({ label: customHost.trim(), host: customHost.trim(), port: 443 });
      }
      const res = await window.deviceHardware.runLatencyTest({ targets, count: 8 });
      setLatencyResult(res);
    } finally {
      setTestingLatency(false);
      setNetProgress(null);
    }
  };

  const handleSpeedTest = async () => {
    if (!window.deviceHardware?.runSpeedTest) return;
    setTestingSpeed(true);
    setNetProgress({ phase: 'download', bytes: 0, total: 25e6 });
    try {
      const res = await window.deviceHardware.runSpeedTest({ downloadBytes: 15e6, uploadBytes: 6e6 });
      setSpeedResult(res);
    } finally {
      setTestingSpeed(false);
      setNetProgress(null);
    }
  };

  const labelForMetric = (metric) => catalog.find((m) => m.metric === metric)?.label || metric;

  return (
    <div className="phase-stack">
      {/* Custom Hardware Threshold Alerts */}
      <DataPanel title="Custom hardware threshold alerts" icon="chip" className="full-width">
        {alertConfig ? (
          <>
            <div className="toolbar-row">
              <div className="toolbar-controls">
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={alertConfig.enabled}
                    onChange={(e) => saveAlertConfig({ ...alertConfig, enabled: e.target.checked })}
                  />
                  <span>Alerts enabled</span>
                </label>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={alertConfig.notifications}
                    onChange={(e) => saveAlertConfig({ ...alertConfig, notifications: e.target.checked })}
                  />
                  <span>Desktop notifications</span>
                </label>
                <label className="inline-label">
                  Cooldown (min):
                  <input
                    type="number"
                    min="0"
                    max="1440"
                    className="inline-input tiny"
                    value={alertConfig.cooldownMinutes}
                    onChange={(e) => saveAlertConfig({ ...alertConfig, cooldownMinutes: Number(e.target.value) })}
                  />
                </label>
              </div>
              <span className="badge-pill">
                {alertHistory.active?.length || 0} active alert(s)
              </span>
            </div>

            <div className="table-scroll">
              <table className="diagnostics-table">
                <thead>
                  <tr>
                    <th>On</th>
                    <th>Metric</th>
                    <th>Condition</th>
                    <th>Duration (s)</th>
                    <th>Severity</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {alertConfig.rules.map((rule) => (
                    <tr key={rule.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Enable ${rule.id}`}
                          checked={rule.enabled}
                          onChange={() => toggleRule(rule.id)}
                        />
                      </td>
                      <td className="strong-cell">{labelForMetric(rule.metric)}</td>
                      <td className="mono">
                        {rule.operator}{' '}
                        <input
                          type="number"
                          className="inline-input tiny"
                          aria-label={`Threshold for ${rule.id}`}
                          value={rule.threshold}
                          onChange={(e) => updateRuleThreshold(rule.id, e.target.value)}
                        />
                      </td>
                      <td className="mono">{rule.durationSec}s</td>
                      <td><span className={`severity-badge sev-${rule.severity}`}>{rule.severity}</span></td>
                      <td>
                        <button type="button" className="text-danger-btn" onClick={() => removeRule(rule.id)}>Remove</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form className="inline-form-row" onSubmit={addRule}>
              <select
                className="inline-select"
                aria-label="New rule metric"
                value={newRule.metric}
                onChange={(e) => setNewRule({ ...newRule, metric: e.target.value })}
              >
                {(catalog.length ? catalog : [{ metric: 'cpu.load', label: 'CPU utilization' }]).map((m) => (
                  <option key={m.metric} value={m.metric}>{m.label} ({m.unit || 'val'})</option>
                ))}
              </select>
              <select
                className="inline-select tiny"
                aria-label="New rule operator"
                value={newRule.operator}
                onChange={(e) => setNewRule({ ...newRule, operator: e.target.value })}
              >
                <option value=">">&gt;</option>
                <option value=">=">&gt;=</option>
                <option value="<">&lt;</option>
                <option value="<=">&lt;=</option>
              </select>
              <input
                type="number"
                className="inline-input tiny"
                aria-label="New rule threshold"
                value={newRule.threshold}
                onChange={(e) => setNewRule({ ...newRule, threshold: e.target.value })}
              />
              <input
                type="number"
                min="0"
                className="inline-input tiny"
                aria-label="New rule duration seconds"
                placeholder="sec"
                value={newRule.durationSec}
                onChange={(e) => setNewRule({ ...newRule, durationSec: e.target.value })}
              />
              <select
                className="inline-select"
                aria-label="New rule severity"
                value={newRule.severity}
                onChange={(e) => setNewRule({ ...newRule, severity: e.target.value })}
              >
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </select>
              <button type="submit" className="primary-button">Add Rule</button>
            </form>

            <div className="sub-section-heading-row">
              <strong>Recent alert events ({alertHistory.history?.length || 0})</strong>
              {alertHistory.history?.length > 0 && (
                <button type="button" className="secondary-button" onClick={clearAlerts}>Clear history</button>
              )}
            </div>
            {alertHistory.history?.length ? (
              <div className="event-feed">
                {alertHistory.history.slice(0, 12).map((evt) => (
                  <div key={evt.id} className={`event-item sev-${evt.severity}`}>
                    <span className={`severity-badge sev-${evt.severity}`}>{evt.type}</span>
                    <span>{evt.message}</span>
                    <small>{new Date(evt.t).toLocaleTimeString()}</small>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted-text">No threshold alerts have fired.</p>
            )}
          </>
        ) : (
          <p className="muted-text">Loading alert configuration…</p>
        )}
      </DataPanel>

      {/* Disk SMART Health Monitoring */}
      <DataPanel title="Disk SMART health monitoring" icon="chip" className="full-width">
        <div className="toolbar-row">
          <span className="muted-text">
            {smart?.disks?.length ? `${smart.disks.length} physical drive(s) inspected` : 'Inspecting physical drives…'}
          </span>
          <button type="button" className="secondary-button" onClick={loadSmart} disabled={smartLoading}>
            {smartLoading ? 'Scanning…' : 'Rescan SMART'}
          </button>
        </div>

        {smart?.guidance && <div className="inline-callout">{smart.guidance}</div>}

        <div className="smart-grid">
          {(smart?.disks || []).map((disk, idx) => (
            <div key={`${disk.device || disk.name}-${idx}`} className={`smart-card assess-${disk.assessment}`}>
              <div className="smart-card-head">
                <div>
                  <strong>{disk.name}</strong>
                  <small>{[disk.device, disk.type, disk.interfaceType, disk.sizeBytes ? formatBytes(disk.sizeBytes) : null].filter(Boolean).join(' · ')}</small>
                </div>
                <span className={`severity-badge assess-${disk.assessment}`}>{String(disk.assessment || 'unknown').toUpperCase()}</span>
              </div>
              <div className="smart-metrics-row">
                <span>Temp: <strong>{disk.temperatureC != null ? `${disk.temperatureC} °C` : 'N/A'}</strong></span>
                <span>Power-on: <strong>{disk.powerOnHours != null ? `${disk.powerOnHours} hrs` : 'N/A'}</strong></span>
                <span>Wear: <strong>{disk.percentageUsed != null ? `${disk.percentageUsed}%` : 'N/A'}</strong></span>
                <span>Reallocated: <strong>{disk.reallocatedSectors ?? 'N/A'}</strong></span>
                <span>Source: <strong>{disk.source}</strong></span>
              </div>
              <ul className="smart-reasons">
                {(disk.reasons || []).map((r, rIdx) => <li key={rIdx}>{r}</li>)}
              </ul>
              {disk.attributes?.length > 0 && (
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => setExpandedDisk(expandedDisk === idx ? null : idx)}
                >
                  {expandedDisk === idx ? 'Hide SMART attributes' : `Show ${disk.attributes.length} SMART attributes`}
                </button>
              )}
              {expandedDisk === idx && disk.attributes?.length > 0 && (
                <div className="table-scroll" style={{ marginTop: '10px' }}>
                  <table className="diagnostics-table compact">
                    <thead>
                      <tr><th>ID</th><th>Attribute</th><th>Val</th><th>Worst</th><th>Thresh</th><th>Raw</th></tr>
                    </thead>
                    <tbody>
                      {disk.attributes.map((a) => (
                        <tr key={a.id} className={a.failing ? 'row-danger' : ''}>
                          <td className="mono">{a.id}</td>
                          <td>{a.name}</td>
                          <td className="mono">{a.value}</td>
                          <td className="mono">{a.worst}</td>
                          <td className="mono">{a.threshold}</td>
                          <td className="mono">{a.raw}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      </DataPanel>

      {/* Network Speed, Latency & Packet-Loss Testing */}
      <DataPanel title="Network speed, latency & packet-loss testing" icon="wifi" className="full-width">
        <div className="toolbar-row">
          <div className="toolbar-controls">
            <input
              type="text"
              className="inline-input"
              placeholder="Optional custom host (e.g. github.com)"
              aria-label="Custom latency target host"
              value={customHost}
              onChange={(e) => setCustomHost(e.target.value)}
            />
            <button type="button" className="primary-button" onClick={handleLatencyTest} disabled={testingLatency || testingSpeed}>
              {testingLatency ? 'Testing Latency…' : 'Run Latency & Loss Test'}
            </button>
            <button type="button" className="secondary-button" onClick={handleSpeedTest} disabled={testingSpeed || testingLatency}>
              {testingSpeed ? 'Testing Speed…' : 'Run Speed Test'}
            </button>
          </div>
          {netProgress && (
            <span className="badge-pill">
              {netProgress.phase === 'latency'
                ? `Probing ${netProgress.target}`
                : `${netProgress.phase}: ${Math.round(((netProgress.bytes || 0) / (netProgress.total || 1)) * 100)}%`}
            </span>
          )}
        </div>

        {speedResult && (
          <div className="summary-strip" style={{ marginTop: '12px' }}>
            <div className="summary-tile"><span>Download</span><strong>{speedResult.downloadMbps != null ? `${speedResult.downloadMbps} Mbps` : 'Failed'}</strong></div>
            <div className="summary-tile"><span>Upload</span><strong>{speedResult.uploadMbps != null ? `${speedResult.uploadMbps} Mbps` : 'Failed'}</strong></div>
            <div className="summary-tile"><span>Idle Avg RTT</span><strong>{speedResult.idleLatency?.avgMs != null ? `${speedResult.idleLatency.avgMs} ms` : 'N/A'}</strong></div>
            <div className="summary-tile"><span>Jitter</span><strong>{speedResult.idleLatency?.jitterMs != null ? `${speedResult.idleLatency.jitterMs} ms` : 'N/A'}</strong></div>
            <div className="summary-tile"><span>Server</span><strong>{speedResult.server}</strong></div>
          </div>
        )}
        {speedResult?.errors?.length > 0 && (
          <div className="inline-callout">{speedResult.errors.join(' · ')}</div>
        )}

        {latencyResult?.results?.length > 0 && (
          <div className="table-scroll" style={{ marginTop: '12px' }}>
            <table className="diagnostics-table">
              <thead>
                <tr>
                  <th>Target</th>
                  <th>Host</th>
                  <th>Method</th>
                  <th>Min</th>
                  <th>Avg</th>
                  <th>Max</th>
                  <th>Jitter</th>
                  <th>Packet Loss</th>
                </tr>
              </thead>
              <tbody>
                {latencyResult.results.map((r) => (
                  <tr key={`${r.host}-${r.label}`}>
                    <td className="strong-cell">{r.label}</td>
                    <td className="mono">{r.host}</td>
                    <td className="mono">{String(r.method || '').toUpperCase()}</td>
                    <td className="mono">{r.minMs != null ? `${r.minMs} ms` : '—'}</td>
                    <td className="mono">{r.avgMs != null ? `${r.avgMs} ms` : '—'}</td>
                    <td className="mono">{r.maxMs != null ? `${r.maxMs} ms` : '—'}</td>
                    <td className="mono">{r.jitterMs != null ? `${r.jitterMs} ms` : '—'}</td>
                    <td className="mono">
                      <span className={`severity-badge ${r.lossPercent > 5 ? 'sev-critical' : r.lossPercent > 0 ? 'sev-warning' : 'assess-healthy'}`}>
                        {r.lossPercent != null ? `${r.lossPercent}%` : '—'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataPanel>
    </div>
  );
}
