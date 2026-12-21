/**
 * Formats a byte count into a human-readable string using binary (1024) units.
 * @param {number} value - Byte count.
 * @returns {string} Formatted size string or 'Not reported'.
 */
export const formatBytes = (value) => {
  if (!Number.isFinite(value) || value < 0) return 'Not reported';
  if (value === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitIndex = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** unitIndex).toFixed(unitIndex < 2 ? 0 : 1)} ${units[unitIndex]}`;
};

/**
 * Formats a memory byte count with two decimal places using binary (1024) units.
 * @param {number} value - Memory size in bytes.
 * @returns {string} Formatted memory string or 'Not reported'.
 */
export const formatMemoryBytes = (value) => {
  if (!Number.isFinite(value) || value < 0) return 'Not reported';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unitIndex = value === 0 ? 0 : Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** unitIndex).toFixed(2)} ${units[unitIndex]}`;
};

/**
 * Formats a bytes-per-second throughput value.
 * @param {number} value - Transfer rate in bytes per second.
 * @returns {string} Formatted rate string or 'Not reported'.
 */
export const formatRate = (value) => Number.isFinite(value) && value >= 0 ? `${formatBytes(value)}/s` : 'Not reported';

/**
 * Formats a clock frequency in gigahertz.
 * @param {number} value - Frequency in GHz.
 * @returns {string} Formatted frequency string or 'Not reported'.
 */
export const formatFrequency = (value) => Number.isFinite(value) && value > 0 ? `${value.toFixed(2)} GHz` : 'Not reported';

/**
 * Formats a numeric percentage rounded to the nearest integer.
 * @param {number} value - Percentage value.
 * @returns {string} Formatted percentage string or 'Not reported'.
 */
export const formatPercent = (value) => Number.isFinite(value) ? `${Math.round(value)}%` : 'Not reported';

/**
 * Formats a voltage reading in volts.
 * @param {number|string} value - Voltage value.
 * @returns {string} Formatted voltage string or 'Not reported'.
 */
export const formatVoltage = (value) => {
  const voltage = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(voltage) && voltage > 0 ? `${voltage.toFixed(2)} V` : 'Not reported';
};

/**
 * Formats a numeric byte capacity or returns a non-empty string capacity as-is.
 * @param {number|string} value - Capacity value.
 * @returns {string} Formatted capacity string or 'Not reported'.
 */
export const formatCapacity = (value) => Number.isFinite(value) ? formatBytes(value) : typeof value === 'string' && value.trim() ? value : 'Not reported';

export const unavailableReading = 'Not reported by OS hardware APIs';

/**
 * Formats an optional scalar or array value with a fallback string when empty.
 * @param {*} value - Value to format.
 * @param {string} [fallback=unavailableReading] - Fallback text when value is missing.
 * @returns {string} Formatted value or fallback.
 */
export const formatOptional = (value, fallback = unavailableReading) => {
  if (value == null || value === '') return fallback;
  if (Array.isArray(value)) return value.length ? value.join(' · ') : fallback;
  return String(value);
};

/**
 * Sums finite numeric rate values for a given property across an array of samples.
 * @param {Array<object>} samples - Array of sample objects.
 * @param {string} key - Property name to sum.
 * @returns {number|null} Total rate, or null if no finite values exist.
 */
export const sumRates = (samples, key) => {
  const rates = samples.map(sample => sample[key]).filter(Number.isFinite);
  return rates.length ? rates.reduce((total, rate) => total + rate, 0) : null;
};