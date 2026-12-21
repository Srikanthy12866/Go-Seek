const fs = require('node:fs/promises');
const syncFs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const isWindows = process.platform === 'win32';
const isLinux = process.platform === 'linux';
const isMac = process.platform === 'darwin';

const logFile = path.join(__dirname, '..', 'electron-run.log');
/**
 * Appends a timestamped log line to `electron-run.log`, ignoring filesystem errors.
 * @param {string} msg - Message to record.
 */
function log(msg) {
  try {
    syncFs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
  } catch (_) {}
}

/**
 * Executes an async reader function and returns a fallback value if it throws.
 * @param {Function} reader - Async function to invoke.
 * @param {*} [fallback=null] - Value returned on error.
 * @returns {Promise<*>} Reader result or fallback.
 */
const readSafely = async (reader, fallback = null) => {
  try {
    return await reader();
  } catch (error) {
    return fallback;
  }
};

/**
 * Extracts a subset of keys from an object, defaulting missing or nullish values to `null`.
 * @param {object} source - Source object.
 * @param {string[]} keys - Property names to pick.
 * @returns {object} New object containing only the requested keys.
 */
const pick = (source, keys) => Object.fromEntries(
  keys.map((key) => [key, source?.[key] ?? null])
);

/**
 * Normalizes a PCI bus address into full `domain:bus:device.function` sysfs format.
 * @param {string} busAddress - Short (`bb:dd.f`) or full (`dddd:bb:dd.f`) PCI address.
 * @returns {string|null} Normalized sysfs PCI address, or `null` if invalid.
 */
function pciSysfsAddress(busAddress) {
  const address = String(busAddress || '').trim().toLowerCase();
  if (/^[\da-f]{4}:[\da-f]{2}:[\da-f]{2}\.[0-7]$/.test(address)) return address;
  if (/^[\da-f]{2}:[\da-f]{2}\.[0-7]$/.test(address)) return `0000:${address}`;
  return null;
}

/**
 * Decodes displayed x86 CPUID family and model values into extended family, extended model, and base model.
 * @param {string|number} family - Displayed CPU family.
 * @param {string|number} model - Displayed CPU model.
 * @returns {{ extendedFamily: number|null, extendedModel: number|null, baseModel: number|null }} Decoded CPUID fields.
 */
function decodeDisplayedCpuId(family, model) {
  const familyNumber = Number.parseInt(family, 10);
  const modelNumber = Number.parseInt(model, 10);
  if (!Number.isInteger(familyNumber) || familyNumber < 0 || !Number.isInteger(modelNumber) || modelNumber < 0) {
    return { extendedFamily: null, extendedModel: null, baseModel: null };
  }

  const usesExtendedModel = familyNumber === 6 || familyNumber >= 15;
  return {
    extendedFamily: familyNumber > 15 ? familyNumber - 15 : 0,
    extendedModel: usesExtendedModel ? modelNumber >> 4 : 0,
    baseModel: usesExtendedModel ? modelNumber & 0xF : modelNumber,
  };
}

/**
 * Parses a Linux kernel cache size string (e.g. `'32K'`, `'16M'`) into bytes.
 * @param {string} value - Raw cache size text.
 * @returns {number|null} Size in bytes, or `null` if unparseable.
 */
function parseKernelCacheSize(value) {
  const match = String(value || '').trim().match(/^(\d+(?:\.\d+)?)\s*([KMG])?B?$/i);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = (match[2] || '').toUpperCase();
  const multiplier = unit === 'G' ? 1024 ** 3 : unit === 'M' ? 1024 ** 2 : unit === 'K' ? 1024 : 1;
  return Number.isFinite(amount) ? Math.round(amount * multiplier) : null;
}

/**
 * Parses the active GPU clock frequency in MHz from a Linux AMD `pp_dpm_*` sysfs table.
 * @param {string} text - Contents of `pp_dpm_sclk` or `pp_dpm_mclk`.
 * @returns {number|null} Active clock in MHz, or `null` if not found.
 */
function parsePpDpmCurrentMhz(text) {
  const current = String(text || '').split('\n').find((line) => line.includes('*'));
  const mhz = Number(current?.match(/(\d+(?:\.\d+)?)\s*Mhz/i)?.[1]);
  return Number.isFinite(mhz) && mhz > 0 ? mhz : null;
}

module.exports = {
  isWindows,
  isLinux,
  isMac,
  log,
  readSafely,
  pick,
  execFileAsync,
  pciSysfsAddress,
  decodeDisplayedCpuId,
  parseKernelCacheSize,
  parsePpDpmCurrentMhz,
};
