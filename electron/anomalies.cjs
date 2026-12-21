const { getMetricValue, METRIC_CATALOG } = require('./metrics.cjs');

const MONITORED_METRICS = [
  { metric: 'cpu.load', minStd: 6, zThreshold: 3.0, highOnly: true, minValue: 65, kind: 'spike' },
  { metric: 'cpu.temp', minStd: 3, zThreshold: 2.8, highOnly: true, minValue: 75, kind: 'thermal' },
  { metric: 'gpu.temp', minStd: 3, zThreshold: 2.8, highOnly: true, minValue: 75, kind: 'thermal' },
  { metric: 'memory.usedPct', minStd: 2, zThreshold: 3.0, highOnly: true, minValue: 80, kind: 'memory' },
  { metric: 'disk.readBps', minStd: 5 * 1024 * 1024, zThreshold: 3.5, highOnly: true, minValue: 50 * 1024 * 1024, kind: 'io' },
  { metric: 'disk.writeBps', minStd: 5 * 1024 * 1024, zThreshold: 3.5, highOnly: true, minValue: 50 * 1024 * 1024, kind: 'io' },
  { metric: 'net.rxBps', minStd: 2 * 1024 * 1024, zThreshold: 3.5, highOnly: true, minValue: 20 * 1024 * 1024, kind: 'network' },
  { metric: 'fans.minRpm', minStd: 150, zThreshold: 3.0, highOnly: false, minValue: null, kind: 'cooling' },
];

/**
 * Computes the arithmetic mean and population standard deviation of numeric values.
 * @param {number[]} values - Sample values.
 * @returns {{ mean: number, std: number }} Mean and standard deviation.
 */
function computeStats(values) {
  const n = values.length;
  if (n < 2) return { mean: values[0] ?? 0, std: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / n;
  return { mean, std: Math.sqrt(variance) };
}

/**
 * Computes linear regression slope (% per minute) to spot monotonic memory creep.
 */
function computeSlopePerMinute(samples, metric) {
  const pts = samples
    .map((s) => ({ t: s.t, v: getMetricValue(s, metric) }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v));
  if (pts.length < 15) return null;
  const t0 = pts[0].t;
  const xs = pts.map((p) => (p.t - t0) / 60000);
  const ys = pts.map((p) => p.v);
  const spanMin = xs[xs.length - 1] - xs[0];
  if (spanMin < 0.4) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const slope = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx;
  // R^2 to avoid noisy oscillation looking like a leak
  const ssTot = ys.reduce((a, y) => a + (y - my) ** 2, 0);
  const ssRes = ys.reduce((a, y, i) => a + (y - (my + slope * (xs[i] - mx))) ** 2, 0);
  const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
  return { slopePerMin: Number(slope.toFixed(2)), r2: Number(r2.toFixed(2)), spanMin: Number(spanMin.toFixed(1)) };
}

/**
 * Hardware anomaly detector.
 * Combines rolling z-score outlier detection, sustained memory-creep regression,
 * and thermal/clock throttling heuristics (high temp + depressed CPU clock).
 */
function createAnomalyDetector({
  baselineWindow = 30,
  cooldownMs = 120000,
  maxAnomalies = 100,
} = {}) {
  const anomalies = [];
  const lastFired = new Map();

  const canFire = (key, t) => !lastFired.has(key) || (t - lastFired.get(key) >= cooldownMs);
  const record = (item) => {
    lastFired.set(item.signature, item.t);
    anomalies.unshift(item);
    if (anomalies.length > maxAnomalies) anomalies.length = maxAnomalies;
    return item;
  };

  /**
   * Evaluates a telemetry sample against recent history for spikes, thermal throttling, and memory creep.
   * @param {object} sample - Current telemetry sample.
   * @param {Array<object>} [history=[]] - Prior telemetry samples.
   * @returns {Array<object>} Newly detected anomaly records.
   */
  function evaluate(sample, history = []) {
    if (!sample || !Number.isFinite(sample.t)) return [];
    const found = [];
    const t = sample.t;
    const recent = history.slice(-(baselineWindow + 1), -1);

    // 1. Z-score spike/drop detection against rolling baseline
    if (recent.length >= 10) {
      for (const spec of MONITORED_METRICS) {
        const current = getMetricValue(sample, spec.metric);
        if (current == null) continue;
        if (spec.minValue != null && current < spec.minValue) continue;
        const baselineValues = recent.map((s) => getMetricValue(s, spec.metric)).filter(Number.isFinite);
        if (baselineValues.length < 10) continue;
        const { mean, std } = computeStats(baselineValues);
        const denom = Math.max(std, spec.minStd);
        const z = (current - mean) / denom;
        const triggered = spec.highOnly ? z >= spec.zThreshold : Math.abs(z) >= spec.zThreshold;
        if (triggered && canFire(`z:${spec.metric}`, t)) {
          const meta = METRIC_CATALOG.find((m) => m.metric === spec.metric);
          const label = meta?.label || spec.metric;
          const unit = meta?.unit || '';
          const direction = z > 0 ? 'spike' : 'drop';
          found.push(record({
            id: `anom-${spec.metric}-${t}`,
            signature: `z:${spec.metric}`,
            t,
            kind: spec.kind,
            metric: spec.metric,
            label,
            severity: Math.abs(z) >= spec.zThreshold + 1.5 ? 'critical' : 'warning',
            value: current,
            baselineMean: Number(mean.toFixed(2)),
            zScore: Number(z.toFixed(2)),
            summary: `Unusual ${label.toLowerCase()} ${direction}: ${Number(current.toFixed(1))}${unit} vs baseline ${Number(mean.toFixed(1))}${unit} (${z > 0 ? '+' : ''}${z.toFixed(1)}σ)`,
            recommendation: spec.kind === 'thermal'
              ? 'Check airflow, fan curves, and heavy background processes.'
              : spec.kind === 'cooling'
                ? 'Inspect fan connector or dust buildup if RPM dropped unexpectedly.'
                : 'Inspect the Processes tab to identify the source of this spike.',
          }));
        }
      }
    }

    // 2. Thermal throttling signature: high CPU temp (>85°C) + high load (>60%) + depressed clock vs baseline
    if (recent.length >= 10 && Number.isFinite(sample.cpu?.temp) && sample.cpu.temp >= 85 && (sample.cpu?.load ?? 0) >= 60 && Number.isFinite(sample.cpu?.speedGhz)) {
      const clocks = recent.map((s) => s.cpu?.speedGhz).filter(Number.isFinite);
      if (clocks.length >= 10) {
        const peakClock = Math.max(...clocks);
        if (peakClock > 1 && sample.cpu.speedGhz < peakClock * 0.75 && canFire('throttle:cpu', t)) {
          found.push(record({
            id: `anom-throttle-${t}`,
            signature: 'throttle:cpu',
            t,
            kind: 'throttling',
            metric: 'cpu.speedGhz',
            label: 'CPU thermal throttling',
            severity: 'critical',
            value: sample.cpu.speedGhz,
            baselineMean: Number(peakClock.toFixed(2)),
            zScore: null,
            summary: `Possible CPU thermal throttling: clock dropped to ${sample.cpu.speedGhz} GHz (from ${peakClock.toFixed(2)} GHz) at ${sample.cpu.temp}°C under ${sample.cpu.load}% load.`,
            recommendation: 'Clean cooling vents, verify fan operation, or reduce sustained workload.',
          }));
        }
      }
    }

    // 3. Sustained memory creep detection
    if (history.length >= 20 && (sample.memory?.usedPct ?? 0) >= 75) {
      const trend = computeSlopePerMinute(history.slice(-60), 'memory.usedPct');
      if (trend && trend.slopePerMin >= 1.5 && trend.r2 >= 0.75 && canFire('creep:memory', t)) {
        found.push(record({
          id: `anom-memcreep-${t}`,
          signature: 'creep:memory',
          t,
          kind: 'memory-leak',
          metric: 'memory.usedPct',
          label: 'Sustained memory growth',
          severity: 'warning',
          value: sample.memory.usedPct,
          baselineMean: null,
          zScore: null,
          summary: `Memory usage climbed steadily at +${trend.slopePerMin}%/min over the last ${trend.spanMin} min (R²=${trend.r2}), now at ${sample.memory.usedPct}%.`,
          recommendation: 'Sort Processes by Memory to check for a leaking application.',
        }));
      }
    }

    return found;
  }

  return {
    evaluate,
    getAnomalies: () => anomalies.slice(),
    clear: () => {
      anomalies.length = 0;
      lastFired.clear();
    },
    getSummary(history = []) {
      const recent1h = anomalies.filter((a) => Date.now() - a.t <= 3600 * 1000);
      const critical = recent1h.filter((a) => a.severity === 'critical').length;
      const warnings = recent1h.filter((a) => a.severity === 'warning').length;
      const status = critical > 0 ? 'critical' : warnings > 0 ? 'attention' : history.length < 10 ? 'learning' : 'healthy';
      return {
        status,
        baselineSamples: history.length,
        baselineReady: history.length >= 10,
        recentCount: recent1h.length,
        criticalCount: critical,
        warningCount: warnings,
        anomalies: anomalies.slice(),
      };
    },
  };
}

module.exports = { createAnomalyDetector, computeStats, computeSlopePerMinute };
