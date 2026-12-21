import { useEffect, useMemo, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import { useHardware } from '../context/HardwareContext';
import { compareSnapshots } from '../lib/compareSnapshots';
import { PRIVACY_PRESETS, redactSnapshot } from '../lib/privacy';
import { formatBytes } from '../lib/formatters';

/**
 * Reports and comparison page for scheduled diagnostic snapshots, privacy-redacted report sharing, and side-by-side device diffs.
 */
export default function ReportsComparePage() {
  const { hardware } = useHardware();

  // Scheduled reports state (desktop)
  const [scheduleInfo, setScheduleInfo] = useState(null);
  const [reports, setReports] = useState([]);
  const [runningNow, setRunningNow] = useState(false);
  const [previewReport, setPreviewReport] = useState(null);

  // Privacy quick-share state
  const [sharePreset, setSharePreset] = useState('standard');
  const [copiedShare, setCopiedShare] = useState(false);

  // Snapshot comparison state (works in both desktop and browser)
  const [snapshotA, setSnapshotA] = useState(null);
  const [snapshotALabel, setSnapshotALabel] = useState('Current device');
  const [snapshotB, setSnapshotB] = useState(null);
  const [snapshotBLabel, setSnapshotBLabel] = useState('');
  const [compareError, setCompareError] = useState('');
  const [onlyChanged, setOnlyChanged] = useState(false);

  const isDesktop = hardware?.runtime === 'desktop' && Boolean(window.deviceHardware?.getReportSchedule);

  const loadScheduled = async () => {
    const api = window.deviceHardware;
    if (!api?.getReportSchedule) return;
    const [info, list] = await Promise.all([
      api.getReportSchedule(),
      api.listScheduledReports?.() || [],
    ]);
    setScheduleInfo(info);
    setReports(Array.isArray(list) ? list : []);
  };

  useEffect(() => {
    if (isDesktop) loadScheduled().catch(() => {});
  }, [isDesktop]);

  const effectiveA = snapshotA || hardware;
  const comparison = useMemo(
    () => (effectiveA && snapshotB ? compareSnapshots(effectiveA, snapshotB) : null),
    [effectiveA, snapshotB]
  );

  const redactedPreview = useMemo(
    () => (hardware ? redactSnapshot(hardware, sharePreset) : { data: null, redactedFields: 0 }),
    [hardware, sharePreset]
  );

  const updateSchedule = async (patch) => {
    if (!scheduleInfo || !window.deviceHardware?.setReportSchedule) return;
    const nextConfig = await window.deviceHardware.setReportSchedule({
      ...scheduleInfo.config,
      ...patch,
    });
    setScheduleInfo((prev) => ({ ...prev, config: nextConfig }));
  };

  const runReportNow = async () => {
    if (!window.deviceHardware?.runScheduledReport) return;
    setRunningNow(true);
    try {
      await window.deviceHardware.runScheduledReport();
      await loadScheduled();
    } finally {
      setRunningNow(false);
    }
  };

  const openPreview = async (filename) => {
    const res = await window.deviceHardware?.readScheduledReport?.(filename);
    if (res) setPreviewReport(res);
  };

  const removeReport = async (filename) => {
    await window.deviceHardware?.deleteScheduledReport?.(filename);
    if (previewReport?.filename === filename) setPreviewReport(null);
    await loadScheduled();
  };

  const loadSnapshotFile = (file, slot) => {
    if (!file) return;
    setCompareError('');
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!parsed || typeof parsed !== 'object') throw new Error('Snapshot JSON must be an object');
        if (slot === 'A') {
          setSnapshotA(parsed);
          setSnapshotALabel(file.name);
        } else {
          setSnapshotB(parsed);
          setSnapshotBLabel(file.name);
        }
      } catch (err) {
        setCompareError(`Could not parse ${file.name}: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  const loadSavedReportIntoB = async (filename) => {
    const res = await window.deviceHardware?.readScheduledReport?.(filename);
    if (!res || res.format !== 'json') return;
    try {
      setSnapshotB(JSON.parse(res.content));
      setSnapshotBLabel(filename);
      setCompareError('');
    } catch (err) {
      setCompareError(`Could not parse ${filename}: ${err.message}`);
    }
  };

  const copyRedacted = async () => {
    if (!redactedPreview.data) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(redactedPreview.data, null, 2));
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1800);
    } catch (_) {}
  };

  const downloadRedacted = () => {
    if (!redactedPreview.data) return;
    const blob = new Blob([JSON.stringify(redactedPreview.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `goseek-share-${sharePreset}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="phase-stack">
      {/* Scheduled Diagnostic Reports */}
      <DataPanel title="Scheduled diagnostic reports" icon="download" className="full-width">
        {isDesktop && scheduleInfo ? (
          <>
            <div className="toolbar-row">
              <div className="toolbar-controls">
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={scheduleInfo.config.enabled}
                    onChange={(e) => updateSchedule({ enabled: e.target.checked })}
                  />
                  <span>Enable scheduled snapshots</span>
                </label>
                <label className="inline-label">
                  Every:
                  <select
                    className="inline-select"
                    aria-label="Schedule interval"
                    value={scheduleInfo.config.intervalMinutes}
                    onChange={(e) => updateSchedule({ intervalMinutes: Number(e.target.value) })}
                  >
                    <option value={15}>15 minutes</option>
                    <option value={60}>1 hour</option>
                    <option value={360}>6 hours</option>
                    <option value={1440}>24 hours</option>
                  </select>
                </label>
                <label className="inline-label">
                  Format:
                  <select
                    className="inline-select"
                    aria-label="Report format"
                    value={scheduleInfo.config.format}
                    onChange={(e) => updateSchedule({ format: e.target.value })}
                  >
                    <option value="json">JSON</option>
                    <option value="markdown">Markdown</option>
                  </select>
                </label>
                <label className="inline-label">
                  Privacy:
                  <select
                    className="inline-select"
                    aria-label="Scheduled report privacy preset"
                    value={scheduleInfo.config.privacyPreset}
                    onChange={(e) => updateSchedule({ privacyPreset: e.target.value })}
                  >
                    <option value="standard">Standard Share</option>
                    <option value="strict">Strict Anonymous</option>
                    <option value="full">Full (Unredacted)</option>
                  </select>
                </label>
              </div>
              <div className="toolbar-controls">
                <button type="button" className="primary-button" onClick={runReportNow} disabled={runningNow}>
                  {runningNow ? 'Generating…' : 'Run Report Now'}
                </button>
                <button type="button" className="secondary-button" onClick={() => window.deviceHardware?.openReportsFolder?.()}>
                  Open Folder
                </button>
              </div>
            </div>

            <DataRow
              label="Reports directory"
              value={scheduleInfo.reportsDir}
              mono
            />
            <DataRow
              label="Last scheduled capture"
              value={scheduleInfo.lastRunAt ? new Date(scheduleInfo.lastRunAt).toLocaleString() : 'Never'}
            />

            {reports.length > 0 ? (
              <div className="table-scroll" style={{ marginTop: '12px' }}>
                <table className="diagnostics-table">
                  <thead>
                    <tr>
                      <th>Filename</th>
                      <th>Format</th>
                      <th>Size</th>
                      <th>Created</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((r) => (
                      <tr key={r.filename}>
                        <td className="mono">{r.filename}</td>
                        <td>{r.format.toUpperCase()}</td>
                        <td className="mono">{formatBytes(r.sizeBytes)}</td>
                        <td>{new Date(r.createdAt).toLocaleString()}</td>
                        <td className="action-cell">
                          <button type="button" className="pill-btn" onClick={() => openPreview(r.filename)}>View</button>
                          {r.format === 'json' && (
                            <button type="button" className="pill-btn" onClick={() => loadSavedReportIntoB(r.filename)}>Compare</button>
                          )}
                          <button type="button" className="text-danger-btn" onClick={() => removeReport(r.filename)}>Delete</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted-text" style={{ marginTop: '8px' }}>No saved reports yet. Click "Run Report Now" to capture your first snapshot.</p>
            )}

            {previewReport && (
              <div className="code-preview-box">
                <div className="sub-section-heading-row">
                  <strong className="mono">{previewReport.filename}</strong>
                  <button type="button" className="pill-btn" onClick={() => setPreviewReport(null)}>Close preview</button>
                </div>
                <pre>{previewReport.content.slice(0, 6000)}{previewReport.content.length > 6000 ? '\n… (truncated)' : ''}</pre>
              </div>
            )}
          </>
        ) : (
          <DataRow label="Scheduler" value="Background scheduled reports to disk require the Electron desktop app." />
        )}
      </DataPanel>

      {/* Privacy-Controlled Report Sharing */}
      <DataPanel title="Privacy-controlled report sharing" icon="lock" className="full-width">
        <div className="toolbar-row">
          <div className="pill-group" role="group" aria-label="Privacy sharing preset">
            {Object.entries(PRIVACY_PRESETS).map(([key, preset]) => (
              <button
                key={key}
                type="button"
                className={`pill-btn ${sharePreset === key ? 'active' : ''}`}
                onClick={() => setSharePreset(key)}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="toolbar-controls">
            <span className="badge-pill">{redactedPreview.redactedFields} sensitive field(s) redacted</span>
            <button type="button" className="secondary-button" onClick={copyRedacted} disabled={!hardware}>
              {copiedShare ? 'Copied!' : 'Copy Shareable JSON'}
            </button>
            <button type="button" className="primary-button" onClick={downloadRedacted} disabled={!hardware}>
              Download Shareable JSON
            </button>
          </div>
        </div>
        <p className="muted-text">{PRIVACY_PRESETS[sharePreset]?.description}</p>
      </DataPanel>

      {/* Snapshot Comparison Across Devices */}
      <DataPanel title="Snapshot comparison across devices" icon="grid" className="full-width">
        <div className="compare-upload-row">
          <div className="compare-slot">
            <strong>Device A (Baseline): {snapshotALabel}</strong>
            <div className="toolbar-controls">
              <label className="pill-btn file-label">
                Load JSON for A
                <input type="file" accept=".json,application/json" onChange={(e) => loadSnapshotFile(e.target.files?.[0], 'A')} />
              </label>
              {snapshotA && (
                <button type="button" className="pill-btn" onClick={() => { setSnapshotA(null); setSnapshotALabel('Current device'); }}>
                  Use Current Device
                </button>
              )}
            </div>
          </div>
          <div className="compare-slot">
            <strong>Device B (Target): {snapshotBLabel || 'Select a JSON report'}</strong>
            <div className="toolbar-controls">
              <label className="pill-btn file-label">
                Load JSON for B
                <input type="file" accept=".json,application/json" aria-label="Load comparison JSON snapshot" onChange={(e) => loadSnapshotFile(e.target.files?.[0], 'B')} />
              </label>
              {hardware && !snapshotB && (
                <button
                  type="button"
                  className="pill-btn"
                  onClick={() => { setSnapshotB(hardware); setSnapshotBLabel('Current device copy'); }}
                >
                  Clone Current as Baseline
                </button>
              )}
            </div>
          </div>
        </div>

        {compareError && <div className="inline-callout">{compareError}</div>}

        {comparison ? (
          <>
            <div className="toolbar-row" style={{ marginTop: '12px' }}>
              <span className="badge-pill">
                {comparison.changedCount} difference(s) across {comparison.totalCount} parameters
              </span>
              <label className="checkbox-inline">
                <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
                <span>Show differences only</span>
              </label>
            </div>
            <div className="table-scroll">
              <table className="diagnostics-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Parameter</th>
                    <th>{snapshotALabel}</th>
                    <th>{snapshotBLabel}</th>
                    <th>Delta</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.rows
                    .filter((row) => !onlyChanged || row.changed)
                    .map((row) => (
                      <tr key={`${row.category}-${row.label}`} className={row.changed ? 'row-changed' : ''}>
                        <td>{row.category}</td>
                        <td className="strong-cell">{row.label}</td>
                        <td className="mono">{row.valueA}</td>
                        <td className="mono">{row.valueB}</td>
                        <td className="mono">{row.delta || (row.changed ? 'Changed' : 'Match')}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="muted-text" style={{ marginTop: '10px' }}>
            Upload an exported Go Seek JSON report from another computer (or a saved scheduled report above) to compare CPU, GPU, memory, storage, displays, and OS side by side.
          </p>
        )}
      </DataPanel>
    </div>
  );
}
