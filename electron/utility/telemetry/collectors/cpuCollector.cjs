const os = require('node:os');

/**
 * Low-overhead CPU collector using `os.cpus()` tick counter deltas.
 * Runs in < 1ms with zero subprocess spawning. Requires at least two samples
 * to produce a usage percentage (maintains previous counters per core).
 */
function createCpuCollector() {
  let prevCores = null;

  /** Computes aggregate and per-core CPU utilization percentages and average clock speed from tick deltas. */
  function sampleCounters(cores = os.cpus()) {
    if (!Array.isArray(cores) || !cores.length) {
      return { utilizationPercent: null, perCoreUtilizationPercent: [], current: [], averageSpeedGhz: null };
    }

    const current = cores.map((c) => (Number.isFinite(c.speed) && c.speed > 0 ? Number((c.speed / 1000).toFixed(2)) : null));
    const validSpeeds = current.filter(Number.isFinite);
    const averageSpeedGhz = validSpeeds.length
      ? Number((validSpeeds.reduce((a, b) => a + b, 0) / validSpeeds.length).toFixed(2))
      : null;

    if (!prevCores || prevCores.length !== cores.length) {
      prevCores = cores.map((c) => ({ ...c.times }));
      return {
        utilizationPercent: null,
        perCoreUtilizationPercent: [],
        current,
        averageSpeedGhz,
      };
    }

    let totalIdleDelta = 0;
    let totalTickDelta = 0;
    const perCoreUtilizationPercent = cores.map((core, idx) => {
      const prev = prevCores[idx];
      const curr = core.times;
      const idleDelta = Math.max(0, curr.idle - prev.idle);
      const totalPrev = prev.user + prev.nice + prev.sys + prev.idle + prev.irq;
      const totalCurr = curr.user + curr.nice + curr.sys + curr.idle + curr.irq;
      const totalDelta = Math.max(0, totalCurr - totalPrev);

      totalIdleDelta += idleDelta;
      totalTickDelta += totalDelta;

      if (totalDelta === 0) return 0;
      return Number(Math.max(0, Math.min(100, ((totalDelta - idleDelta) / totalDelta) * 100)).toFixed(1));
    });

    prevCores = cores.map((c) => ({ ...c.times }));
    const utilizationPercent = totalTickDelta > 0
      ? Number(Math.max(0, Math.min(100, ((totalTickDelta - totalIdleDelta) / totalTickDelta) * 100)).toFixed(1))
      : 0;

    return {
      utilizationPercent,
      perCoreUtilizationPercent,
      current,
      averageSpeedGhz,
    };
  }

  // Prime counters immediately so the very first scheduled tick has a valid delta.
  sampleCounters();

  return {
    name: 'cpu',
    collect: async () => sampleCounters(),
    sampleCounters,
  };
}

module.exports = { createCpuCollector };
