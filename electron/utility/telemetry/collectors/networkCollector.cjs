const fs = require('node:fs/promises');
const { isLinux, readSafely } = require('../../../platform.cjs');

/**
 * Low-overhead network throughput collector.
 * On Linux calculates byte deltas from `/proc/net/dev` (< 0.5ms, zero subprocesses);
 * falls back to `systeminformation.networkStats()` on Windows/macOS.
 */
function parseLinuxNetDev(text = '') {
  let rxBytes = 0;
  let txBytes = 0;
  for (const line of String(text).split('\n').slice(2)) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const iface = line.slice(0, colon).trim();
    if (!iface || iface === 'lo' || /^lo\d*$/.test(iface)) continue;
    const cols = line.slice(colon + 1).trim().split(/\s+/);
    const rx = Number(cols[0]);
    const tx = Number(cols[8]);
    if (Number.isFinite(rx)) rxBytes += rx;
    if (Number.isFinite(tx)) txBytes += tx;
  }
  return { rxBytes, txBytes };
}

/**
 * Creates a network throughput collector backed by `/proc/net/dev` deltas on Linux or `si.networkStats()`.
 * @param {{ si: object }} deps - Systeminformation module instance.
 * @returns {{ name: string, collect: Function }} Network collector instance.
 */
function createNetworkCollector({ si }) {
  let prev = null;
  let prevTime = 0;

  return {
    name: 'network',
    async collect() {
      if (isLinux) {
        const text = await readSafely(() => fs.readFile('/proc/net/dev', 'utf8'), null);
        if (text) {
          const now = Date.now();
          const cur = parseLinuxNetDev(text);
          if (!prev || now <= prevTime) {
            prev = cur;
            prevTime = now;
            return { rxBps: 0, txBps: 0 };
          }
          const dtSec = (now - prevTime) / 1000;
          const rxBps = Math.max(0, Math.round((cur.rxBytes - prev.rxBytes) / dtSec));
          const txBps = Math.max(0, Math.round((cur.txBytes - prev.txBytes) / dtSec));
          prev = cur;
          prevTime = now;
          return { rxBps, txBps };
        }
      }
      const stats = await readSafely(() => si.networkStats('*'), []);
      const list = (Array.isArray(stats) ? stats : [stats]).filter((n) => n && n.iface !== 'lo');
      const sum = (key) => {
        const vals = list.map((n) => n[key]).filter((v) => Number.isFinite(v) && v >= 0);
        return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0)) : null;
      };
      return { rxBps: sum('rx_sec'), txBps: sum('tx_sec') };
    },
  };
}

module.exports = { createNetworkCollector, parseLinuxNetDev };
