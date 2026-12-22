const fs = require('node:fs/promises');
const path = require('node:path');
const { isLinux, readSafely } = require('../../../platform.cjs');
const { pickGpuFromGraphics } = require('../../../telemetrySampler.cjs');

/**
 * Reads GPU utilization, temperature, and VRAM usage percentage from Linux `/sys/class/drm` sysfs.
 * @returns {Promise<{ load: number|null, temp: number|null, memUsedPct: number|null }|null>} GPU metrics or `null`.
 */
async function readLinuxDrmGpu() {
  if (!isLinux) return null;
  const cards = (await readSafely(() => fs.readdir('/sys/class/drm'), [])).filter((name) => /^card\d+$/.test(name));
  for (const card of cards) {
    const deviceDir = path.join('/sys/class/drm', card, 'device');
    const [busy, hwmons, vramUsed, vramTotal] = await Promise.all([
      readSafely(() => fs.readFile(path.join(deviceDir, 'gpu_busy_percent'), 'utf8').then((v) => Number(v.trim())), null),
      readSafely(() => fs.readdir(path.join(deviceDir, 'hwmon')), []),
      readSafely(() => fs.readFile(path.join(deviceDir, 'mem_info_vram_used'), 'utf8').then((v) => Number(v.trim())), null),
      readSafely(() => fs.readFile(path.join(deviceDir, 'mem_info_vram_total'), 'utf8').then((v) => Number(v.trim())), null),
    ]);
    let temp = null;
    for (const hwmon of hwmons) {
      const milli = await readSafely(() => fs.readFile(path.join(deviceDir, 'hwmon', hwmon, 'temp1_input'), 'utf8').then((v) => Number(v.trim())), null);
      if (Number.isFinite(milli)) { temp = Number((milli / 1000).toFixed(1)); break; }
    }
    if (Number.isFinite(busy) || Number.isFinite(temp)) {
      return {
        load: Number.isFinite(busy) ? busy : null,
        temp,
        memUsedPct: Number.isFinite(vramUsed) && vramTotal > 0 ? Number(((vramUsed / vramTotal) * 100).toFixed(1)) : null,
      };
    }
  }
  return null;
}

/**
 * Creates a GPU telemetry collector that prefers cheap Linux DRM sysfs reads and rate-limits `si.graphics()`.
 * @param {{ si: object }} deps - Systeminformation module instance.
 * @returns {{ name: string, collect: Function }} GPU collector instance.
 */
function createGpuCollector({ si }) {
  let slowCounter = 0;
  let lastSlowGpu = null;

  return {
    name: 'gpu',
    async collect() {
      const drm = await readLinuxDrmGpu();
      if (drm) return drm;
      // Avoid calling expensive vendor tools (nvidia-smi) too often
      slowCounter += 1;
      if (slowCounter === 1 || slowCounter % 3 === 0) {
        const graphics = await readSafely(() => si.graphics(), null);
        lastSlowGpu = pickGpuFromGraphics(graphics);
      }
      return lastSlowGpu || { load: null, temp: null, memUsedPct: null };
    },
  };
}

module.exports = { createGpuCollector };
