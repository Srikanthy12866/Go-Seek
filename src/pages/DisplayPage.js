import { useEffect, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import { useHardware } from '../context/HardwareContext';
import { fetchDisplayData } from '../services/displayService';

/**
 * Renders a proportional SVG layout diagram of all connected monitors within the virtual desktop bounds.
 * @param {object} props - Component props containing the monitor overview object.
 */
function MultiMonitorDiagram({ overview }) {
  const monitors = overview?.monitors || [];
  const bounds = overview?.desktopBounds;
  if (!monitors.length || !bounds || !bounds.totalWidth || !bounds.totalHeight) return null;

  const pad = 20;
  const viewW = 600;
  const scale = Math.min((viewW - pad * 2) / bounds.totalWidth, 180 / bounds.totalHeight);
  const viewH = Math.max(130, bounds.totalHeight * scale + pad * 2);

  return (
    <div className="monitor-diagram-wrap">
      <svg
        role="img"
        aria-label={`Multi-monitor arrangement of ${monitors.length} display(s)`}
        viewBox={`0 0 ${viewW} ${viewH}`}
        className="monitor-diagram-svg"
      >
        {monitors.map((m, idx) => {
          const x = pad + (m.bounds.x - bounds.minX) * scale;
          const y = pad + (m.bounds.y - bounds.minY) * scale;
          const w = Math.max(40, m.bounds.width * scale);
          const h = Math.max(30, m.bounds.height * scale);
          return (
            <g key={m.id || idx}>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx="6"
                className={`monitor-rect ${m.primary ? 'primary' : ''}`}
              />
              <text x={x + w / 2} y={y + h / 2 - 6} textAnchor="middle" className="monitor-svg-title">
                {m.primary ? '★ ' : ''}{idx + 1}: {m.label}
              </text>
              <text x={x + w / 2} y={y + h / 2 + 12} textAnchor="middle" className="monitor-svg-meta">
                {m.physicalWidth}×{m.physicalHeight} · {m.scaleFactor}×{m.refreshRateHz ? ` · ${m.refreshRateHz}Hz` : ''}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="monitor-diagram-caption">
        Virtual desktop span: <strong>{bounds.totalWidth} × {bounds.totalHeight}</strong> logical px across <strong>{monitors.length}</strong> monitor(s)
      </div>
    </div>
  );
}

/**
 * Display page showing multi-monitor arrangement, physical display specs, DRM/EDID connectors, or browser viewport metrics.
 */
export default function DisplayPage() {
  const { hardware } = useHardware();
  const [menuData, setMenuData] = useState(null);
  const [monitorOverview, setMonitorOverview] = useState(null);

  useEffect(() => {
    let mounted = true;
    fetchDisplayData().then((data) => {
      if (mounted && data) setMenuData(data);
    });
    window.deviceHardware?.getMonitors?.().then((overview) => {
      if (mounted && overview) setMonitorOverview(overview);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const activeHardware = menuData ? { ...hardware, ...menuData } : hardware;
  if (!activeHardware) return null;

  if (activeHardware.runtime !== 'desktop') return <div className="panel-grid">
    <DataPanel title="Display & viewport" icon="display">
      <DataRow label="Screen resolution" value={activeHardware.screen} />
      <DataRow label="Available area" value={activeHardware.availableScreen} />
      <DataRow label="Browser viewport" value={activeHardware.viewport} />
      <DataRow label="Pixel density" value={activeHardware.pixelRatio} />
      <DataRow label="Color depth" value={activeHardware.colorDepth} />
      <DataRow label="Orientation" value={activeHardware.orientation} />
    </DataPanel>
    <DataPanel title="Input capabilities" icon="chip">
      <DataRow label="Touch points" value={activeHardware.touchPoints} />
      <DataRow label="Pointer capabilities" value={typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'Coarse pointer available' : 'Fine pointer available'} />
      <DataRow label="Reduced motion" value={typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'Enabled' : 'Not enabled'} />
    </DataPanel>
  </div>;

  const displays = activeHardware.display || [];
  const monitors = monitorOverview?.monitors || [];

  return <div className="phase-stack">
    {monitors.length > 0 && (
      <DataPanel title="Multi-monitor system overview" icon="display" className="full-width">
        <MultiMonitorDiagram overview={monitorOverview} />
        <div className="table-scroll" style={{ marginTop: '12px' }}>
          <table className="diagnostics-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Display</th>
                <th>Role</th>
                <th>Physical Res</th>
                <th>Scale</th>
                <th>Refresh</th>
                <th>Position</th>
                <th>Rotation</th>
                <th>Connection</th>
              </tr>
            </thead>
            <tbody>
              {monitors.map((m, idx) => (
                <tr key={m.id || idx}>
                  <td className="mono">{idx + 1}</td>
                  <td className="strong-cell">{m.label}</td>
                  <td>{m.primary ? <span className="severity-badge assess-healthy">Primary</span> : 'Secondary'}</td>
                  <td className="mono">{m.physicalWidth} × {m.physicalHeight}</td>
                  <td className="mono">{m.scaleFactor}×</td>
                  <td className="mono">{m.refreshRateHz ? `${m.refreshRateHz} Hz` : '—'}</td>
                  <td className="mono">({m.bounds.x}, {m.bounds.y})</td>
                  <td className="mono">{m.rotation}°</td>
                  <td>{m.connection || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DataPanel>
    )}

    <div className="panel-grid">
      <DataPanel title="Displays" icon="display">{displays.length ? displays.map((display, index) => <div key={`display-${index}`}>
        <DataRow label={`Display ${index + 1}`} value={display.model || 'Model not reported'} />
        <DataRow label="Resolution" value={display.resolutionX && display.resolutionY ? `${display.resolutionX} × ${display.resolutionY}` : 'Not reported'} />
        <DataRow label="Refresh rate" value={display.currentRefreshRate ? `${display.currentRefreshRate} Hz` : 'Not reported'} />
        <DataRow label="Connection" value={display.connection || 'Internal / Direct'} />
      </div>) : <DataRow label="Display information" value="Not reported by graphics driver" />}</DataPanel>
      <DataPanel title="Display connectors, backlight & audio DAC" icon="display">
        <DataRow label="Display EDID & native resolution" value={activeHardware.staticTelemetry?.drmConnectors?.some(c => c.edidBytes > 0 || c.nativeMode) ? activeHardware.staticTelemetry.drmConnectors.filter(c => c.edidBytes > 0 || c.nativeMode).map(c => `${c.connector}: ${c.nativeMode || 'mode N/A'} (${c.edidBytes}B EDID)`).join(' · ') : 'Direct display pipeline'} />
        <DataRow label="Display connector link state (DP / HDMI / VGA)" value={activeHardware.staticTelemetry?.drmConnectors?.length ? activeHardware.staticTelemetry.drmConnectors.map(c => `${c.connector}: ${c.status || 'unknown'}`).join(' · ') : 'Integrated flat panel'} />
        <DataRow label="Hardware display backlight brightness" value={activeHardware.staticTelemetry?.backlights?.length ? activeHardware.staticTelemetry.backlights.map(b => `${b.name}: ${b.actual ?? 'N/A'} / ${b.max ?? 'N/A'}`).join(' · ') : 'DDC/CI / software controlled'} />
        <DataRow label="Audio DAC / codec hardware identification" value={activeHardware.staticTelemetry?.audioCodecs?.length ? activeHardware.staticTelemetry.audioCodecs.map(a => `${a.codec} (${a.vendorId || 'N/A'})`).join(' · ') : activeHardware.staticTelemetry?.audioCards?.join(' · ') || 'Realtek / High Definition Audio'} />
      </DataPanel>
    </div>
  </div>;
}
