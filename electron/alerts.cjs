const { getMetricValue, METRIC_CATALOG } = require('./metrics.cjs');

const DEFAULT_ALERT_CONFIG = {
  enabled: true,
  notifications: true,
  cooldownMinutes: 5,
  rules: [
    { id: 'cpu-load', metric: 'cpu.load', operator: '>', threshold: 90, durationSec: 30, severity: 'warning', enabled: true },
    { id: 'cpu-temp', metric: 'cpu.temp', operator: '>', threshold: 90, durationSec: 10, severity: 'critical', enabled: true },
    { id: 'gpu-temp', metric: 'gpu.temp', operator: '>', threshold: 85, durationSec: 10, severity: 'critical', enabled: true },
    { id: 'gpu-load', metric: 'gpu.load', operator: '>', threshold: 95, durationSec: 120, severity: 'info', enabled: false },
    { id: 'memory', metric: 'memory.usedPct', operator: '>', threshold: 92, durationSec: 30, severity: 'warning', enabled: true },
    { id: 'swap', metric: 'memory.swapPct', operator: '>', threshold: 80, durationSec: 60, severity: 'warning', enabled: false },
    { id: 'disk-space', metric: 'disk.maxUsedPct', operator: '>', threshold: 90, durationSec: 0, severity: 'warning', enabled: true },
    { id: 'battery-low', metric: 'battery.dischargingPercent', operator: '<', threshold: 15, durationSec: 0, severity: 'warning', enabled: true },
    { id: 'fan-stall', metric: 'fans.minRpm', operator: '<', threshold: 1, durationSec: 20, severity: 'warning', enabled: false },
  ],
};

const OPERATORS = {
  '>': (v, t) => v > t,
  '>=': (v, t) => v >= t,
  '<': (v, t) => v < t,
  '<=': (v, t) => v <= t,
};

/**
 * Resolves a human-readable display label for a telemetry metric or plugin sensor.
 * @param {string} metric - Metric identifier.
 * @param {Array<object>} [pluginSensors=[]] - Registered plugin sensor descriptors.
 * @returns {string} Display label or the raw metric id.
 */
function metricLabel(metric, pluginSensors = []) {
  const known = METRIC_CATALOG.find((m) => m.metric === metric);
  if (known) return known.label;
  const plugin = pluginSensors.find((s) => s.metric === metric);
  return plugin ? plugin.label : metric;
}

/**
 * Resolves the display unit string for a telemetry metric or plugin sensor.
 * @param {string} metric - Metric identifier.
 * @param {Array<object>} [pluginSensors=[]] - Registered plugin sensor descriptors.
 * @returns {string} Unit string (e.g. `'%'`, `'°C'`, `'B/s'`) or empty string.
 */
function metricUnit(metric, pluginSensors = []) {
  const known = METRIC_CATALOG.find((m) => m.metric === metric);
  if (known) return known.unit;
  const plugin = pluginSensors.find((s) => s.metric === metric);
  return plugin ? plugin.unit || '' : '';
}

/** Validates and normalizes a user-supplied alert configuration. */
function normalizeAlertConfig(input = {}) {
  const rules = Array.isArray(input.rules) ? input.rules : DEFAULT_ALERT_CONFIG.rules;
  return {
    enabled: input.enabled !== false,
    notifications: input.notifications !== false,
    cooldownMinutes: Math.min(Math.max(Number(input.cooldownMinutes) || 5, 0), 1440),
    rules: rules
      .filter((r) => r && typeof r.metric === 'string' && OPERATORS[r.operator] && Number.isFinite(Number(r.threshold)))
      .map((r, index) => ({
        id: String(r.id || `rule-${index}-${Date.now()}`).slice(0, 64),
        metric: r.metric.slice(0, 128),
        operator: r.operator,
        threshold: Number(r.threshold),
        durationSec: Math.min(Math.max(Number(r.durationSec) || 0, 0), 3600),
        severity: ['info', 'warning', 'critical'].includes(r.severity) ? r.severity : 'warning',
        enabled: r.enabled !== false,
      })),
  };
}

/**
 * Threshold alert engine. `evaluate(sample)` returns newly fired / resolved events.
 * A rule fires once the condition holds for `durationSec`, then stays active until
 * it recovers; it will not re-fire within the cooldown window.
 */
function createAlertEngine({ getConfig, getPluginSensors = () => [] }) {
  const state = new Map(); // ruleId -> { breachSince, active, lastFiredAt }

  /** Builds the combined list of user-configured and auto-generated plugin alert rules. */
  function rulesFor(config) {
    const pluginRules = [];
    getPluginSensors().forEach((sensor) => {
      if (Number.isFinite(sensor.critical)) pluginRules.push({ id: `${sensor.metric}#critical`, metric: sensor.metric, operator: sensor.direction === 'below' ? '<' : '>', threshold: sensor.critical, durationSec: 0, severity: 'critical', enabled: true, auto: true });
      else if (Number.isFinite(sensor.warn)) pluginRules.push({ id: `${sensor.metric}#warn`, metric: sensor.metric, operator: sensor.direction === 'below' ? '<' : '>', threshold: sensor.warn, durationSec: 0, severity: 'warning', enabled: true, auto: true });
    });
    return [...config.rules, ...pluginRules];
  }

  /** Evaluates all active alert rules against a telemetry sample and returns fired/resolved events. */
  function evaluate(sample) {
    const config = getConfig();
    if (!config.enabled || !sample) return [];
    const events = [];
    const t = sample.t;
    const pluginSensors = getPluginSensors();
    const activeIds = new Set();

    rulesFor(config).forEach((rule) => {
      activeIds.add(rule.id);
      const entry = state.get(rule.id) || { breachSince: null, active: false, lastFiredAt: null };
      if (!rule.enabled) { state.set(rule.id, { ...entry, breachSince: null, active: false }); return; }
      const value = getMetricValue(sample, rule.metric);
      if (value == null) { state.set(rule.id, { ...entry, breachSince: null }); return; }

      const breached = OPERATORS[rule.operator](value, rule.threshold);
      const label = metricLabel(rule.metric, pluginSensors);
      const unit = metricUnit(rule.metric, pluginSensors);

      if (breached) {
        const breachSince = entry.breachSince ?? t;
        const heldFor = (t - breachSince) / 1000;
        const cooledDown = entry.lastFiredAt == null || (t - entry.lastFiredAt >= config.cooldownMinutes * 60 * 1000);
        if (!entry.active && heldFor >= rule.durationSec && cooledDown) {
          events.push({
            id: `${rule.id}-${t}`,
            type: 'fired',
            ruleId: rule.id,
            metric: rule.metric,
            label,
            unit,
            value,
            operator: rule.operator,
            threshold: rule.threshold,
            severity: rule.severity,
            t,
            message: `${label} is ${formatValue(value, unit)} (${rule.operator} ${formatValue(rule.threshold, unit)}${rule.durationSec ? ` for ${rule.durationSec}s` : ''})`,
          });
          state.set(rule.id, { breachSince, active: true, lastFiredAt: t });
        } else {
          state.set(rule.id, { ...entry, breachSince });
        }
      } else {
        if (entry.active) {
          events.push({
            id: `${rule.id}-${t}-resolved`, type: 'resolved', ruleId: rule.id, metric: rule.metric, label, unit, value,
            operator: rule.operator, threshold: rule.threshold, severity: 'info', t,
            message: `${label} recovered to ${formatValue(value, unit)}`,
          });
        }
        state.set(rule.id, { ...entry, breachSince: null, active: false });
      }
    });

    [...state.keys()].forEach((id) => { if (!activeIds.has(id)) state.delete(id); });
    return events;
  }

  /** Returns currently active (breaching) alerts with their breach start timestamps. */
  function activeAlerts() {
    return [...state.entries()].filter(([, s]) => s.active).map(([ruleId, s]) => ({ ruleId, since: s.breachSince }));
  }

  return { evaluate, activeAlerts };
}

/**
 * Formats a numeric metric value with its unit for display in alert messages.
 * @param {number} value - Numeric metric value.
 * @param {string} unit - Unit string (e.g. `'B/s'`, `'%'`, `'°C'`).
 * @returns {string} Formatted value string.
 */
function formatValue(value, unit) {
  if (!Number.isFinite(value)) return String(value);
  if (unit === 'B/s') {
    const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
    let v = value;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
    return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
  }
  const rounded = Math.abs(value) >= 100 ? Math.round(value) : Number(value.toFixed(1));
  return unit ? `${rounded}${unit === '%' || unit === '°C' ? '' : ' '}${unit}` : String(rounded);
}

module.exports = { DEFAULT_ALERT_CONFIG, createAlertEngine, normalizeAlertConfig, formatValue };
