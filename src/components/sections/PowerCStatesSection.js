import React from 'react';
import { DataPanel, DataRow } from '../HardwareUI';
import { formatFrequency, unavailableReading } from '../../lib/formatters';

/**
 * Displays CPU scaling governor, HWP/EPP limits, RAPL energy readings, C-state residency, and clocksource info.
 * @param {{ hardware: Object }} props
 */
export default function PowerCStatesSection({ hardware }) {
  const socLive = hardware.socLive || {};
  return (
    <DataPanel title="CPU power & C-states" icon="chip">
      <DataRow label="Active scaling governor & driver" value={`${socLive.governor || hardware.cpu?.governor || 'Not reported'}${(socLive.scalingDriver || hardware.cpuInventory?.scalingDriver) ? ` · ${socLive.scalingDriver || hardware.cpuInventory?.scalingDriver}` : ''}`} />
      <DataRow label="CPU Speed Shift / HWP limits" value={hardware.cpuInventory?.scalingMinMhz && hardware.cpuInventory?.scalingMaxMhz ? `${hardware.cpuInventory.scalingMinMhz} MHz – ${hardware.cpuInventory.scalingMaxMhz} MHz` : `${formatFrequency(hardware.cpu?.minSpeedGhz)} – ${formatFrequency(hardware.cpu?.maxSpeedGhz)}`} />
      <DataRow label="Energy Performance Preference (EPP)" value={socLive.epp || hardware.cpuInventory?.energyPreference || unavailableReading} />
      <DataRow label="Live RAPL package power" value={socLive.packagePowerWatts != null ? `${socLive.packagePowerWatts} W` : 'RAPL counter restricted / unavailable'} mono />
      <DataRow label="Deep sleep C-state residency" value={hardware.dynamicTelemetry?.cpuidleStates?.length ? hardware.dynamicTelemetry.cpuidleStates.map(s => `${s.name}: ${s.residencyUs != null ? `${(s.residencyUs / 1e6).toFixed(1)}s` : 'N/A'}`).join(' · ') : unavailableReading} />
      <DataRow label="C-state latency thresholds" value={hardware.dynamicTelemetry?.cpuidleStates?.length ? hardware.dynamicTelemetry.cpuidleStates.map(s => `${s.name}: ${s.latencyUs ?? 'N/A'} µs`).join(' · ') : unavailableReading} />
      <DataRow label="Intel RAPL package energy" value={hardware.dynamicTelemetry?.raplPackageJoules != null ? `${hardware.dynamicTelemetry.raplPackageJoules} J` : 'RAPL counter restricted / unavailable'} />
      <DataRow label="DRAM subsystem RAPL energy" value={hardware.dynamicTelemetry?.raplDramJoules != null ? `${hardware.dynamicTelemetry.raplDramJoules} J` : 'RAPL DRAM domain restricted / unavailable'} />
      <DataRow label="CPU under-voltage / overclocking offsets (MSR)" value={hardware.staticTelemetry?.msrAccess || 'MSR interface restricted (/dev/cpu/*/msr)'} />
      <DataRow label="Clock tree & system clocksource" value={hardware.staticTelemetry?.clocksourceCurrent ? `Current: ${hardware.staticTelemetry.clocksourceCurrent} · Available: ${hardware.staticTelemetry.clocksourceAvailable || 'N/A'}` : unavailableReading} />
    </DataPanel>
  );
}
