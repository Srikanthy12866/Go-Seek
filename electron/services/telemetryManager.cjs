const path = require('node:path');
const { createSnapshotStore } = require('../utility/telemetry/store/snapshotStore.cjs');

/**
 * Electron main-process TelemetryManager.
 * Owns the lifecycle of the Telemetry UtilityProcess (spawn, crash recovery with
 * exponential backoff, graceful shutdown), mirrors the latest snapshot in memory
 * for instant UI reads, and forwards delta/sample/alert/anomaly events to the renderer.
 */
function createTelemetryManager({
  utilityProcessApi,
  userDataDir,
  log = () => {},
  onDelta = () => {},
  onSample = () => {},
  onAlert = () => {},
  onAnomaly = () => {},
  onHardwareEvent = () => {},
  maxRestarts = 5,
}) {
  const workerPath = path.join(__dirname, '..', 'utility', 'telemetry', 'telemetryWorker.cjs');
  const mirrorStore = createSnapshotStore({ runtime: 'desktop' });

  let child = null;
  let stopping = false;
  let startedAt = 0;
  let restartCount = 0;
  let restartTimer = null;
  let nextRpcId = 1;
  let hasInitialSnapshot = false;
  const pendingRpc = new Map();

  /** Rejects and clears all in-flight RPC promises with the given error message. */
  function rejectAllPending(reason) {
    for (const [id, entry] of pendingRpc.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      pendingRpc.delete(id);
    }
  }

  /** Forks the telemetry UtilityProcess, attaches message/delta listeners, and handles crash backoff restarts. */
  function spawnWorker() {
    if (stopping || child) return;
    log(`TelemetryManager: spawning UtilityProcess (${workerPath})`);
    startedAt = Date.now();

    child = utilityProcessApi.fork(workerPath, [], {
      serviceName: 'go-seek-telemetry',
      env: {
        ...process.env,
        GO_SEEK_USER_DATA: userDataDir,
      },
    });

    child.on('message', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'rpc:result') {
        const entry = pendingRpc.get(msg.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pendingRpc.delete(msg.id);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'Telemetry RPC failed'));
        return;
      }

      if (msg.type === 'telemetry:snapshot' && msg.payload?.snapshot) {
        mirrorStore.replaceSnapshot(msg.payload.snapshot);
        hasInitialSnapshot = true;
        return;
      }

      if (msg.type === 'telemetry:delta' && msg.payload?.changes) {
        mirrorStore.applyPatch(msg.payload.changes);
        onDelta(msg.payload);
        return;
      }

      if (msg.type === 'telemetry:sample' && msg.payload) {
        onSample(msg.payload);
        return;
      }

      if (msg.type === 'alerts:event' && msg.payload) {
        onAlert(msg.payload);
        return;
      }

      if (msg.type === 'anomalies:event' && msg.payload) {
        onAnomaly(msg.payload);
        return;
      }

      if (msg.type === 'telemetry:hardware-event' && msg.payload) {
        onHardwareEvent(msg.payload);
        return;
      }

      if (msg.type === 'worker:ready') {
        log('TelemetryManager: UtilityProcess ready');
      }
    });

    child.on('exit', (code) => {
      log(`TelemetryManager: UtilityProcess exited (code=${code})`);
      child = null;
      rejectAllPending(`Telemetry UtilityProcess exited with code ${code}`);

      if (stopping) return;
      // Reset backoff if worker was healthy for > 60s
      if (Date.now() - startedAt > 60000) restartCount = 0;

      if (restartCount < maxRestarts) {
        restartCount += 1;
        const delayMs = Math.min(1000 * (2 ** (restartCount - 1)), 15000);
        log(`TelemetryManager: restarting UtilityProcess in ${delayMs}ms (attempt ${restartCount}/${maxRestarts})`);
        restartTimer = setTimeout(() => {
          restartTimer = null;
          spawnWorker();
        }, delayMs);
        if (typeof restartTimer.unref === 'function') restartTimer.unref();
      } else {
        log('TelemetryManager: max restarts reached; UtilityProcess stopped');
      }
    });
  }

  /** Sends a timed RPC request to the telemetry UtilityProcess and returns its result promise. */
  function request(action, payload = undefined, timeoutMs = 15000) {
    if (!child) spawnWorker();
    if (!child) return Promise.reject(new Error('Telemetry UtilityProcess is unavailable'));

    return new Promise((resolve, reject) => {
      const id = nextRpcId++;
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        reject(new Error(`Telemetry RPC "${action}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();

      pendingRpc.set(id, { resolve, reject, timer });
      try {
        child.postMessage({ type: 'rpc', id, action, payload });
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(id);
        reject(err);
      }
    });
  }

  /** Returns the mirrored hardware snapshot or fetches/refreshes it from the telemetry worker. */
  async function getSnapshot({ forceRefresh = false } = {}) {
    if (!forceRefresh && hasInitialSnapshot) {
      return mirrorStore.getSnapshot();
    }
    const snap = await request(forceRefresh ? 'inventory:refresh' : 'snapshot:get', undefined, 25000);
    if (snap) {
      mirrorStore.replaceSnapshot(snap);
      hasInitialSnapshot = true;
    }
    return snap;
  }

  /** Forwards an OS-level power or display event to the telemetry worker for targeted inventory refresh. */
  function notifyExternalEvent(eventType, detail = null) {
    if (!child) return;
    request('event:external', { eventType, detail }, 5000).catch(() => {});
  }

  /** Stops restarts, shuts down the telemetry UtilityProcess, and rejects pending RPC calls. */
  async function shutdown() {
    stopping = true;
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (child) {
      try {
        await request('shutdown', undefined, 2000);
      } catch (_) {}
      try { child.kill(); } catch (_) {}
      child = null;
    }
    rejectAllPending('TelemetryManager shut down');
  }

  return {
    start: spawnWorker,
    shutdown,
    request,
    getSnapshot,
    notifyExternalEvent,
    getCachedSnapshot: () => (hasInitialSnapshot ? mirrorStore.getSnapshot() : null),
    getRestartCount: () => restartCount,
  };
}

module.exports = { createTelemetryManager };
