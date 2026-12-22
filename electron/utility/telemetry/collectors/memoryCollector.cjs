const fs = require('node:fs/promises');
const os = require('node:os');
const { isLinux, readSafely } = require('../../../platform.cjs');

/**
 * Low-overhead memory collector.
 * On Linux reads `/proc/meminfo` directly (< 0.5ms, zero subprocesses);
 * falls back to `os.totalmem()`/`os.freemem()` or `systeminformation.mem()`.
 */
function parseLinuxMeminfo(text = '') {
  const readKb = (field) => {
    const match = text.match(new RegExp(`^${field}:\\s*(\\d+)\\s*kB$`, 'm'));
    return match ? Number(match[1]) * 1024 : null;
  };
  const totalBytes = readKb('MemTotal');
  const availableBytes = readKb('MemAvailable') ?? readKb('MemFree');
  const swapTotal = readKb('SwapTotal');
  const swapFree = readKb('SwapFree');
  const swapUsed = swapTotal != null && swapFree != null ? Math.max(0, swapTotal - swapFree) : null;
  const usedBytes = totalBytes != null && availableBytes != null ? Math.max(0, totalBytes - availableBytes) : null;
  return {
    totalBytes,
    availableBytes,
    usedBytes,
    usedPercent: totalBytes > 0 && usedBytes != null ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : null,
    swapTotalBytes: swapTotal,
    swapUsedBytes: swapUsed,
    swapPct: swapTotal > 0 && swapUsed != null ? Number(((swapUsed / swapTotal) * 100).toFixed(1)) : null,
  };
}

/**
 * Creates a memory usage collector backed by `/proc/meminfo` on Linux, `si.mem()`, or Node `os` fallbacks.
 * @param {{ si: object }} deps - Systeminformation module instance.
 * @returns {{ name: string, collect: Function }} Memory collector instance.
 */
function createMemoryCollector({ si }) {
  return {
    name: 'memory',
    async collect() {
      if (isLinux) {
        const text = await readSafely(() => fs.readFile('/proc/meminfo', 'utf8'), null);
        if (text) return parseLinuxMeminfo(text);
      }
      const mem = await readSafely(() => si.mem(), null);
      if (mem && Number.isFinite(mem.total)) {
        const availableBytes = Number.isFinite(mem.available) ? mem.available : mem.free;
        const usedBytes = Math.max(0, mem.total - availableBytes);
        return {
          totalBytes: mem.total,
          availableBytes,
          usedBytes,
          usedPercent: mem.total > 0 ? Number(((usedBytes / mem.total) * 100).toFixed(1)) : null,
          swapTotalBytes: mem.swaptotal ?? null,
          swapUsedBytes: mem.swapused ?? null,
          swapPct: mem.swaptotal > 0 ? Number(((mem.swapused / mem.swaptotal) * 100).toFixed(1)) : null,
        };
      }
      const totalBytes = os.totalmem();
      const availableBytes = os.freemem();
      const usedBytes = Math.max(0, totalBytes - availableBytes);
      return {
        totalBytes,
        availableBytes,
        usedBytes,
        usedPercent: totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : null,
        swapTotalBytes: null,
        swapUsedBytes: null,
        swapPct: null,
      };
    },
  };
}

module.exports = { createMemoryCollector, parseLinuxMeminfo };
