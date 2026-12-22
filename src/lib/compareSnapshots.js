import { formatBytes, formatFrequency, formatPercent } from './formatters';

/**
 * Sums the total physical disk capacity in bytes for a snapshot.
 * @param {object} snapshot - Hardware snapshot.
 * @returns {number|null} Total bytes across all disks, or null if none reported.
 */
function getDiskTotalBytes(snapshot) {
  const disks = snapshot?.storage?.disks || [];
  const total = disks.reduce((sum, d) => sum + (Number.isFinite(d.size) ? d.size : 0), 0);
  return total > 0 ? total : null;
}

/**
 * Formats a comma-separated summary of GPU models from a snapshot.
 * @param {object} snapshot - Hardware snapshot.
 * @returns {string} GPU summary string or 'Not reported'.
 */
function summarizeGpu(snapshot) {
  const gpus = snapshot?.graphics;
  if (Array.isArray(gpus) && gpus.length) {
    return gpus.map((g) => g.model || g.name || g.vendor).filter(Boolean).join(', ');
  }
  if (typeof gpus === 'string') return gpus;
  return 'Not reported';
}

/**
 * Formats a summary of connected displays with resolution and refresh rate.
 * @param {object} snapshot - Hardware snapshot.
 * @returns {string} Display summary string or 'Not reported'.
 */
function summarizeDisplays(snapshot) {
  const displays = snapshot?.display;
  if (Array.isArray(displays) && displays.length) {
    return displays
      .map((d) => {
        const res = d.resolutionX && d.resolutionY ? `${d.resolutionX}×${d.resolutionY}` : d.model || 'Display';
        return d.currentRefreshRate ? `${res} @ ${d.currentRefreshRate}Hz` : res;
      })
      .join(' · ');
  }
  return snapshot?.screen || 'Not reported';
}

/**
 * Formats the signed numeric difference between two values with an optional unit.
 * @param {number} a - Baseline value.
 * @param {number} b - Comparison value.
 * @param {string} [unit=''] - Suffix unit string.
 * @param {number} [digits=1] - Decimal precision.
 * @returns {string|null} Formatted delta string, 'Same', or null if inputs are non-finite.
 */
function numericDelta(a, b, unit = '', digits = 1) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const diff = b - a;
  if (Math.abs(diff) < 1e-6) return 'Same';
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff.toFixed(digits)}${unit}`;
}

/**
 * Compares two Go Seek hardware snapshots and returns categorized comparison rows.
 */
export function compareSnapshots(snapshotA, snapshotB) {
  if (!snapshotA || !snapshotB) return { rows: [], changedCount: 0, totalCount: 0 };

  const specs = [
    { category: 'System', label: 'Operating System', a: snapshotA.operatingSystem, b: snapshotB.operatingSystem },
    { category: 'System', label: 'Architecture', a: snapshotA.architecture || snapshotA.cpuInventory?.architecture, b: snapshotB.architecture || snapshotB.cpuInventory?.architecture },
    { category: 'System', label: 'Runtime Source', a: snapshotA.runtime || 'browser', b: snapshotB.runtime || 'browser' },
    { category: 'CPU', label: 'Processor', a: snapshotA.soc?.name, b: snapshotB.soc?.name },
    { category: 'CPU', label: 'Physical Cores', a: snapshotA.cpu?.physicalCores, b: snapshotB.cpu?.physicalCores, delta: numericDelta(snapshotA.cpu?.physicalCores, snapshotB.cpu?.physicalCores, ' cores', 0) },
    { category: 'CPU', label: 'Logical Threads', a: snapshotA.cpu?.logicalCores ?? snapshotA.cpuThreads, b: snapshotB.cpu?.logicalCores ?? snapshotB.cpuThreads, delta: numericDelta(snapshotA.cpu?.logicalCores, snapshotB.cpu?.logicalCores, ' threads', 0) },
    { category: 'CPU', label: 'Max Rated Clock', a: snapshotA.cpu?.maxSpeedGhz != null ? formatFrequency(snapshotA.cpu.maxSpeedGhz) : null, b: snapshotB.cpu?.maxSpeedGhz != null ? formatFrequency(snapshotB.cpu.maxSpeedGhz) : null, delta: numericDelta(snapshotA.cpu?.maxSpeedGhz, snapshotB.cpu?.maxSpeedGhz, ' GHz', 2) },
    { category: 'CPU', label: 'Average Clock', a: snapshotA.cpu?.averageSpeedGhz != null ? formatFrequency(snapshotA.cpu.averageSpeedGhz) : null, b: snapshotB.cpu?.averageSpeedGhz != null ? formatFrequency(snapshotB.cpu.averageSpeedGhz) : null, delta: numericDelta(snapshotA.cpu?.averageSpeedGhz, snapshotB.cpu?.averageSpeedGhz, ' GHz', 2) },
    { category: 'CPU', label: 'CPU Utilization', a: snapshotA.cpu?.utilizationPercent != null ? formatPercent(snapshotA.cpu.utilizationPercent) : null, b: snapshotB.cpu?.utilizationPercent != null ? formatPercent(snapshotB.cpu.utilizationPercent) : null, delta: numericDelta(snapshotA.cpu?.utilizationPercent, snapshotB.cpu?.utilizationPercent, '%', 1) },
    { category: 'CPU', label: 'CPU Temperature', a: snapshotA.cpu?.temperatureC != null ? `${snapshotA.cpu.temperatureC} °C` : null, b: snapshotB.cpu?.temperatureC != null ? `${snapshotB.cpu.temperatureC} °C` : null, delta: numericDelta(snapshotA.cpu?.temperatureC, snapshotB.cpu?.temperatureC, ' °C', 1) },
    { category: 'Graphics', label: 'GPU(s)', a: summarizeGpu(snapshotA), b: summarizeGpu(snapshotB) },
    { category: 'Display', label: 'Monitors', a: summarizeDisplays(snapshotA), b: summarizeDisplays(snapshotB) },
    { category: 'Memory', label: 'Total RAM', a: snapshotA.memory?.totalBytes ? formatBytes(snapshotA.memory.totalBytes) : (typeof snapshotA.memory === 'string' ? snapshotA.memory : null), b: snapshotB.memory?.totalBytes ? formatBytes(snapshotB.memory.totalBytes) : (typeof snapshotB.memory === 'string' ? snapshotB.memory : null), delta: numericDelta(snapshotA.memory?.totalBytes ? snapshotA.memory.totalBytes / 1024 ** 3 : null, snapshotB.memory?.totalBytes ? snapshotB.memory.totalBytes / 1024 ** 3 : null, ' GB', 1) },
    { category: 'Memory', label: 'DIMM Modules', a: snapshotA.memory?.modules?.length ?? null, b: snapshotB.memory?.modules?.length ?? null },
    { category: 'Board', label: 'Mainboard', a: [snapshotA.mainboard?.manufacturer, snapshotA.mainboard?.model].filter(Boolean).join(' ') || null, b: [snapshotB.mainboard?.manufacturer, snapshotB.mainboard?.model].filter(Boolean).join(' ') || null },
    { category: 'Board', label: 'BIOS / Boot Mode', a: snapshotA.bios?.bootMode || snapshotA.bios?.version, b: snapshotB.bios?.bootMode || snapshotB.bios?.version },
    { category: 'Storage', label: 'Physical Disks', a: snapshotA.storage?.disks?.length ?? null, b: snapshotB.storage?.disks?.length ?? null },
    { category: 'Storage', label: 'Total Disk Capacity', a: getDiskTotalBytes(snapshotA) ? formatBytes(getDiskTotalBytes(snapshotA)) : null, b: getDiskTotalBytes(snapshotB) ? formatBytes(getDiskTotalBytes(snapshotB)) : null, delta: numericDelta(getDiskTotalBytes(snapshotA) ? getDiskTotalBytes(snapshotA) / 1024 ** 3 : null, getDiskTotalBytes(snapshotB) ? getDiskTotalBytes(snapshotB) / 1024 ** 3 : null, ' GB', 0) },
    { category: 'Power', label: 'Battery', a: snapshotA.battery?.hasBattery ? `${snapshotA.battery.percent ?? 'N/A'}%` : (typeof snapshotA.battery === 'string' ? snapshotA.battery : 'No battery'), b: snapshotB.battery?.hasBattery ? `${snapshotB.battery.percent ?? 'N/A'}%` : (typeof snapshotB.battery === 'string' ? snapshotB.battery : 'No battery') },
  ];

  const rows = specs.map((spec) => {
    const valA = spec.a == null || spec.a === '' ? 'Not reported' : String(spec.a);
    const valB = spec.b == null || spec.b === '' ? 'Not reported' : String(spec.b);
    return {
      ...spec,
      valueA: valA,
      valueB: valB,
      changed: valA !== valB,
    };
  });

  return {
    rows,
    changedCount: rows.filter((r) => r.changed).length,
    totalCount: rows.length,
  };
}
