const path = require('node:path');
const systemInformation = require('systeminformation');
const { createStore } = require('../../../store.cjs');
const { METRIC_CATALOG } = require('../../../metrics.cjs');
const { DEFAULT_ALERT_CONFIG, createAlertEngine, normalizeAlertConfig } = require('../../../alerts.cjs');
const { createAnomalyDetector } = require('../../../anomalies.cjs');
const { createPluginManager } = require('../../../plugins.cjs');
const { maxFilesystemUse } = require('../../../telemetrySampler.cjs');
const { createSnapshotStore } = require('./store/snapshotStore.cjs');
const { createCpuCollector } = require('./collectors/cpuCollector.cjs');
const { createMemoryCollector } = require('./collectors/memoryCollector.cjs');
const { createDiskCollector } = require('./collectors/diskCollector.cjs');
const { createNetworkCollector } = require('./collectors/networkCollector.cjs');
const { createGpuCollector } = require('./collectors/gpuCollector.cjs');
const { createTemperatureCollector } = require('./collectors/temperatureCollector.cjs');
const { createSocCollector } = require('./collectors/socCollector.cjs');
const { collectFullInventory, refreshTargetedSection } = require('./inventory/hardwareInventory.cjs');
const { createHardwareEvents } = require('./events/hardwareEvents.cjs');

/**
 * Single-flight adaptive scheduler with timeout guard.
 * Schedules the next execution AFTER the current one finishes so slow hardware
 * commands can never overlap or pile up.
 */
function createAdaptiveLoop({ name, intervalMs, timeoutMs = 8000, run, onTiming }) {
  let stopped = false;
  let running = false;
  let timer = null;

  /** Runs one guarded iteration with timeout tracking and schedules the next tick on completion. */
  async function execute() {
    if (stopped || running) return;
    running = true;
    const start = process.hrtime.bigint();
    let timeoutHandle = null;
    try {
      const result = await Promise.race([
        Promise.resolve().then(run),
        new Promise((_, reject) => {
          timeoutHandle = setTimeout(() => reject(new Error(`${name} collector timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
      ]);
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      onTiming(name, ms, null);
      return result;
    } catch (error) {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      onTiming(name, ms, error);
      return null;
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      running = false;
      if (!stopped) {
        timer = setTimeout(execute, intervalMs);
        if (typeof timer.unref === 'function') timer.unref();
      }
    }
  }

  return {
    start(initialDelayMs = 0) {
      if (stopped) return;
      timer = setTimeout(execute, initialDelayMs);
      if (typeof timer.unref === 'function') timer.unref();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * Core telemetry worker runtime (exported so it can be unit-tested directly
 * without spawning an Electron UtilityProcess).
 */
function createTelemetryWorkerRuntime({ userDataDir, postMessage }) {
  const appStore = createStore(path.join(userDataDir, 'go-seek-state.json'));
  const snapshotStore = createSnapshotStore({ runtime: 'desktop' });
  const pluginManager = createPluginManager({
    pluginsDir: path.join(userDataDir, 'plugins'),
    store: appStore,
  });
  pluginManager.loadAll();

  const getAlertConfig = () => normalizeAlertConfig(appStore.get('alertConfig', DEFAULT_ALERT_CONFIG));
  const alertEngine = createAlertEngine({
    getConfig: getAlertConfig,
    getPluginSensors: () => pluginManager.getSensorCatalog(),
  });
  const anomalyDetector = createAnomalyDetector();

  const cpuCollector = createCpuCollector();
  const memoryCollector = createMemoryCollector({ si: systemInformation });
  const diskCollector = createDiskCollector({ si: systemInformation });
  const networkCollector = createNetworkCollector({ si: systemInformation });
  const gpuCollector = createGpuCollector({ si: systemInformation });
  const tempCollector = createTemperatureCollector({ si: systemInformation });
  const socCollector = createSocCollector();

  const history = [];
  const HISTORY_CAPACITY = 1800;

  // Latest lightweight metrics for ring-buffer sampling & alert/anomaly evaluation
  const live = {
    cpu: { load: null, temp: null, maxCoreTemp: null, speedGhz: null },
    gpu: { load: null, temp: null, memUsedPct: null },
    memory: { usedPct: null, usedBytes: null, totalBytes: null, swapPct: null },
    disk: { readBps: null, writeBps: null, maxUsedPct: null },
    net: { rxBps: null, txBps: null },
    battery: null,
    fans: { list: [], minRpm: null, maxRpm: null },
    plugins: {},
  };

  let inventoryReady = false;
  let inventoryPromise = null;

  /** Applies a partial snapshot patch and posts a `telemetry:delta` message if any values changed. */
  function publishDelta(patch) {
    const delta = snapshotStore.applyPatch(patch);
    if (delta) {
      postMessage({ type: 'telemetry:delta', payload: delta });
    }
  }

  /** Collects the full static hardware inventory once (deduplicating concurrent calls) and broadcasts it. */
  async function loadInventory() {
    if (inventoryPromise) return inventoryPromise;
    const start = process.hrtime.bigint();
    inventoryPromise = collectFullInventory()
      .then((full) => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        snapshotStore.recordCollectorTiming('inventory', ms, null);
        // Preserve any already-computed live CPU/mem/disk readings
        const replaced = snapshotStore.replaceSnapshot(full);
        inventoryReady = true;
        if (full.storage?.filesystems) {
          live.disk.maxUsedPct = maxFilesystemUse(full.storage.filesystems);
        }
        if (full.battery?.hasBattery) {
          live.battery = {
            percent: full.battery.percent ?? null,
            charging: Boolean(full.battery.isCharging),
            acConnected: full.battery.acConnected ?? null,
            dischargingPercent: !full.battery.isCharging && full.battery.acConnected === false ? (full.battery.percent ?? null) : null,
          };
        }
        postMessage({ type: 'telemetry:snapshot', payload: replaced });
        return snapshotStore.getSnapshot();
      })
      .catch((err) => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        snapshotStore.recordCollectorTiming('inventory', ms, err);
        throw err;
      })
      .finally(() => {
        inventoryPromise = null;
      });
    return inventoryPromise;
  }

  const hardwareEvents = createHardwareEvents({
    onEvent: async (evt) => {
      postMessage({ type: 'telemetry:hardware-event', payload: evt });
      try {
        const patch = await refreshTargetedSection(evt.section);
        if (patch) publishDelta(patch);
      } catch (_) {}
    },
  });

  const onTiming = (name, ms, err) => snapshotStore.recordCollectorTiming(name, ms, err);

  // Independent adaptive single-flight loops
  const loops = [
    createAdaptiveLoop({
      name: 'cpu',
      intervalMs: 1000,
      timeoutMs: 3000,
      onTiming,
      run: async () => {
        const reading = await cpuCollector.collect();
        live.cpu.load = reading.utilizationPercent;
        live.cpu.speedGhz = reading.averageSpeedGhz;
        if (inventoryReady) {
          publishDelta({
            cpu: {
              utilizationPercent: reading.utilizationPercent,
              perCoreUtilizationPercent: reading.perCoreUtilizationPercent,
              current: reading.current,
              averageSpeedGhz: reading.averageSpeedGhz,
            },
          });
        }
      },
    }),
    createAdaptiveLoop({
      name: 'network',
      intervalMs: 1000,
      timeoutMs: 4000,
      onTiming,
      run: async () => {
        const reading = await networkCollector.collect();
        live.net.rxBps = reading.rxBps;
        live.net.txBps = reading.txBps;
        if (inventoryReady && (reading.rxBps != null || reading.txBps != null)) {
          publishDelta({
            networkTraffic: [{ operstate: 'up', rx_sec: reading.rxBps, tx_sec: reading.txBps }],
          });
        }
      },
    }),
    createAdaptiveLoop({
      name: 'disk',
      intervalMs: 1500,
      timeoutMs: 4000,
      onTiming,
      run: async () => {
        const reading = await diskCollector.collect();
        live.disk.readBps = reading.readBytesPerSecond;
        live.disk.writeBps = reading.writeBytesPerSecond;
        if (inventoryReady) {
          publishDelta({ storageIO: reading });
        }
      },
    }),
    createAdaptiveLoop({
      name: 'memory',
      intervalMs: 2000,
      timeoutMs: 4000,
      onTiming,
      run: async () => {
        const reading = await memoryCollector.collect();
        live.memory.usedPct = reading.usedPercent;
        live.memory.usedBytes = reading.usedBytes;
        live.memory.totalBytes = reading.totalBytes;
        live.memory.swapPct = reading.swapPct;
        if (inventoryReady) {
          publishDelta({
            memory: {
              totalBytes: reading.totalBytes,
              availableBytes: reading.availableBytes,
              usedPercent: reading.usedPercent,
            },
          });
        }
      },
    }),
    createAdaptiveLoop({
      name: 'temperature',
      intervalMs: 4000,
      timeoutMs: 5000,
      onTiming,
      run: async () => {
        const reading = await tempCollector.collect();
        live.cpu.temp = reading.cpuTemp;
        live.cpu.maxCoreTemp = reading.perCoreTemp.length ? Math.max(...reading.perCoreTemp) : reading.cpuTemp;
        live.fans = reading.fans;
        if (inventoryReady) {
          publishDelta({
            cpu: {
              temperatureC: reading.cpuTemp,
              perCoreTemperatureC: reading.perCoreTemp,
            },
            sensors: { fans: reading.fans.list },
          });
        }
      },
    }),
    createAdaptiveLoop({
      name: 'soc',
      intervalMs: 1500,
      timeoutMs: 3000,
      onTiming,
      run: async () => {
        const socLive = await socCollector.collect();
        if (inventoryReady) {
          const patch = {
            socLive,
            cpu: {
              ...(socLive.governor ? { governor: socLive.governor } : {}),
              ...(socLive.perCoreGhz?.length ? {
                current: socLive.perCoreGhz,
                averageSpeedGhz: Number((socLive.perCoreGhz.filter(Number.isFinite).reduce((a, b) => a + b, 0) / socLive.perCoreGhz.filter(Number.isFinite).length).toFixed(2)),
              } : {}),
            },
          };
          publishDelta(patch);
        }
      },
    }),
    createAdaptiveLoop({
      name: 'gpu',
      intervalMs: 4000,
      timeoutMs: 6000,
      onTiming,
      run: async () => {
        const reading = await gpuCollector.collect();
        live.gpu = reading;
      },
    }),
    createAdaptiveLoop({
      name: 'plugins-and-battery',
      intervalMs: 5000,
      timeoutMs: 6000,
      onTiming,
      run: async () => {
        const [plugins, battery] = await Promise.all([
          pluginManager.readAllSensors().catch(() => ({})),
          systemInformation.battery().catch(() => null),
        ]);
        live.plugins = plugins || {};
        if (battery?.hasBattery) {
          live.battery = {
            percent: Number.isFinite(battery.percent) ? battery.percent : null,
            charging: Boolean(battery.isCharging),
            acConnected: battery.acConnected ?? null,
            dischargingPercent: !battery.isCharging && battery.acConnected === false && Number.isFinite(battery.percent) ? battery.percent : null,
          };
        }
      },
    }),
    createAdaptiveLoop({
      name: 'sample-publisher',
      intervalMs: 1000,
      timeoutMs: 2000,
      onTiming,
      run: async () => {
        const entry = {
          t: Date.now(),
          cpu: { ...live.cpu },
          gpu: { ...live.gpu },
          memory: { ...live.memory },
          disk: { ...live.disk },
          net: { ...live.net },
          battery: live.battery ? { ...live.battery } : null,
          fans: { ...live.fans, list: [...live.fans.list] },
          plugins: { ...live.plugins },
        };
        history.push(entry);
        if (history.length > HISTORY_CAPACITY) history.splice(0, history.length - HISTORY_CAPACITY);
        postMessage({ type: 'telemetry:sample', payload: entry });

        const alertEvents = alertEngine.evaluate(entry);
        if (alertEvents.length) {
          const existing = appStore.get('alertHistory', []);
          appStore.set('alertHistory', [...alertEvents.reverse(), ...existing].slice(0, 200));
          alertEvents.forEach((evt) => postMessage({ type: 'alerts:event', payload: evt }));
        }

        const newAnomalies = anomalyDetector.evaluate(entry, history);
        if (newAnomalies.length) {
          newAnomalies.forEach((a) => postMessage({ type: 'anomalies:event', payload: a }));
        }
      },
    }),
  ];

  /** Dispatches an incoming RPC action for snapshots, history, alerts, anomalies, plugins, or events. */
  async function handleRequest(action, payload) {
    switch (action) {
      case 'snapshot:get':
        if (!inventoryReady) await loadInventory();
        return snapshotStore.getSnapshot();
      case 'inventory:refresh':
        return loadInventory();
      case 'history:get': {
        const sinceT = payload?.sinceT || 0;
        return sinceT ? history.filter((e) => e.t > sinceT) : history.slice();
      }
      case 'stats:get':
        return {
          version: snapshotStore.getVersion(),
          historyCount: history.length,
          collectors: snapshotStore.getCollectorStats(),
        };
      case 'metrics:catalog': {
        const pluginMetrics = pluginManager.getSensorCatalog().map((s) => ({
          metric: s.metric,
          label: `${s.pluginName}: ${s.label}`,
          unit: s.unit || '',
          kind: 'plugin',
        }));
        return [...METRIC_CATALOG, ...pluginMetrics];
      }
      case 'alerts:get-config':
        return getAlertConfig();
      case 'alerts:set-config': {
        const normalized = normalizeAlertConfig(payload);
        appStore.set('alertConfig', normalized);
        return normalized;
      }
      case 'alerts:get-history':
        return { active: alertEngine.activeAlerts(), history: appStore.get('alertHistory', []) };
      case 'alerts:clear-history':
        appStore.set('alertHistory', []);
        return true;
      case 'anomalies:get':
        return anomalyDetector.getSummary(history);
      case 'anomalies:clear':
        anomalyDetector.clear();
        return true;
      case 'plugins:list':
        return { pluginsDir: pluginManager.pluginsDir, plugins: pluginManager.listPlugins() };
      case 'plugins:install':
        return pluginManager.installPlugin(payload);
      case 'plugins:install-sample':
        return pluginManager.installSamplePlugin();
      case 'plugins:remove':
        return pluginManager.removePlugin(payload);
      case 'plugins:toggle':
        return pluginManager.setPluginEnabled(payload.pluginId, payload.enabled);
      case 'plugins:reload':
        return pluginManager.loadAll();
      case 'event:external':
        hardwareEvents.handleExternalEvent(payload?.eventType, payload?.detail);
        return true;
      case 'shutdown':
        stop();
        return true;
      default:
        throw new Error(`Unknown telemetry worker action: ${action}`);
    }
  }

  /** Starts initial inventory loading, hardware event watchers, and staggered collector loops. */
  function start() {
    loadInventory().catch(() => {});
    hardwareEvents.start();
    loops.forEach((loop, idx) => loop.start(idx * 150));
  }

  /** Stops all collector loops and hardware watchers and flushes persisted state to disk. */
  function stop() {
    loops.forEach((l) => l.stop());
    hardwareEvents.stop();
    appStore.flush();
  }

  return { start, stop, handleRequest, getSnapshot: () => snapshotStore.getSnapshot(), getStats: () => snapshotStore.getCollectorStats() };
}

// Entry point when spawned via Electron's `utilityProcess.fork()`
if (process.parentPort) {
  const userDataDir = process.env.GO_SEEK_USER_DATA || process.cwd();
  const runtime = createTelemetryWorkerRuntime({
    userDataDir,
    postMessage: (msg) => {
      try { process.parentPort.postMessage(msg); } catch (_) {}
    },
  });

  process.parentPort.on('message', async (event) => {
    const msg = event?.data || event;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'rpc') {
      try {
        const result = await runtime.handleRequest(msg.action, msg.payload);
        process.parentPort.postMessage({ type: 'rpc:result', id: msg.id, ok: true, result });
      } catch (error) {
        process.parentPort.postMessage({ type: 'rpc:result', id: msg.id, ok: false, error: error?.message || String(error) });
      }
    }
  });

  runtime.start();
  process.parentPort.postMessage({ type: 'worker:ready' });

  process.on('SIGTERM', () => {
    runtime.stop();
    process.exit(0);
  });
}

module.exports = { createTelemetryWorkerRuntime, createAdaptiveLoop };
