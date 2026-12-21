import { describe, expect, test } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { createStore } = require('../electron/store.cjs');
const { createAlertEngine, normalizeAlertConfig } = require('../electron/alerts.cjs');
const { parseSmartctlJson, assessSmart } = require('../electron/smart.cjs');
const { summarizeLatency, parsePingOutput } = require('../electron/networkTest.cjs');
const { mergeDisplayData, computeDesktopBounds } = require('../electron/monitors.cjs');
const { redactSnapshot } = require('../electron/privacy.cjs');
const { createReportScheduler } = require('../electron/scheduler.cjs');
const { createAnomalyDetector } = require('../electron/anomalies.cjs');
const { createPluginManager } = require('../electron/plugins.cjs');
const { buildBatteryReading, recordBatteryHealth, projectBatteryHealth } = require('../electron/batteryHealth.cjs');
const { summarizeProcesses } = require('../electron/processes.cjs');
const { classifyTemperature } = require('../electron/thermals.cjs');

describe('Electron Phase 1-4 backend modules', () => {
  test('Phase 1: battery health tracking & 80% projection', () => {
    const reading = buildBatteryReading({ hasBattery: true, percent: 80, designedCapacity: 50000, maxCapacity: 45000, cycleCount: 120 });
    expect(reading.healthPercent).toBe(90);
    expect(reading.wearPercent).toBe(10);
    expect(reading.condition).toBe('good');

    const day = 24 * 60 * 60 * 1000;
    const h1 = recordBatteryHealth([], { ...reading, healthPercent: 95, cycleCount: 100 }, 1000 * day);
    const h2 = recordBatteryHealth(h1, { ...reading, healthPercent: 90, cycleCount: 115 }, 1030 * day);
    expect(h2).toHaveLength(2);
    const proj = projectBatteryHealth(h2, 1030 * day);
    expect(proj.cyclesPerMonth).toBe(15);
    expect(proj.daysUntil80).toBe(60);
  });

  test('Phase 1: process summarization & thermal classification', () => {
    const summary = summarizeProcesses({
      all: 2,
      running: 1,
      sleeping: 1,
      list: [
        { pid: 10, parentPid: 1, name: 'worker', cpu: 24.5, mem: 3.1, memRss: 1024, state: 'running' },
        { pid: 11, parentPid: 10, name: 'child', cpu: 1.2, mem: 0.5, memRss: 512, state: 'sleeping' },
      ],
    }, 16 * 1024 ** 3);
    expect(summary.processes[0].name).toBe('worker');
    expect(summary.processes[0].childCount).toBe(1);
    expect(classifyTemperature(96, { highC: 85, critC: 100 })).toBe('critical');
    expect(classifyTemperature(50)).toBe('normal');
  });

  test('Phase 2: alert engine fires after duration and resolves on recovery', () => {
    const cfg = normalizeAlertConfig({
      enabled: true,
      cooldownMinutes: 5,
      rules: [{ id: 'cpu', metric: 'cpu.load', operator: '>', threshold: 80, durationSec: 10, severity: 'warning', enabled: true }],
    });
    const engine = createAlertEngine({ getConfig: () => cfg });
    expect(engine.evaluate({ t: 0, cpu: { load: 90 } })).toEqual([]);
    const fired = engine.evaluate({ t: 11000, cpu: { load: 92 } });
    expect(fired).toHaveLength(1);
    expect(fired[0].type).toBe('fired');
    const resolved = engine.evaluate({ t: 15000, cpu: { load: 40 } });
    expect(resolved).toHaveLength(1);
    expect(resolved[0].type).toBe('resolved');
  });

  test('Phase 2: SMART parser/assessment, network latency stats, multi-monitor layout', () => {
    const parsed = parseSmartctlJson({
      model_name: 'NVMe SSD',
      smart_status: { passed: true },
      nvme_smart_health_information_log: { temperature: 42, percentage_used: 85, available_spare: 100, available_spare_threshold: 10, power_on_hours: 500 },
    });
    const assessment = assessSmart(parsed);
    expect(assessment.assessment).toBe('warning');
    expect(assessment.reasons[0]).toMatch(/85%/);

    const pingSamples = parsePingOutput('64 bytes from 1.1.1.1: time=10.5 ms\n64 bytes from 1.1.1.1: time=12.5 ms', 4);
    const stats = summarizeLatency(pingSamples);
    expect(stats.sent).toBe(4);
    expect(stats.received).toBe(2);
    expect(stats.lossPercent).toBe(50);
    expect(stats.avgMs).toBe(11.5);

    const monitors = mergeDisplayData([
      { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, displayFrequency: 60 },
      { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, scaleFactor: 1.5, displayFrequency: 144 },
    ], []);
    const bounds = computeDesktopBounds(monitors);
    expect(bounds.totalWidth).toBe(4480);
    expect(bounds.totalHeight).toBe(1440);
  });

  test('Phase 3: scheduled reports & privacy redaction', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'goseek-sched-'));
    try {
      const store = createStore(path.join(tmpDir, 'state.json'), { debounceMs: 5 });
      const scheduler = createReportScheduler({
        reportsDir: path.join(tmpDir, 'reports'),
        store,
        getSnapshot: async () => ({
          capturedAt: Date.now(),
          operatingSystem: 'Linux',
          system: { serial: 'SECRET-123' },
          network: [{ ip4: '192.168.1.5' }],
        }),
      });
      const meta = await scheduler.runNow({ format: 'json', privacyPreset: 'standard' });
      expect(meta.filename).toMatch(/^goseek-report-.*\.json$/);
      const saved = scheduler.readReport(meta.filename);
      const parsed = JSON.parse(saved.content);
      expect(parsed.system.serial).toBe('[REDACTED]');
      expect(parsed.network[0].ip4).toBe('[REDACTED]');
      expect(redactSnapshot({ system: { serial: 'ABC' } }, 'standard').system.serial).toBe('[REDACTED]');
      expect(scheduler.deleteReport(meta.filename)).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('Phase 4: anomaly detector spots statistical CPU spikes & sensor plugins load/evaluate', async () => {
    const detector = createAnomalyDetector({ baselineWindow: 15, cooldownMs: 1000 });
    const history = [];
    for (let i = 0; i < 15; i += 1) {
      const s = { t: i * 2000, cpu: { load: 20 + (i % 3), temp: 50, speedGhz: 3.5 }, memory: { usedPct: 40 } };
      history.push(s);
      detector.evaluate(s, history);
    }
    const spike = { t: 40000, cpu: { load: 98, temp: 55, speedGhz: 3.5 }, memory: { usedPct: 40 } };
    history.push(spike);
    const detected = detector.evaluate(spike, history);
    expect(detected.some((a) => a.metric === 'cpu.load')).toBe(true);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'goseek-plug-'));
    try {
      const store = createStore(path.join(tmpDir, 'state.json'), { debounceMs: 5 });
      const sensorFile = path.join(tmpDir, 'temp_input');
      fs.writeFileSync(sensorFile, '47500\n', 'utf8');
      const pm = createPluginManager({ pluginsDir: path.join(tmpDir, 'plugins'), store });
      pm.installPlugin({
        id: 'test-hwmon',
        name: 'Test Hwmon',
        sensors: [{ id: 't1', label: 'Board Temp', unit: '°C', kind: 'file', path: sensorFile, scale: 0.001 }],
      });
      const readings = await pm.readAllSensors();
      expect(readings['test-hwmon/t1']).toBe(47.5);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
