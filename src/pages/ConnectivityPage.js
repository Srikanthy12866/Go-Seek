import { useEffect, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import TelemetryChart from '../components/TelemetryChart';
import { useHardware } from '../context/HardwareContext';
import { formatRate, sumRates, unavailableReading } from '../lib/formatters';
import { fetchConnectivityData } from '../services/connectivityService';

/**
 * Connectivity page displaying live network throughput, adapter link states, PHY/offload/SR-IOV telemetry, or browser network info.
 */
export default function ConnectivityPage() {
  const { hardware, telemetryHistory } = useHardware();
  const [menuData, setMenuData] = useState(null);

  useEffect(() => {
    let mounted = true;
    fetchConnectivityData().then((data) => {
      if (mounted && data) setMenuData(data);
    });
    return () => { mounted = false; };
  }, []);

  const activeHardware = hardware
    ? {
        ...(menuData || {}),
        ...hardware,
        dynamicTelemetry: { ...(menuData?.dynamicTelemetry || {}), ...(hardware.dynamicTelemetry || {}) },
      }
    : menuData;
  if (!activeHardware) return null;

  if (activeHardware.runtime !== 'desktop') return <div className="panel-grid">
    <DataPanel title="Network connection" icon="wifi">
      <DataRow label="Connection" value={activeHardware.networkStatus} />
      <DataRow label="Effective type" value={activeHardware.networkType} />
      <DataRow label="Estimated downlink" value={activeHardware.downlink} />
      <DataRow label="Round-trip latency" value={activeHardware.latency} />
      <DataRow label="Data saver" value={activeHardware.dataSaver} />
    </DataPanel>
    <DataPanel title="Power & storage" icon="chip">
      <DataRow label="Battery" value={activeHardware.battery} />
      <DataRow label="Site storage" value={activeHardware.storage} />
      <DataRow label="Storage scope" value="This website only" />
    </DataPanel>
  </div>;

  const network = (activeHardware.network || []).filter(item => !item.internal && !item.virtual);
  const traffic = activeHardware.networkTraffic || [];
  const netExtended = activeHardware.dynamicTelemetry?.netExtended || [];
  const macAssignLabels = { 0: 'Permanent', 1: 'Random', 2: 'Stolen', 3: 'Set via userspace' };
  return <div className="phase-stack">
    <DataPanel title="Live network throughput" icon="wifi" className="full-width">
      <TelemetryChart
        title="External Interface RX / TX"
        subtitle="Live 1s network stream"
        samples={telemetryHistory.slice(-60)}
        formatValue={(v) => formatRate(v)}
        series={[
          { id: 'rx', label: 'Download', color: '#06b6d4', accessor: (s) => s.net?.rxBps },
          { id: 'tx', label: 'Upload', color: '#ec4899', accessor: (s) => s.net?.txBps },
        ]}
      />
    </DataPanel>
    <div className="panel-grid">
    <DataPanel title="Network links" icon="wifi">
      {network.length ? network.map((item, index) => <div key={`network-${index}`}>
        <DataRow label={`Adapter ${index + 1}`} value={`${item.type || 'Network'}${item.default ? ' · default route' : ''}`} />
        <DataRow label="Link state / speed" value={`${item.operstate || unavailableReading} · ${item.speed ? `${item.speed} Mbps` : unavailableReading}`} />
        <DataRow label="Duplex / MTU" value={`${item.duplex || unavailableReading} · ${item.mtu || unavailableReading}`} />
      </div>) : <DataRow label="Network links" value={unavailableReading} />}
      <DataRow label="Aggregate receive" value={formatRate(sumRates(traffic, 'rx_sec'))} />
      <DataRow label="Aggregate transmit" value={formatRate(sumRates(traffic, 'tx_sec'))} />
    </DataPanel>
    <DataPanel title="PHY telemetry, offload & SR-IOV" icon="wifi">
      <DataRow label="Auto-negotiation status" value={network.length ? network.map((item, idx) => `${item.iface || `Adapter ${idx + 1}`}: ${item.duplex ? `${item.duplex} duplex` : unavailableReading}`).join(' · ') : unavailableReading} />
      <DataRow label="Physical carrier detect & link flaps" value={netExtended.length ? netExtended.map(n => `${n.iface}: carrier ${n.carrier ?? 'N/A'} (${n.carrierChanges ?? 0} link flaps)`).join(' · ') : unavailableReading} />
      <DataRow label="Hardware RX/TX queue & ring buffer" value={netExtended.length ? netExtended.map(n => `${n.iface}: tx_queue_len ${n.txQueueLen ?? 'N/A'}`).join(' · ') : unavailableReading} />
      <DataRow label="Hardware offload features (TSO, GSO, LRO)" value={netExtended.some(n => n.offloadFeatures?.length) ? netExtended.filter(n => n.offloadFeatures?.length).map(n => `${n.iface}: ${n.offloadFeatures.join(', ')}`).join(' · ') : unavailableReading} />
      <DataRow label="SFP/QSFP transceiver optical power (DOM)" value={netExtended.some(n => n.sfpPresent) ? netExtended.filter(n => n.sfpPresent).map(n => `${n.iface}: SFP/module present`).join(' · ') : 'No optical SFP/QSFP module reported'} />
      <DataRow label="Hardware timestamping (IEEE 1588 PTP)" value={netExtended.some(n => n.ptpClocks?.length) ? netExtended.filter(n => n.ptpClocks?.length).map(n => `${n.iface}: ${n.ptpClocks.join(', ')}`).join(' · ') : unavailableReading} />
      <DataRow label="Hardware MAC assignment type" value={netExtended.some(n => n.addrAssignType != null) ? netExtended.map(n => `${n.iface}: ${macAssignLabels[n.addrAssignType] || n.addrAssignType}`).join(' · ') : unavailableReading} />
      <DataRow label="DMA buffer / driver FIFO drop counters" value={netExtended.length ? netExtended.map(n => `${n.iface}: RX FIFO ${n.rxFifoErrors ?? 0} · TX FIFO ${n.txFifoErrors ?? 0} · Drops ${n.rxDropped ?? 0}/${n.txDropped ?? 0}`).join(' · ') : unavailableReading} />
      <DataRow label="Single-Root I/O Virtualization (SR-IOV)" value={netExtended.some(n => n.sriovTotalVfs != null) ? netExtended.filter(n => n.sriovTotalVfs != null).map(n => `${n.iface}: ${n.sriovNumVfs ?? 0}/${n.sriovTotalVfs} VFs`).join(' · ') : unavailableReading} />
    </DataPanel>
    <DataPanel title="Link privacy" icon="lock">
      <div className="privacy-note"><span>IP and MAC addresses are excluded from this report.</span></div>
    </DataPanel>
    </div>
  </div>;
}
