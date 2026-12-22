import React from 'react';
import { DataPanel, DataRow } from '../HardwareUI';
import { formatFrequency, formatOptional, formatVoltage, unavailableReading } from '../../lib/formatters';

/**
 * Displays detailed SoC/CPU identification, topology, live clocks, kernel activity, mitigations, and PMU counters.
 * @param {{ hardware: Object }} props
 */
export default function SocIdentitySection({ hardware }) {
  const socLive = hardware.socLive || {};
  return (
    <DataPanel title="Processor & live clocks" icon="chip">
      <DataRow label="Processor name / specification" value={hardware.soc?.name} />
      {socLive.deviceTreeModel && <DataRow label="SoC device-tree model" value={socLive.deviceTreeModel} />}
      <DataRow label="Code name" value={formatOptional(hardware.soc?.codeName)} />
      <DataRow label="Vendor / package" value={`${hardware.soc?.manufacturer} · ${hardware.soc?.socket}`} />
      <DataRow label="Manufacturing process" value={formatOptional(hardware.soc?.processNode)} />
      <DataRow label="Max TDP" value={formatOptional(Number.isFinite(hardware.soc?.maxTdpWatts) ? `${hardware.soc?.maxTdpWatts} W` : hardware.soc?.maxTdpWatts)} />
      <DataRow label="Family / model / stepping" value={`${hardware.soc?.family} / ${hardware.soc?.model} / ${hardware.soc?.stepping}`} />
      <DataRow label="Extended family / extended model / model" value={hardware.soc?.extendedFamily == null ? unavailableReading : `${hardware.soc?.extendedFamily} / ${hardware.soc?.extendedModel} / ${(hardware.soc?.baseModel ?? 0).toString(16).toUpperCase()}`} />
      <DataRow label="Revision / voltage" value={`${hardware.soc?.revision || 'Not reported'} · ${formatVoltage(hardware.soc?.voltage)}`} />
      <DataRow label="Multiplier" value={formatOptional(Number.isFinite(hardware.soc?.multiplier) ? `× ${hardware.soc?.multiplier}` : hardware.soc?.multiplier)} />
      <DataRow label="Bus speed" value={formatOptional(Number.isFinite(hardware.soc?.busSpeedMhz) ? `${hardware.soc?.busSpeedMhz} MHz` : hardware.soc?.busSpeedMhz)} />
      <DataRow label="Platform link (FSB / QPI / UPI / DMI)" value={formatOptional(hardware.soc?.platformLink)} />
      <DataRow label="CPU architecture / operation modes" value={`${hardware.cpuInventory?.architecture || 'Not reported'} · ${hardware.cpuInventory?.operationModes || 'Not reported'}`} />
      <DataRow label="Vendor ID / byte order" value={`${hardware.cpuInventory?.vendorId || 'Not reported'} · ${hardware.cpuInventory?.byteOrder || 'Not reported'}`} />
      <DataRow label="Cores / threads" value={`${hardware.cpu?.physicalCores ?? 'N/A'} cores · ${hardware.cpu?.logicalCores} threads`} />
      <DataRow label="Socket topology" value={hardware.cpuInventory?.sockets != null ? `${hardware.cpuInventory.sockets} socket(s) · ${hardware.cpuInventory.coresPerSocket ?? 'N/A'} cores/socket · ${hardware.cpuInventory.threadsPerCore ?? 'N/A'} threads/core` : 'Not reported'} />
      <DataRow label="NUMA nodes / BogoMIPS" value={`${hardware.cpuInventory?.numaNodes ?? 'Not reported'} · ${hardware.cpuInventory?.bogoMips ?? 'Not reported'}`} />
      <DataRow label="Virtualization / hypervisor" value={`${hardware.cpuInventory?.virtualization || 'Not reported'} · ${hardware.cpuInventory?.hypervisorVendor || 'No hypervisor reported'}`} />
      <DataRow label="Min / current / max clock" value={`${formatFrequency(hardware.cpu?.minSpeedGhz)} · ${formatFrequency(hardware.cpu?.averageSpeedGhz)} · ${formatFrequency(hardware.cpu?.maxSpeedGhz)}`} />
      <DataRow label="Frequency governor" value={socLive.governor || hardware.cpu?.governor} />
      <DataRow label="Current per-core frequency" value={hardware.cpu?.current?.length ? hardware.cpu.current.map((speed, index) => `C${index} ${formatFrequency(speed)}`).join(' · ') : 'Per-core readings unavailable'} />
      <DataRow label="Live load averages (1m / 5m / 15m)" value={socLive.loadAverage1m != null ? `${socLive.loadAverage1m} · ${socLive.loadAverage5m} · ${socLive.loadAverage15m}` : unavailableReading} mono />
      <DataRow label="Live kernel activity (IRQs / ctx switches)" value={socLive.interruptsPerSec != null || socLive.contextSwitchesPerSec != null ? `${socLive.interruptsPerSec ?? 'N/A'} IRQ/s · ${socLive.contextSwitchesPerSec ?? 'N/A'} ctxt/s` : unavailableReading} mono />
      <DataRow label="Performance / efficiency cores" value={`${hardware.cpu?.performanceCores ?? 'N/A'} · ${hardware.cpu?.efficiencyCores ?? 'N/A'}`} />
      <DataRow label="Big.LITTLE / DynamIQ core clusters" value={hardware.cpuInventory?.smtSiblings?.length ? hardware.cpuInventory.smtSiblings.map(item => `${item.cpu}: cluster ${item.cluster ?? '0'}`).join(' · ') : `P-Cores: ${hardware.cpu?.performanceCores ?? 'N/A'} · E-Cores: ${hardware.cpu?.efficiencyCores ?? 'N/A'}`} />
      <DataRow label="Logical core / SMT topology" value={hardware.cpuInventory?.smtSiblings?.length ? hardware.cpuInventory.smtSiblings.map(item => `${item.cpu} [siblings ${item.siblings}]`).join(' · ') : `${hardware.cpu?.physicalCores ?? 'N/A'} physical · ${hardware.cpu?.logicalCores} logical`} />
      <DataRow label="CPU core online / offline state" value={`Online: ${hardware.cpuInventory?.onlineCpus || `0-${Math.max((hardware.cpu?.logicalCores || 1) - 1, 0)}`} · Offline: ${hardware.cpuInventory?.offlineCpus || 'None'}`} />
      <DataRow label="Base vs boost frequency" value={`${hardware.cpuInventory?.baseFrequencyMhz ? `${hardware.cpuInventory.baseFrequencyMhz} MHz` : formatFrequency(hardware.cpu?.minSpeedGhz)} · Boost ${hardware.cpuInventory?.boostFrequencyMhz ? `${hardware.cpuInventory.boostFrequencyMhz} MHz` : formatFrequency(hardware.cpu?.maxSpeedGhz)}${(socLive.boostEnabled ?? hardware.cpuInventory?.boostEnabled) != null ? ` (${(socLive.boostEnabled ?? hardware.cpuInventory?.boostEnabled) ? 'enabled' : 'disabled'})` : ''}`} />
      <DataRow label="Supported instructions" value={hardware.soc?.instructions?.join(', ') || 'Not reported'} />
      <DataRow label="Hardware vulnerability mitigations" value={hardware.cpuInventory?.vulnerabilities?.length ? hardware.cpuInventory.vulnerabilities.join(' · ') : unavailableReading} />
      <DataRow label="Branch prediction & mispredicts (PMU)" value={hardware.cpuInventory?.pmuEvents?.length ? `PMU events: ${hardware.cpuInventory.pmuEvents.filter(e => e.includes('branch')).join(', ') || 'available'}` : unavailableReading} />
      <DataRow label="Instructions per cycle (IPC) counters" value={hardware.cpuInventory?.pmuEvents?.length ? `PMU events: ${hardware.cpuInventory.pmuEvents.filter(e => e.includes('instructions') || e.includes('cycles')).join(', ') || 'available'}` : unavailableReading} />
    </DataPanel>
  );
}
