import React from 'react';
import { DataPanel, DataRow } from '../HardwareUI';
import { formatVoltage } from '../../lib/formatters';

/**
 * Displays CPU microcode revision, thermal zones, throttling counters, rail voltages, and fan sensors.
 * @param {{ hardware: Object }} props
 */
export default function FirmwareSensorsSection({ hardware }) {
  return (
    <DataPanel title="Firmware & sensors" icon="chip">
      <DataRow label="CPU microcode revision" value={hardware.cpu?.microcodeRevision} />
      <DataRow label="CPU temperature" value={hardware.cpu?.temperatureC != null ? `${hardware.cpu.temperatureC} °C` : 'Not reported'} />
      <DataRow label="Per-core temperatures" value={hardware.cpu?.perCoreTemperatureC?.length ? hardware.cpu.perCoreTemperatureC.map((value, index) => `C${index} ${value} °C`).join(' · ') : 'Not reported'} />
      <DataRow label="Die & board thermal zones" value={hardware.dynamicTelemetry?.thermalZones?.length ? hardware.dynamicTelemetry.thermalZones.map(z => `${z.zone} (${z.type}): ${z.tempC ?? 'N/A'} °C`).join(' · ') : 'Not reported'} />
      <DataRow label="Thermal trip points & actions" value={hardware.dynamicTelemetry?.thermalZones?.some(z => z.trips?.length) ? hardware.dynamicTelemetry.thermalZones.filter(z => z.trips?.length).map(z => `${z.zone} [${z.trips.join(', ')}]`).join(' · ') : 'Not reported'} />
      <DataRow label="Thermal cooling device states" value={hardware.dynamicTelemetry?.coolingDevices?.length ? hardware.dynamicTelemetry.coolingDevices.map(c => `${c.device} (${c.type}): ${c.curState ?? 0}/${c.maxState ?? 0}`).join(' · ') : 'Not reported'} />
      <DataRow label="Thermal throttling events" value={hardware.dynamicTelemetry?.coreThrottleCount != null || hardware.dynamicTelemetry?.packageThrottleCount != null ? `Core: ${hardware.dynamicTelemetry.coreThrottleCount ?? 0} · Package: ${hardware.dynamicTelemetry.packageThrottleCount ?? 0}` : '0 events reported'} />
      <DataRow label="Core & rail voltages" value={hardware.dynamicTelemetry?.hwmonVoltages?.length ? hardware.dynamicTelemetry.hwmonVoltages.join(' · ') : formatVoltage(hardware.soc?.voltage)} />
      {(hardware.sensors?.fans || []).map((fan, index) => (
        <DataRow
          key={`fan-${index}`}
          label={fan.label || `Fan ${index + 1}`}
          value={`${fan.rpm} RPM${fan.pwmDutyPercent != null ? ` · ${fan.pwmDutyPercent}% PWM` : ''}${fan.controller ? ` · ${fan.controller}` : ''}`}
        />
      ))}
      {!(hardware.sensors?.fans || []).length && <DataRow label="Fan speeds & PWM duty cycles" value="No active tachometer / PWM channels reported by hwmon" />}
    </DataPanel>
  );
}
