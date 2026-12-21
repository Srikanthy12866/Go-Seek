import React from 'react';

/**
 * Renders a monochrome SVG icon by name from the built-in hardware icon set.
 * @param {{ name: string, size?: number }} props
 */
export function Icon({ name, size = 18 }) {
  const paths = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    chip: <><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9 1v5m6-5v5m-6 12v5m6-5v5M1 9h5m-5 6h5m12-6h5m-5 6h5" /></>,
    display: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8m-4-4v4" /></>,
    wifi: <><path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 20h.01" /><path d="M2 9a15 15 0 0 1 20 0" /></>,
    globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a15 15 0 0 1 0 18m0-18a15 15 0 0 0 0 18" /></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.6 9a7 7 0 0 1 11.7-2L20 12M4 12l2.7 5a7 7 0 0 0 11.7-2" /></>,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5m-5 5V3" /></>,
    copy: <><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></>,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

/**
 * Displays a single label/value telemetry row, falling back to 'Not reported' when empty.
 * @param {{ label: string, value: any, mono?: boolean }} props
 */
export function DataRow({ label, value, mono = false }) {
  return (
    <div className="data-row">
      <span className="data-row-label">{label}</span>
      <strong className={`data-row-value ${mono ? 'mono' : ''}`}>{value || 'Not reported'}</strong>
    </div>
  );
}

/**
 * Section container with an icon, heading, and body content for grouping telemetry rows.
 * @param {{ title: string, icon: string, children: React.ReactNode, className?: string }} props
 */
export function DataPanel({ title, icon, children, className = '' }) {
  return (
    <section className={`data-panel ${className}`}>
      <div className="panel-heading">
        <span className="panel-icon"><Icon name={icon} size={18} /></span>
        <h2>{title}</h2>
      </div>
      <div className="panel-content">{children}</div>
    </section>
  );
}