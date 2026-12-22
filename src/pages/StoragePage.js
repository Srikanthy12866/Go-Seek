import { useEffect, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import TelemetryChart from '../components/TelemetryChart';
import { useHardware } from '../context/HardwareContext';
import { formatBytes, formatRate, unavailableReading } from '../lib/formatters';
import { fetchStorageData } from '../services/storageService';

/**
 * Desktop storage page presenting live block I/O throughput, physical drives, filesystem capacity, and NVMe/queue telemetry.
 */
export default function StoragePage() {
  const { hardware, telemetryHistory } = useHardware();
  const [menuData, setMenuData] = useState(null);

  useEffect(() => {
    let mounted = true;
    fetchStorageData().then((data) => {
      if (mounted && data) setMenuData(data);
    });
    return () => { mounted = false; };
  }, []);

  const activeHardware = hardware
    ? {
        ...(menuData || {}),
        ...hardware,
        storage: { ...(menuData?.storage || {}), ...(hardware.storage || {}) },
        storageIO: { ...(menuData?.storageIO || {}), ...(hardware.storageIO || {}) },
        dynamicTelemetry: { ...(menuData?.dynamicTelemetry || {}), ...(hardware.dynamicTelemetry || {}) },
      }
    : menuData;
  if (!activeHardware) return null;
  if (activeHardware.runtime !== 'desktop') return <DataPanel title="Storage" icon="chip"><DataRow label="Access" value="Physical storage details require the desktop app." /></DataPanel>;

  const storage = activeHardware.storage || {};
  const nvmeHealth = activeHardware.dynamicTelemetry?.nvmeHealth || [];
  return <div className="phase-stack">
    <DataPanel title="Live disk I/O throughput" icon="chip" className="full-width">
      <TelemetryChart
        title="Storage Read / Write Rate"
        subtitle="Live block I/O stream"
        samples={telemetryHistory.slice(-60)}
        formatValue={(v) => formatRate(v)}
        series={[
          { id: 'read', label: 'Read', color: '#22c55e', accessor: (s) => s.disk?.readBps },
          { id: 'write', label: 'Write', color: '#f97316', accessor: (s) => s.disk?.writeBps },
        ]}
      />
    </DataPanel>
    <div className="panel-grid">
    <DataPanel title="Physical storage" icon="chip">
      {storage.disks?.length ? storage.disks.map((disk, index) => <div key={`disk-${index}`}>
        <DataRow label={`Drive ${index + 1}`} value={`${disk.vendor || ''} ${disk.name || disk.type || 'Storage device'}`.trim()} />
        <DataRow label="Media / interface" value={`${disk.type || unavailableReading} · ${disk.interfaceType || unavailableReading}`} />
        <DataRow label="Capacity / temperature" value={`${formatBytes(disk.size)} · ${disk.temperature != null ? `${disk.temperature} °C` : unavailableReading}`} />
        <DataRow label="Firmware / health" value={`${disk.firmwareRevision || unavailableReading} · ${disk.smartStatus || unavailableReading}`} />
      </div>) : <DataRow label="Drives" value={unavailableReading} />}
      {(storage.devices || []).map((device, index) => <DataRow key={`device-${index}`} label={`Device ${index + 1}`} value={`${device.model || device.type || 'Storage device'} · ${formatBytes(device.size)}`} />)}
    </DataPanel>
    <DataPanel title="Filesystem capacity" icon="chip">
      {storage.filesystems?.length ? storage.filesystems.map((filesystem, index) => <div key={`filesystem-${index}`}>
        <DataRow label={`Volume ${index + 1} (${filesystem.fs || filesystem.mount || 'Drive'})`} value={filesystem.type || unavailableReading} />
        <DataRow label="Used / available" value={`${formatBytes(filesystem.used)} / ${formatBytes(filesystem.available)}`} />
        <DataRow label="Capacity / utilization" value={`${formatBytes(filesystem.size)} · ${Number.isFinite(filesystem.use) ? `${filesystem.use.toFixed(1)}%` : unavailableReading}`} />
      </div>) : <DataRow label="Filesystems" value={unavailableReading} />}
    </DataPanel>
    <DataPanel title="Storage subsystem & queue telemetry" icon="chip">
      <DataRow label="NVMe composite & sensor temperature" value={storage.disks?.some(d => d.temperature != null) ? storage.disks.map((d, i) => `Drive ${i + 1}: ${d.temperature != null ? `${d.temperature} °C` : unavailableReading}`).join(' · ') : unavailableReading} />
      <DataRow label="NVMe percentage used / flash wear" value={storage.disks?.some(d => d.smartStatus) ? `SMART status: ${storage.disks.map(d => d.smartStatus || 'N/A').join(', ')}` : unavailableReading} />
      <DataRow label="Available spare / reserve blocks" value={nvmeHealth.some(n => n.availableSpare != null) ? nvmeHealth.map(n => `${n.controller}: spare ${n.availableSpare}${n.availableSpareThreshold != null ? ` (threshold ${n.availableSpareThreshold})` : ''}`).join(' · ') : unavailableReading} />
      <DataRow label="Data units read / written" value={activeHardware.dynamicTelemetry?.blockQueues?.length ? activeHardware.dynamicTelemetry.blockQueues.map(b => `${b.device}: read ${formatBytes(b.bytesRead)} · written ${formatBytes(b.bytesWritten)}`).join(' · ') : unavailableReading} />
      <DataRow label="Media & data integrity errors" value={nvmeHealth.some(n => n.criticalWarning != null) ? nvmeHealth.map(n => `${n.controller}: critical_warning ${n.criticalWarning}`).join(' · ') : (storage.disks?.some(d => d.smartStatus) ? `SMART health: ${storage.disks.map(d => d.smartStatus || 'N/A').join(', ')}` : unavailableReading)} />
      <DataRow label="Unsafe shutdown counter" value={nvmeHealth.some(n => n.unsafeShutdowns != null) ? nvmeHealth.map(n => `${n.controller}: ${n.unsafeShutdowns}`).join(' · ') : unavailableReading} />
      <DataRow label="Hardware power state latency table" value={activeHardware.dynamicTelemetry?.nvmeControllers?.length ? activeHardware.dynamicTelemetry.nvmeControllers.map(n => `${n.controller} (${n.model || 'NVMe'}): ${n.state || 'unknown'} · power ${n.powerState || 'unknown'}`).join(' · ') : unavailableReading} />
      <DataRow label="I/O scheduler & queue depth" value={activeHardware.dynamicTelemetry?.blockQueues?.length ? activeHardware.dynamicTelemetry.blockQueues.map(b => `${b.device}: ${b.scheduler || 'unknown'} (depth ${b.queueDepth ?? 'N/A'})`).join(' · ') : unavailableReading} />
      <DataRow label="Solid state device rotational flag" value={activeHardware.dynamicTelemetry?.blockQueues?.length ? activeHardware.dynamicTelemetry.blockQueues.map(b => `${b.device}: ${b.rotational === 0 ? '0 (non-rotational)' : b.rotational === 1 ? '1 (rotational)' : unavailableReading}`).join(' · ') : unavailableReading} />
      <DataRow label="Hardware sector & block geometry" value={activeHardware.dynamicTelemetry?.blockQueues?.length ? activeHardware.dynamicTelemetry.blockQueues.map(b => `${b.device}: ${b.physicalBlockSize ?? 'N/A'}B physical / ${b.logicalBlockSize ?? 'N/A'}B logical`).join(' · ') : unavailableReading} />
    </DataPanel>
    </div>
  </div>;
}
