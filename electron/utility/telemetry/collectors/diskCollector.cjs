const fs = require('node:fs/promises');
const { isLinux, readSafely } = require('../../../platform.cjs');

/**
 * Low-overhead disk throughput collector.
 * On Linux calculates sector deltas from `/proc/diskstats` (< 1ms, zero subprocesses);
 * falls back to `systeminformation.fsStats()` on Windows/macOS.
 */
function parseLinuxDiskstats(text = '') {
  let sectorsRead = 0;
  let sectorsWritten = 0;
  for (const line of String(text).split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 14) continue;
    const name = parts[2];
    // Include whole physical disks (sdX, nvmeXnY, vdX, mmcblkX) and skip partitions/loop/ram
    if (!/^(?:sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+)$/.test(name)) continue;
    const r = Number(parts[5]);
    const w = Number(parts[9]);
    if (Number.isFinite(r)) sectorsRead += r;
    if (Number.isFinite(w)) sectorsWritten += w;
  }
  return { sectorsRead, sectorsWritten };
}

/**
 * Creates a disk I/O throughput collector backed by `/proc/diskstats` on Linux or `si.fsStats()`.
 * @param {{ si: object }} deps - Systeminformation module instance.
 * @returns {{ name: string, collect: Function }} Disk collector instance.
 */
function createDiskCollector({ si }) {
  let prev = null;
  let prevTime = 0;

  return {
    name: 'disk',
    async collect() {
      if (isLinux) {
        const text = await readSafely(() => fs.readFile('/proc/diskstats', 'utf8'), null);
        if (text) {
          const now = Date.now();
          const cur = parseLinuxDiskstats(text);
          if (!prev || now <= prevTime) {
            prev = cur;
            prevTime = now;
            return { readBytesPerSecond: 0, writeBytesPerSecond: 0 };
          }
          const dtSec = (now - prevTime) / 1000;
          const readBytesPerSecond = Math.max(0, Math.round(((cur.sectorsRead - prev.sectorsRead) * 512) / dtSec));
          const writeBytesPerSecond = Math.max(0, Math.round(((cur.sectorsWritten - prev.sectorsWritten) * 512) / dtSec));
          prev = cur;
          prevTime = now;
          return { readBytesPerSecond, writeBytesPerSecond };
        }
      }
      const io = await readSafely(() => si.fsStats(), {});
      return {
        readBytesPerSecond: Number.isFinite(io?.rx_sec) && io.rx_sec >= 0 ? Math.round(io.rx_sec) : null,
        writeBytesPerSecond: Number.isFinite(io?.wx_sec) && io.wx_sec >= 0 ? Math.round(io.wx_sec) : null,
      };
    },
  };
}

module.exports = { createDiskCollector, parseLinuxDiskstats };
