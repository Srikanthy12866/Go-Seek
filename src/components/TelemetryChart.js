import React from 'react';

/**
 * Formats a numeric telemetry reading for chart display, returning 'N/A' for non-finite values.
 * @param {number} v - Numeric sample value to format.
 */
function defaultFormat(v) {
  if (!Number.isFinite(v)) return 'N/A';
  return Math.abs(v) >= 100 ? String(Math.round(v)) : v.toFixed(1);
}

/**
 * Lightweight, zero-dependency SVG time-series chart supporting 1 or 2 series.
 */
export default function TelemetryChart({
  title,
  subtitle = '',
  samples = [],
  series = [],
  maxY = null,
  formatValue = defaultFormat,
  emptyMessage = 'Collecting telemetry samples…',
}) {
  const validSamples = samples.filter((s) => s && Number.isFinite(s.t));
  const allValues = series.flatMap((ser) =>
    validSamples.map((s) => ser.accessor(s)).filter(Number.isFinite)
  );

  const computedMax = maxY != null
    ? maxY
    : Math.max(...allValues, 1) * 1.1;

  const width = 520;
  const height = 130;
  const padX = 12;
  const padTop = 14;
  const padBottom = 18;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const buildPath = (accessor) => {
    const pts = [];
    validSamples.forEach((sample, index) => {
      const value = accessor(sample);
      if (!Number.isFinite(value)) return;
      const x = validSamples.length === 1
        ? padX + plotW / 2
        : padX + (index / (validSamples.length - 1)) * plotW;
      const clamped = Math.max(0, Math.min(value, computedMax));
      const y = padTop + plotH - (clamped / (computedMax || 1)) * plotH;
      pts.push({ x, y, value });
    });
    return pts;
  };

  const primarySeries = series[0];
  const primaryValues = primarySeries
    ? validSamples.map((s) => primarySeries.accessor(s)).filter(Number.isFinite)
    : [];
  const latestPrimary = primaryValues.length ? primaryValues[primaryValues.length - 1] : null;
  const avgPrimary = primaryValues.length
    ? primaryValues.reduce((a, b) => a + b, 0) / primaryValues.length
    : null;
  const peakPrimary = primaryValues.length ? Math.max(...primaryValues) : null;

  return (
    <div className="telemetry-chart-card">
      <div className="telemetry-chart-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <h3>{title}</h3>
            {allValues.length > 0 && (
              <span className="chart-live-pill">
                <span className="live-dot" /> LIVE
              </span>
            )}
          </div>
          {subtitle && <span className="telemetry-chart-sub">{subtitle}</span>}
        </div>
        <div className="telemetry-chart-legend">
          {series.map((ser) => {
            const vals = validSamples.map((s) => ser.accessor(s)).filter(Number.isFinite);
            const cur = vals.length ? vals[vals.length - 1] : null;
            return (
              <span key={ser.id} className="telemetry-legend-item">
                <i style={{ backgroundColor: ser.color }} />
                <span>{ser.label}: <strong>{cur != null ? formatValue(cur) : 'N/A'}</strong></span>
              </span>
            );
          })}
        </div>
      </div>

      {allValues.length ? (
        <svg
          className="telemetry-svg"
          role="img"
          aria-label={`${title} historical chart`}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * ratio;
            return (
              <line
                key={ratio}
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                className="frequency-gridline"
              />
            );
          })}
          {series.map((ser) => {
            const pts = buildPath(ser.accessor);
            if (!pts.length) return null;
            const polyline = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            const area = pts.length > 1
              ? `${pts[0].x.toFixed(1)},${padTop + plotH} ${polyline} ${pts[pts.length - 1].x.toFixed(1)},${padTop + plotH}`
              : null;
            const last = pts[pts.length - 1];
            return (
              <g key={ser.id}>
                {area && (
                  <polygon
                    points={area}
                    fill={ser.color}
                    fillOpacity="0.14"
                  />
                )}
                {pts.length > 1 && (
                  <polyline
                    points={polyline}
                    fill="none"
                    stroke={ser.color}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                <circle cx={last.x} cy={last.y} r="3.8" fill={ser.color} />
              </g>
            );
          })}
        </svg>
      ) : (
        <div className="frequency-chart-empty">{emptyMessage}</div>
      )}

      <div className="telemetry-chart-footer">
        <span>Current: <strong>{latestPrimary != null ? formatValue(latestPrimary) : 'N/A'}</strong></span>
        <span>Avg: <strong>{avgPrimary != null ? formatValue(avgPrimary) : 'N/A'}</strong></span>
        <span>Peak: <strong>{peakPrimary != null ? formatValue(peakPrimary) : 'N/A'}</strong></span>
        <span>Scale: <strong>0 – {formatValue(computedMax)}</strong></span>
      </div>
    </div>
  );
}
