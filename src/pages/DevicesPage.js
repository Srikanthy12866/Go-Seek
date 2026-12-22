import { useEffect, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import { useHardware } from '../context/HardwareContext';
import { formatOptional, unavailableReading } from '../lib/formatters';
import { fetchDevicesData } from '../services/devicesService';

/**
 * Desktop-only page detailing USB/PCI device inventories, battery status, PCIe interconnects, and embedded bus/fan sensors.
 */
export default function DevicesPage() {
  const { hardware } = useHardware();
  const [menuData, setMenuData] = useState(null);

  useEffect(() => {
    let mounted = true;
    fetchDevicesData().then((data) => {
      if (mounted && data) setMenuData(data);
    });
    return () => { mounted = false; };
  }, []);

  const activeHardware = menuData
    ? {
        ...hardware,
        ...menuData,
        staticTelemetry: { ...(hardware?.staticTelemetry || {}), ...(menuData.staticTelemetry || {}) },
        dynamicTelemetry: { ...(hardware?.dynamicTelemetry || {}), ...(menuData.dynamicTelemetry || {}) },
      }
    : hardware;
  if (!activeHardware) return null;
  if (activeHardware.runtime !== 'desktop') return <DataPanel title="Devices & power" icon="display"><DataRow label="Access" value="Host device and battery details require the desktop app." /></DataPanel>;

  const usb = activeHardware.usb || [];
  const pci = activeHardware.pci || [];
  const battery = activeHardware.battery || {};
  const telemetry = activeHardware.staticTelemetry || {};
  const dynamic = activeHardware.dynamicTelemetry || {};
  const aer = dynamic.aerSummary;
  const pcieCaps = dynamic.pcieCaps || [];
  const fans = dynamic.fans || activeHardware.sensors?.fans || [];
  const mpsValues = pcieCaps.map((c) => c.maxPayload).filter(Boolean);
  const mrrValues = pcieCaps.map((c) => c.maxReadRequest).filter(Boolean);
  const aspmValues = pcieCaps.map((c) => c.aspm).filter(Boolean);

  return <div className="panel-grid">
    <DataPanel title="USB devices" icon="display">
      <DataRow label="USB host controller speed capabilities" value={telemetry.usbRootHubs?.length ? telemetry.usbRootHubs.map(h => `${h.bus}: ${h.speedMbps || 'N/A'} Mbps${h.version ? ` (USB ${h.version})` : ''}`).join(' · ') : unavailableReading} />
      <DataRow label="USB device negotiated speeds" value={telemetry.usbDevSpeeds?.length ? telemetry.usbDevSpeeds.map(d => `${d.id}${d.product ? ` (${d.product})` : ''}: ${d.speedMbps || 'N/A'} Mbps`).join(' · ') : unavailableReading} />
      <DataRow label="Thunderbolt / USB4 domain topology" value={telemetry.thunderboltDevs?.length ? telemetry.thunderboltDevs.join(', ') : 'No Thunderbolt/USB4 devices reported'} />
      {usb.length ? usb.slice(0, 20).map((device, index) => <div key={`usb-${index}`}>
        <DataRow label={`USB device ${index + 1}`} value={device.name || device.type || 'USB device'} />
        <DataRow label="Manufacturer / bus" value={`${device.manufacturer || device.vendor || 'Not reported'} · ${device.bus || 'Not reported'}`} />
        <DataRow label="Power / removable" value={`${device.maxPower || 'Not reported'} · ${device.removable ? 'Removable' : 'Fixed / unknown'}`} />
      </div>) : <DataRow label="USB devices" value="No USB devices reported" />}
    </DataPanel>
    <DataPanel title="PCI devices & battery" icon="chip">
      {pci.length ? pci.slice(0, 20).map((device, index) => <div key={`pci-${index}`}>
        <DataRow label={`PCI device ${index + 1}`} value={`${device.vendorId || 'N/A'} · ${device.deviceId || 'N/A'}`} mono />
        <DataRow label="Class / subsystem" value={`${device.classCode || 'N/A'} · ${device.subsystemVendorId || 'N/A'}:${device.subsystemDeviceId || 'N/A'}`} mono />
      </div>) : <DataRow label="PCI inventory" value={unavailableReading} />}
      <DataRow label="Battery" value={battery.hasBattery ? `${battery.percent ?? 'N/A'}%${battery.isCharging ? ' · charging' : ''}` : 'No battery reported'} />
      <DataRow label="Battery capacity" value={battery.hasBattery ? `${battery.currentCapacity ?? 'N/A'} / ${battery.maxCapacity ?? 'N/A'} ${battery.capacityUnit || ''}` : 'Not applicable'} />
      <DataRow label="Power source" value={battery.acConnected == null ? unavailableReading : battery.acConnected ? 'AC connected' : 'Battery'} />
      <DataRow label="Estimated time remaining" value={battery.timeRemaining > 0 ? `${battery.timeRemaining} minutes` : unavailableReading} />
    </DataPanel>
    <DataPanel title="PCIe interconnects & fabrics" icon="chip">
      <DataRow label="PCIe link speed & width" value={pci.some(d => d.linkSpeed) ? pci.filter(d => d.linkSpeed).slice(0, 6).map(d => `${d.address || d.deviceId}: ${d.linkSpeed} x${d.linkWidth || '?'}`).join(' · ') : unavailableReading} />
      <DataRow label="PCIe correctable errors (AER)" value={aer ? `${aer.correctable} correctable errors across ${aer.reported} devices` : unavailableReading} />
      <DataRow label="PCIe uncorrectable non-fatal / fatal errors" value={aer ? `${aer.nonFatal} non-fatal · ${aer.fatal} fatal` : unavailableReading} />
      <DataRow label="PCIe Maximum Payload Size (MPS)" value={mpsValues.length ? mpsValues.slice(0, 6).join(' · ') : unavailableReading} />
      <DataRow label="PCIe Maximum Read Request (MRR)" value={mrrValues.length ? mrrValues.slice(0, 6).join(' · ') : unavailableReading} />
      <DataRow label="PCIe ASPM power state" value={aspmValues.length ? aspmValues.slice(0, 6).join(' · ') : unavailableReading} />
      <DataRow label="PCIe slot power allocation" value={unavailableReading} />
      <DataRow label="CXL memory device status" value={telemetry.cxlDevs?.length ? telemetry.cxlDevs.join(', ') : 'No CXL devices reported'} />
      <DataRow label="Direct Memory Access (IOMMU) groups" value={Number.isFinite(telemetry.iommuGroupCount) ? `${telemetry.iommuGroupCount} IOMMU groups` : unavailableReading} />
    </DataPanel>
    <DataPanel title="Embedded interfaces & sensors" icon="chip">
      <DataRow label="I2C & Serial buses" value={telemetry.i2cBuses?.length || telemetry.uartPorts?.length ? `I2C: ${telemetry.i2cBuses?.length || 0} · UART: ${(telemetry.uartPorts || []).join(', ') || 'none'}` : unavailableReading} />
      <DataRow label="Hardware interrupts (IRQs)" value={dynamic.activeHardwareIrqs?.length ? dynamic.activeHardwareIrqs.join(' · ') : unavailableReading} />
      <DataRow label="High Precision Event Timer (HPET)" value={formatOptional(telemetry.clocksourceCurrent)} />
      <DataRow label="Real-Time Clock (RTC) battery state" value={telemetry.rtcInfo ? `${telemetry.rtcInfo.name}: ${telemetry.rtcInfo.date || 'N/A'} ${telemetry.rtcInfo.time || ''}`.trim() : unavailableReading} />
      <DataRow label="Embedded Controller (EC)" value={unavailableReading} />
      <DataRow label="Fan telemetry & speed" value={fans.length ? fans.map(f => `${f.label || f.controller || f.name || 'Fan'}: ${f.rpm ?? f.speed ?? 'N/A'} RPM${f.pwmDutyPercent != null ? ` · ${f.pwmDutyPercent}% PWM` : ''}`).join(' · ') : unavailableReading} />
    </DataPanel>
  </div>;
}
