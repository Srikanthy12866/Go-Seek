import { useEffect, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import { useHardware } from '../context/HardwareContext';

const STARTER_MANIFEST = JSON.stringify({
  id: 'custom-thermal-zone',
  name: 'Custom Sysfs Sensor',
  version: '1.0.0',
  description: 'Reads a Linux sysfs thermal zone file and scales millidegrees to °C.',
  sensors: [
    {
      id: 'zone0',
      label: 'Thermal Zone 0',
      unit: '°C',
      kind: 'file',
      path: '/sys/class/thermal/thermal_zone0/temp',
      scale: 0.001,
      warn: 80,
      critical: 95,
    },
  ],
}, null, 2);

/**
 * Desktop page for statistical hardware anomaly detection and managing custom JSON-based sensor plugins.
 */
export default function IntelligencePluginsPage() {
  const { hardware, setAnomalyCount } = useHardware();
  const [anomalySummary, setAnomalySummary] = useState(null);
  const [pluginState, setPluginState] = useState({ pluginsDir: '', plugins: [] });
  const [manifestText, setManifestText] = useState(STARTER_MANIFEST);
  const [pluginMessage, setPluginMessage] = useState('');
  const [pluginError, setPluginError] = useState('');

  const isDesktop = hardware?.runtime === 'desktop' && Boolean(window.deviceHardware?.getAnomalies);

  const refreshAll = async () => {
    const api = window.deviceHardware;
    if (!api) return;
    const [anom, plugs] = await Promise.all([
      api.getAnomalies?.(),
      api.listPlugins?.(),
    ]);
    if (anom) {
      setAnomalySummary(anom);
      setAnomalyCount?.(anom.recentCount || 0);
    }
    if (plugs) setPluginState(plugs);
  };

  useEffect(() => {
    if (!isDesktop) return undefined;
    refreshAll().catch(() => {});
    const timer = window.setInterval(() => { refreshAll().catch(() => {}); }, 4000);
    const unsub = window.deviceHardware?.onAnomalyEvent?.(() => {
      refreshAll().catch(() => {});
    }) || (() => {});
    return () => {
      window.clearInterval(timer);
      unsub();
    };
  }, [isDesktop]);

  if (!hardware) return null;

  if (!isDesktop) {
    return (
      <DataPanel title="Hardware anomaly detection & sensor plugins" icon="chip">
        <DataRow label="Access" value="Statistical anomaly detection and custom sensor plugins run inside the Electron desktop host." />
      </DataPanel>
    );
  }

  const handleClearAnomalies = async () => {
    await window.deviceHardware?.clearAnomalies?.();
    await refreshAll();
  };

  const handleInstallSample = async () => {
    setPluginError('');
    setPluginMessage('');
    try {
      await window.deviceHardware?.installSamplePlugin?.();
      setPluginMessage('Sample OS Load & Uptime plugin installed. Readings appear on the next telemetry cycle.');
      await refreshAll();
    } catch (err) {
      setPluginError(err.message || 'Failed to install sample plugin');
    }
  };

  const handleInstallManifest = async (event) => {
    event.preventDefault();
    setPluginError('');
    setPluginMessage('');
    try {
      const parsed = JSON.parse(manifestText);
      await window.deviceHardware?.installPlugin?.(parsed);
      setPluginMessage(`Installed plugin "${parsed.name || parsed.id}".`);
      await refreshAll();
    } catch (err) {
      setPluginError(err.message || 'Invalid plugin manifest');
    }
  };

  const handleTogglePlugin = async (id, enabled) => {
    await window.deviceHardware?.setPluginEnabled?.(id, enabled);
    await refreshAll();
  };

  const handleRemovePlugin = async (id) => {
    await window.deviceHardware?.removePlugin?.(id);
    await refreshAll();
  };

  const status = anomalySummary?.status || 'learning';

  return (
    <div className="phase-stack">
      {/* Phase 4a: Hardware Anomaly Detection */}
      <DataPanel title="Hardware anomaly detection" icon="chip" className="full-width">
        <div className="summary-strip">
          <div className="summary-tile">
            <span>Status</span>
            <strong><span className={`severity-badge anom-${status}`}>{status.toUpperCase()}</span></strong>
          </div>
          <div className="summary-tile">
            <span>Baseline Samples</span>
            <strong>{anomalySummary?.baselineSamples ?? 0} {anomalySummary?.baselineReady ? '(Ready)' : '(Learning)'}</strong>
          </div>
          <div className="summary-tile">
            <span>Recent (1h)</span>
            <strong>{anomalySummary?.recentCount ?? 0}</strong>
          </div>
          <div className="summary-tile">
            <span>Critical</span>
            <strong>{anomalySummary?.criticalCount ?? 0}</strong>
          </div>
          <div className="summary-tile">
            <span>Warnings</span>
            <strong>{anomalySummary?.warningCount ?? 0}</strong>
          </div>
        </div>

        <div className="toolbar-row" style={{ marginTop: '10px' }}>
          <span className="muted-text">
            Monitors rolling z-score spikes/drops across CPU, thermals, memory, disk, network &amp; fans, plus thermal throttling and memory-creep regression.
          </span>
          {anomalySummary?.anomalies?.length > 0 && (
            <button type="button" className="secondary-button" onClick={handleClearAnomalies}>
              Clear Anomalies
            </button>
          )}
        </div>

        {anomalySummary?.anomalies?.length ? (
          <div className="event-feed" style={{ marginTop: '10px' }}>
            {anomalySummary.anomalies.map((item) => (
              <div key={item.id} className={`event-item sev-${item.severity}`}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                    <span className={`severity-badge sev-${item.severity}`}>{item.severity}</span>
                    <strong>{item.label}</strong>
                    <small>{new Date(item.t).toLocaleTimeString()}</small>
                  </div>
                  <div>{item.summary}</div>
                  {item.recommendation && <small className="muted-text">Recommendation: {item.recommendation}</small>}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted-text" style={{ marginTop: '10px' }}>
            {anomalySummary?.baselineReady
              ? 'No hardware anomalies detected against your rolling baseline.'
              : 'Building statistical baseline (requires 10 telemetry samples, ~20 seconds)…'}
          </p>
        )}
      </DataPanel>

      {/* Phase 4b: Plugin Support for Additional Sensors */}
      <DataPanel title="Sensor plugins & extensibility" icon="grid" className="full-width">
        <div className="toolbar-row">
          <span className="muted-text">
            Plugins directory: <code className="mono">{pluginState.pluginsDir || '—'}</code>
          </span>
          <div className="toolbar-controls">
            <button type="button" className="primary-button" onClick={handleInstallSample}>
              Install Sample Sensor Plugin
            </button>
            <button type="button" className="secondary-button" onClick={() => window.deviceHardware?.reloadPlugins?.().then(refreshAll)}>
              Reload Plugins
            </button>
          </div>
        </div>

        {pluginMessage && <div className="inline-callout success">{pluginMessage}</div>}
        {pluginError && <div className="inline-callout danger">{pluginError}</div>}

        {pluginState.plugins?.length > 0 ? (
          <div className="plugin-grid">
            {pluginState.plugins.map((plugin) => (
              <div key={plugin.id} className="plugin-card">
                <div className="smart-card-head">
                  <div>
                    <strong>{plugin.name}</strong> <span className="mono muted-text">v{plugin.version}</span>
                    <small>{plugin.description || plugin.id}</small>
                  </div>
                  <div className="toolbar-controls">
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={plugin.enabled}
                        onChange={(e) => handleTogglePlugin(plugin.id, e.target.checked)}
                      />
                      <span>Enabled</span>
                    </label>
                    <button type="button" className="text-danger-btn" onClick={() => handleRemovePlugin(plugin.id)}>
                      Remove
                    </button>
                  </div>
                </div>
                {!plugin.valid && <div className="inline-callout danger">{plugin.error}</div>}
                {plugin.sensors?.length > 0 && (
                  <div className="sensor-pill-list">
                    {plugin.sensors.map((s) => (
                      <div key={s.key} className="sensor-chip">
                        <span className="sensor-chip-name">{s.label} ({s.kind})</span>
                        <strong>
                          {s.reading?.value != null ? `${s.reading.value}${s.unit ? ` ${s.unit}` : ''}` : (s.reading?.error ? 'Error' : 'Pending…')}
                        </strong>
                        {s.reading?.error && <small>{s.reading.error}</small>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="muted-text" style={{ marginTop: '10px' }}>
            No sensor plugins installed yet. Install the sample plugin or paste a JSON manifest below.
          </p>
        )}

        <form className="plugin-editor-form" onSubmit={handleInstallManifest}>
          <div className="sub-section-heading">Install custom sensor plugin manifest (JSON)</div>
          <p className="muted-text">
            Declarative sensor kinds: <code>file</code> (sysfs/proc numeric file with optional <code>regex</code>, <code>scale</code>, <code>offset</code>), <code>json-file</code> (with <code>jsonPath</code>), or <code>builtin</code> (<code>loadavg1m</code>, <code>loadavg5m</code>, <code>uptimeHours</code>, <code>freeMemPercent</code>). Installed sensors also appear in Threshold Alerts.
          </p>
          <textarea
            className="plugin-textarea mono"
            rows={10}
            aria-label="Sensor plugin manifest JSON"
            value={manifestText}
            onChange={(e) => setManifestText(e.target.value)}
          />
          <div>
            <button type="submit" className="primary-button">Validate &amp; Install Plugin</button>
          </div>
        </form>
      </DataPanel>
    </div>
  );
}
