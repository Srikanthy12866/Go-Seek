const { readSafely } = require('./platform.cjs');

/**
 * Process-level resource monitor. Command lines and executable paths are
 * intentionally omitted so the data can be shown and shared without leaking arguments.
 */
function summarizeProcesses(snapshot = {}, totalMemBytes = null) {
  const list = (snapshot.list || []).filter((p) => p && Number.isFinite(p.pid));
  const processes = list.map((p) => ({
    pid: p.pid,
    parentPid: Number.isFinite(p.parentPid) ? p.parentPid : null,
    name: p.name || `pid ${p.pid}`,
    user: p.user || null,
    cpuPercent: Number.isFinite(p.cpu) ? Number(p.cpu.toFixed(1)) : 0,
    memoryPercent: Number.isFinite(p.mem) ? Number(p.mem.toFixed(1)) : 0,
    residentBytes: Number.isFinite(p.memRss) ? p.memRss * 1024 : null,
    virtualBytes: Number.isFinite(p.memVsz) ? p.memVsz * 1024 : null,
    state: p.state || null,
    started: p.started || null,
    priority: Number.isFinite(p.priority) ? p.priority : null,
    nice: Number.isFinite(p.nice) ? p.nice : null,
  }));

  const childCounts = new Map();
  processes.forEach((p) => {
    if (p.parentPid != null) childCounts.set(p.parentPid, (childCounts.get(p.parentPid) || 0) + 1);
  });
  processes.forEach((p) => { p.childCount = childCounts.get(p.pid) || 0; });

  const residentTotal = processes.reduce((sum, p) => sum + (p.residentBytes || 0), 0);
  return {
    capturedAt: Date.now(),
    totals: {
      all: Number.isFinite(snapshot.all) ? snapshot.all : processes.length,
      running: Number.isFinite(snapshot.running) ? snapshot.running : processes.filter((p) => p.state === 'running').length,
      blocked: Number.isFinite(snapshot.blocked) ? snapshot.blocked : 0,
      sleeping: Number.isFinite(snapshot.sleeping) ? snapshot.sleeping : processes.filter((p) => p.state === 'sleeping').length,
      cpuPercent: Number(processes.reduce((sum, p) => sum + p.cpuPercent, 0).toFixed(1)),
      residentBytes: residentTotal,
      totalMemoryBytes: totalMemBytes,
    },
    processes: processes.sort((a, b) => b.cpuPercent - a.cpuPercent || (b.residentBytes || 0) - (a.residentBytes || 0)),
  };
}

/**
 * Fetches current OS process and memory metrics via `systeminformation` and returns a summarized snapshot.
 * @param {object} si - Systeminformation module instance.
 * @returns {Promise<object>} Summarized process totals and sorted process list.
 */
async function getProcessData(si) {
  const [snapshot, mem] = await Promise.all([
    readSafely(() => si.processes(), { list: [] }),
    readSafely(() => si.mem(), {}),
  ]);
  return summarizeProcesses(snapshot, Number.isFinite(mem.total) ? mem.total : null);
}

module.exports = { getProcessData, summarizeProcesses };
