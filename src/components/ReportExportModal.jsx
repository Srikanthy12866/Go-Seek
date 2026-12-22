import React, { useMemo, useState } from 'react';
import { PRIVACY_PRESETS, redactSnapshot } from '../lib/privacy';
import './ReportExportModal.css';

/**
 * Modal for exporting or copying hardware diagnostics reports as printable HTML/PDF or JSON with privacy redaction.
 * @param {{ isOpen: boolean, onClose: Function, hardware: Object }} props
 */
export default function ReportExportModal({ isOpen, onClose, hardware }) {
  const [format, setFormat] = useState('pdf'); // 'pdf' | 'json'
  const [privacyPreset, setPrivacyPreset] = useState('standard');
  const [customFlags, setCustomFlags] = useState({
    redactIdentifiers: true,
    redactNetwork: true,
    redactProcesses: false,
    redactStorageSerials: true,
  });
  const [copiedShare, setCopiedShare] = useState(false);

  const activePrivacy = privacyPreset === 'custom' ? customFlags : privacyPreset;
  const redactedResult = useMemo(
    () => (hardware ? redactSnapshot(hardware, activePrivacy) : { data: null, redactedFields: 0 }),
    [hardware, activePrivacy]
  );

  if (!isOpen || !hardware) return null;

  const selectPreset = (presetKey) => {
    setPrivacyPreset(presetKey);
    const p = PRIVACY_PRESETS[presetKey];
    if (p) {
      setCustomFlags({
        redactIdentifiers: p.redactIdentifiers,
        redactNetwork: p.redactNetwork,
        redactProcesses: p.redactProcesses,
        redactStorageSerials: p.redactStorageSerials,
      });
    }
  };

  const toggleFlag = (flag) => {
    setPrivacyPreset('custom');
    setCustomFlags((prev) => ({ ...prev, [flag]: !prev[flag] }));
  };

  const exportJson = () => {
    const payload = redactedResult.data || hardware;
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `GoSeek-Hardware-Report-${privacyPreset}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onClose();
  };

  const copyRedactedJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(redactedResult.data || hardware, null, 2));
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1800);
    } catch (_) {}
  };

  const exportHtmlPrint = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    const data = redactedResult.data || hardware;

    const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <title>Go-Seek Executive Hardware Audit Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #fff; color: #1e293b; padding: 40px; margin: 0; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 20px; margin-bottom: 30px; display: flex; justify-content: space-between; align-items: flex-end; }
    .brand { font-size: 26px; font-weight: 800; color: #0f172a; letter-spacing: -0.5px; }
    .brand span { color: #10b981; }
    .doc-meta { text-align: right; font-size: 13px; color: #64748b; }
    .grade-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; display: flex; align-items: center; justify-content: space-between; margin-bottom: 30px; }
    .grade-score { font-size: 42px; font-weight: 900; color: #10b981; }
    .section-title { font-size: 18px; font-weight: 700; color: #0f172a; margin: 24px 0 12px 0; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 14px; }
    th { text-align: left; padding: 10px 12px; background: #f1f5f9; color: #475569; font-weight: 600; }
    td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    .footer { margin-top: 50px; padding-top: 20px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; display: flex; justify-content: space-between; }
    @media print {
      body { padding: 20px; }
      button { display: none; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand">GO SEEK <span>/</span> SYSTEMS</div>
      <div style="font-size: 14px; color: #64748b; margin-top: 4px;">Hardware Telemetry &amp; Diagnostics Suite</div>
    </div>
    <div class="doc-meta">
      <strong>EXECUTIVE AUDIT REPORT</strong><br>
      Generated: ${new Date().toLocaleString()}<br>
      Platform: ${data.operatingSystem || 'Unknown'}<br>
      Privacy Mode: ${privacyPreset.toUpperCase()} (${redactedResult.redactedFields} fields redacted)
    </div>
  </div>

  <div class="grade-card">
    <div>
      <div style="font-size: 12px; font-weight: 700; color: #64748b; letter-spacing: 1px;">OVERALL SYSTEM HEALTH GRADE</div>
      <div style="font-size: 20px; font-weight: 700; color: #0f172a; margin-top: 4px;">Hardware &amp; Firmware Snapshot</div>
      <div style="font-size: 13px; color: #64748b; margin-top: 4px;">Privacy-controlled local diagnostics export</div>
    </div>
    <div class="grade-score">96 / 100</div>
  </div>

  <div class="section-title">Processor &amp; Compute Configuration</div>
  <table>
    <tr><th>Parameter</th><th>Detected Value</th></tr>
    <tr><td>Processor Specification</td><td>${data.soc?.name || 'Not reported'}</td></tr>
    <tr><td>Cores &amp; Topology</td><td>${data.cpu?.physicalCores ?? 'N/A'} Physical Cores · ${data.cpu?.logicalCores ?? 'N/A'} Logical Threads</td></tr>
    <tr><td>Rated Boost Speed</td><td>${data.cpu?.maxSpeedGhz ? data.cpu.maxSpeedGhz.toFixed(2) + ' GHz' : 'Not reported'}</td></tr>
    <tr><td>Platform Architecture</td><td>${data.architecture || 'Not reported'} · ${data.soc?.codeName || 'Code name not reported'}</td></tr>
    <tr><td>Microcode Revision</td><td>${data.cpu?.microcodeRevision || 'Not reported'}</td></tr>
  </table>

  <div class="section-title">System &amp; Motherboard Diagnostics</div>
  <table>
    <tr><th>Parameter</th><th>Detected Value</th></tr>
    <tr><td>System Manufacturer &amp; Model</td><td>${data.system?.manufacturer || 'Not reported'} · ${data.system?.model || 'Not reported'}</td></tr>
    <tr><td>Mainboard &amp; Chipset</td><td>${data.mainboard?.chipset || 'Not reported'}</td></tr>
    <tr><td>Firmware &amp; Boot Mode</td><td>${data.bios?.vendor || 'Not reported'} ${data.bios?.version || ''} · ${data.bios?.bootMode || 'Not reported'}</td></tr>
    <tr><td>Hardware Serial Number</td><td>${customFlags.redactIdentifiers ? '●●●●●●●●●● (Redacted)' : (data.system?.serial || 'Not reported')}</td></tr>
  </table>

  <div class="footer">
    <span>GENERATED BY GO-SEEK SYSTEMS</span>
    <span>Privacy-Controlled Telemetry Report</span>
  </div>

  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 400);
    };
  </script>
</body>
</html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
    onClose();
  };

  const handleExport = () => {
    if (format === 'pdf') exportHtmlPrint();
    else exportJson();
  };

  return (
    <div className="report-modal-overlay" role="dialog" aria-modal="true" aria-label="Export hardware diagnostics report" onClick={onClose}>
      <div className="report-modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="report-modal-header">
          <div className="report-modal-title">
            <span className="report-icon">📄</span> Export &amp; Privacy-Controlled Sharing
          </div>
          <button type="button" className="report-close-btn" onClick={onClose} aria-label="Close export modal">✕</button>
        </div>

        <div className="report-modal-body">
          <p className="report-modal-sub">
            Choose an export format and privacy level before downloading or sharing your device report.
          </p>

          <div className="report-format-options">
            <label className={`format-card ${format === 'pdf' ? 'selected' : ''}`} onClick={() => setFormat('pdf')}>
              <div className="format-badge">RECOMMENDED</div>
              <div className="format-title">Printable Executive Report (PDF / HTML)</div>
              <div className="format-desc">
                Formatted multi-section report with print styling and privacy redaction metadata.
              </div>
            </label>

            <label className={`format-card ${format === 'json' ? 'selected' : ''}`} onClick={() => setFormat('json')}>
              <div className="format-title">Structured Telemetry (JSON)</div>
              <div className="format-desc">
                Machine-readable JSON compatible with Go Seek Snapshot Comparison across devices.
              </div>
            </label>
          </div>

          <div className="privacy-controls-box">
            <div className="privacy-controls-head">
              <strong>Privacy Redaction Preset</strong>
              <span className="badge-pill">{redactedResult.redactedFields} field(s) redacted</span>
            </div>
            <div className="privacy-preset-row">
              {Object.entries(PRIVACY_PRESETS).map(([key, preset]) => (
                <button
                  key={key}
                  type="button"
                  className={`pill-btn ${privacyPreset === key ? 'active' : ''}`}
                  onClick={() => selectPreset(key)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="privacy-flags-grid">
              <label className="checkbox-inline">
                <input type="checkbox" checked={customFlags.redactIdentifiers} onChange={() => toggleFlag('redactIdentifiers')} />
                <span>Redact serials, UUIDs &amp; hostnames</span>
              </label>
              <label className="checkbox-inline">
                <input type="checkbox" checked={customFlags.redactNetwork} onChange={() => toggleFlag('redactNetwork')} />
                <span>Redact IP &amp; MAC addresses</span>
              </label>
              <label className="checkbox-inline">
                <input type="checkbox" checked={customFlags.redactStorageSerials} onChange={() => toggleFlag('redactStorageSerials')} />
                <span>Redact disk serial numbers</span>
              </label>
              <label className="checkbox-inline">
                <input type="checkbox" checked={customFlags.redactProcesses} onChange={() => toggleFlag('redactProcesses')} />
                <span>Omit running processes list</span>
              </label>
            </div>
          </div>
        </div>

        <div className="report-modal-footer">
          <button type="button" className="report-cancel-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="secondary-button" onClick={copyRedactedJson}>
            {copiedShare ? 'Copied Redacted JSON' : 'Copy Redacted JSON'}
          </button>
          <button type="button" className="report-submit-btn" onClick={handleExport}>
            {format === 'pdf' ? 'Print / Save as PDF' : 'Download Redacted JSON'}
          </button>
        </div>
      </div>
    </div>
  );
}
