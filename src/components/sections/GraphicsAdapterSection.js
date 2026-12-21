import React from 'react';
import { DataPanel, DataRow } from '../HardwareUI';
import { formatBytes, formatOptional, unavailableReading } from '../../lib/formatters';

/**
 * Displays detected GPU adapters, clocks, VRAM, PCIe link metrics, NPU accelerators, and MIG slices.
 * @param {{ hardware: Object }} props
 */
export default function GraphicsAdapterSection({ hardware }) {
  return (
    <DataPanel title="Graphics adapter" icon="display">
      {(hardware.graphics || []).length ? hardware.graphics.map((gpu, index) => (
        <div key={`${gpu.model}-${index}`}>
          <DataRow label={`GPU ${index + 1}`} value={`${gpu.vendor || ''} ${gpu.model || gpu.name || 'Unknown model'}`} />
          <DataRow label="Board vendor / VRAM" value={`${gpu.subVendor || 'Not reported'} · ${gpu.vram ? `${gpu.vram} MB` : 'Shared / unavailable'}${gpu.vramDynamic ? ' (dynamic)' : ''}`} />
          <DataRow label="Bus / PCI ID" value={`${gpu.bus || 'Not reported'} · ${gpu.pciID || gpu.busAddress || 'Not reported'}`} mono />
          <DataRow label="Core / memory clock" value={`${gpu.clockCore ? `${gpu.clockCore} MHz` : 'Not reported'} · ${gpu.clockMemory ? `${gpu.clockMemory} MHz` : 'Not reported'}`} />
          <DataRow label="Driver / temperature" value={`${gpu.driverVersion || 'Not reported'} · ${gpu.temperatureGpu != null ? `${gpu.temperatureGpu} °C` : 'Not reported'}`} />
          <DataRow label="GPU code name" value={formatOptional(gpu.codeName)} />
          <DataRow label="GPU technology / die size" value={`${formatOptional(gpu.technology)} · ${formatOptional(gpu.dieSize)}`} />
          <DataRow label="Transistor count / release date" value={`${formatOptional(gpu.transistorCount)} · ${formatOptional(gpu.releaseDate)}`} />
          <DataRow label="Shaders / TMUs / ROPs" value={`${formatOptional(gpu.shaders)} · ${formatOptional(gpu.tmus)} · ${formatOptional(gpu.rops)}`} />
          <DataRow label="Memory type / bus width" value={`${formatOptional(gpu.memoryType)} · ${formatOptional(Number.isFinite(gpu.memoryBusWidthBits) ? `${gpu.memoryBusWidthBits}-bit` : gpu.memoryBusWidthBits)}`} />
          <DataRow label="Shader clock" value={formatOptional(Number.isFinite(gpu.shaderClockMhz) ? `${gpu.shaderClockMhz} MHz` : gpu.shaderClockMhz)} />
          <DataRow label="GPU BIOS version" value={formatOptional(gpu.biosVersion)} />
          <DataRow label="VRAM allocation & bandwidth" value={hardware.dynamicTelemetry?.gpuHwmon?.[index]?.vramUsedBytes != null ? `${formatBytes(hardware.dynamicTelemetry.gpuHwmon[index].vramUsedBytes)} used of ${formatBytes(hardware.dynamicTelemetry.gpuHwmon[index].vramTotalBytes)}` : `${gpu.vram ? `${gpu.vram} MB` : 'Shared / dynamic'}`} />
          <DataRow label="GPU TDP & power draw" value={hardware.dynamicTelemetry?.gpuHwmon?.[index]?.powerWatts != null ? `${hardware.dynamicTelemetry.gpuHwmon[index].powerWatts} W` : unavailableReading} />
          <DataRow label="GPU thermal sensors (edge / junction / mem)" value={gpu.temperatureGpu != null ? `Edge ${gpu.temperatureGpu} °C` : unavailableReading} />
          <DataRow label="PCIe link generation & width" value={gpu.pciLink?.currentSpeed && gpu.pciLink?.currentWidth ? `${gpu.pciLink.currentSpeed} · x${gpu.pciLink.currentWidth} (max ${gpu.pciLink.maxSpeed || 'N/A'} · x${gpu.pciLink.maxWidth || 'N/A'})` : unavailableReading} />
          <DataRow label="GPU fan speed & PWM duty cycle" value={hardware.dynamicTelemetry?.gpuHwmon?.[index]?.fanRpm != null || hardware.dynamicTelemetry?.gpuHwmon?.[index]?.pwmDutyPercent != null ? `${hardware.dynamicTelemetry.gpuHwmon[index].fanRpm ?? 'N/A'} RPM · ${hardware.dynamicTelemetry.gpuHwmon[index].pwmDutyPercent ?? 'N/A'}% PWM` : unavailableReading} />
        </div>
      )) : <DataRow label="Graphics" value="No controller details reported" />}
      <DataRow label="NPU / AI engine clock & utilization" value={hardware.staticTelemetry?.npuAccelerators?.length ? hardware.staticTelemetry.npuAccelerators.join(', ') : 'No dedicated NPU detected (/sys/class/accel)'} />
      <DataRow label="Hardware video encoder / decoder engines" value={(hardware.graphics || []).length ? `${(hardware.graphics || []).map(g => g.model || g.name).filter(Boolean).join(', ')} media engine (/sys/class/drm)` : unavailableReading} />
      <DataRow label="Multi-Instance GPU (MIG) slices" value={hardware.staticTelemetry?.migSlices?.length ? hardware.staticTelemetry.migSlices.join(', ') : 'Not enabled / unsupported on this GPU'} />
    </DataPanel>
  );
}
