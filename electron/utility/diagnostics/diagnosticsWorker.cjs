const path = require('node:path');
const systemInformation = require('systeminformation');
const { createStore } = require('../../store.cjs');
const { getProcessData } = require('../../processes.cjs');
const { getThermalData } = require('../../thermals.cjs');
const { getBatteryHealth } = require('../../batteryHealth.cjs');
const { getSmartHealth } = require('../../smart.cjs');
const { runLatencyTest, runSpeedTest } = require('../../networkTest.cjs');
const { readLinuxFanSpeeds } = require('../../menus/devices.cjs');

/**
 * Isolated Electron UtilityProcess for heavy on-demand diagnostics:
 * process enumeration, Disk SMART scans, thermal/fan sweeps, battery health,
 * and ICMP/TCP latency + throughput tests.
 * Keeping these in their own OS process guarantees neither the UI nor the live
 * telemetry stream freezes during heavy hardware probes.
 */
function createDiagnosticsWorkerRuntime({ userDataDir, postMessage }) {
  const store = createStore(path.join(userDataDir, 'go-seek-diagnostics.json'));

  /** Dispatches an incoming diagnostics RPC action to the corresponding hardware probe. */
  async function handleRequest(action, payload = {}) {
    switch (action) {
      case 'processes:get':
        return getProcessData(systemInformation);
      case 'thermals:get':
        return getThermalData({
          si: systemInformation,
          readFans: () => readLinuxFanSpeeds(),
          latestSample: payload.latestSample || null,
        });
      case 'battery:get':
        return getBatteryHealth({ si: systemInformation, store });
      case 'smart:get':
        return getSmartHealth({ si: systemInformation });
      case 'network:latency': {
        const gw = await systemInformation.networkGatewayDefault().catch(() => null);
        return runLatencyTest({
          ...payload,
          gateway: payload.includeGateway !== false ? gw : null,
          onProgress: (p) => postMessage({ type: 'network-test:progress', payload: p }),
        });
      }
      case 'network:speed':
        return runSpeedTest({
          ...payload,
          onProgress: (p) => postMessage({ type: 'network-test:progress', payload: p }),
        });
      case 'shutdown':
        store.flush();
        return true;
      default:
        throw new Error(`Unknown diagnostics worker action: ${action}`);
    }
  }

  return { handleRequest, flush: () => store.flush() };
}

if (process.parentPort) {
  const userDataDir = process.env.GO_SEEK_USER_DATA || process.cwd();
  const runtime = createDiagnosticsWorkerRuntime({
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

  process.parentPort.postMessage({ type: 'worker:ready' });

  process.on('SIGTERM', () => {
    runtime.flush();
    process.exit(0);
  });
}

module.exports = { createDiagnosticsWorkerRuntime };
