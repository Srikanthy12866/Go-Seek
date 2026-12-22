import React from 'react';
import { DataPanel, DataRow } from '../HardwareUI';
import { formatBytes, unavailableReading } from '../../lib/formatters';

/**
 * Displays CPU L1/L2/L3 cache sizes, cache instance descriptors, NUMA CPU mapping, and temperature.
 * @param {{ hardware: Object }} props
 */
export default function CacheHierarchySection({ hardware }) {
  return (
    <DataPanel title="Cache hierarchy" icon="chip">
      <DataRow label="L1 data / instruction" value={`${formatBytes(hardware.cpu?.caches?.l1d)} / ${formatBytes(hardware.cpu?.caches?.l1i)}`} />
      <DataRow label="L2 cache" value={formatBytes(hardware.cpu?.caches?.l2)} />
      <DataRow label="L3 cache" value={formatBytes(hardware.cpu?.caches?.l3)} />
      <DataRow label="Cache topology summary" value={hardware.cpuInventory?.caches ? `L1d ${hardware.cpuInventory.caches.l1d || 'N/A'} · L1i ${hardware.cpuInventory.caches.l1i || 'N/A'} · L2 ${hardware.cpuInventory.caches.l2 || 'N/A'} · L3 ${hardware.cpuInventory.caches.l3 || 'N/A'}` : 'Not reported'} />
      <DataRow label="NUMA CPU map" value={hardware.cpuInventory?.numaCpuMap?.length ? hardware.cpuInventory.numaCpuMap.map(node => `Node ${node.node}: ${node.cpus}`).join(' · ') : 'Not reported'} />
      {(hardware.cpu?.cacheInstances || []).length ? hardware.cpu.cacheInstances.map((cache) => (
        <DataRow
          key={`${cache.level}-${cache.type}-${cache.sharedCpuList}`}
          label={`L${cache.level} ${cache.type} descriptor`}
          value={[formatBytes(cache.sizeBytes), cache.ways ? `${cache.ways}-way` : null, cache.lineSizeBytes ? `${cache.lineSizeBytes}-byte line` : null, cache.sharedCpuList ? `CPUs ${cache.sharedCpuList}` : null].filter(Boolean).join(' · ')}
        />
      )) : <DataRow label="Cache associativity / line size" value={unavailableReading} />}
      <DataRow label="CPU temperature" value={hardware.cpu?.temperatureC != null ? `${hardware.cpu.temperatureC} °C` : 'Sensor unavailable'} />
    </DataPanel>
  );
}
