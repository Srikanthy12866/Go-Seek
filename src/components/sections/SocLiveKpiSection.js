import React from 'react';
import { formatBytes, formatFrequency } from '../../lib/formatters';

/**
 * Renders the top-level KPI metric strip for logical cores, installed RAM, live CPU speed/power, and GPU count.
 * @param {{ hardware: Object }} props
 */
export default function SocLiveKpiSection({ hardware }) {
  const socLive = hardware.socLive || {};
  return (
    <div className="metric-strip">
      <div className="metric">
        <span className="metric-label">PROCESSOR CORES</span>
        <strong>{hardware.cpu?.logicalCores}</strong>
        <span className="metric-foot">{hardware.cpu?.physicalCores || 'N/A'} PHYSICAL CORES</span>
        <span className="metric-glyph">01</span>
      </div>
      <div className="metric">
        <span className="metric-label">SYSTEM MEMORY</span>
        <strong>{formatBytes(hardware.memory?.totalBytes)}</strong>
        <span className="metric-foot">OS-REPORTED INSTALLED RAM</span>
        <span className="metric-glyph">02</span>
      </div>
      <div className="metric">
        <span className="metric-label">CPU SPEED · LIVE</span>
        <strong className="metric-resolution">{formatFrequency(hardware.cpu?.averageSpeedGhz)}</strong>
        <span className="metric-foot">
          {socLive.packagePowerWatts != null
            ? `${socLive.packagePowerWatts} W PKG POWER`
            : socLive.loadAverage1m != null
              ? `LOAD ${socLive.loadAverage1m} · LIVE`
              : 'LIVE AVERAGE'}
        </span>
        <span className="metric-glyph">03</span>
      </div>
      <div className="metric">
        <span className="metric-label">GRAPHICS ADAPTERS</span>
        <strong className="metric-online">{(hardware.graphics || []).length}</strong>
        <span className="metric-foot">DETECTED CONTROLLERS</span>
        <span className="metric-glyph">04</span>
      </div>
    </div>
  );
}
