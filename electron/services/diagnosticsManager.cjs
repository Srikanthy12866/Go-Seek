const path = require('node:path');

/**
 * Main-process manager for the isolated on-demand Diagnostics UtilityProcess
 * (SMART scans, process enumeration, latency/speed tests, battery & thermal reads).
 */
function createDiagnosticsManager({
  utilityProcessApi,
  userDataDir,
  log = () => {},
  onNetworkProgress = () => {},
  maxRestarts = 5,
}) {
  const workerPath = path.join(__dirname, '..', 'utility', 'diagnostics', 'diagnosticsWorker.cjs');
  let child = null;
  let stopping = false;
  let restartCount = 0;
  let startedAt = 0;
  let nextRpcId = 1;
  const pendingRpc = new Map();

  /** Rejects and clears all in-flight RPC promises with the given error message. */
  function rejectAllPending(reason) {
    for (const [id, entry] of pendingRpc.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      pendingRpc.delete(id);
    }
  }

  /** Forks the diagnostics UtilityProcess and wires RPC result, progress, and exit handlers. */
  function spawnWorker() {
    if (stopping || child) return;
    log(`DiagnosticsManager: spawning UtilityProcess (${workerPath})`);
    startedAt = Date.now();
    child = utilityProcessApi.fork(workerPath, [], {
      serviceName: 'go-seek-diagnostics',
      env: { ...process.env, GO_SEEK_USER_DATA: userDataDir },
    });

    child.on('message', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'rpc:result') {
        const entry = pendingRpc.get(msg.id);
        if (!entry) return;
        clearTimeout(entry.timer);
        pendingRpc.delete(msg.id);
        if (msg.ok) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'Diagnostics RPC failed'));
        return;
      }
      if (msg.type === 'network-test:progress' && msg.payload) {
        onNetworkProgress(msg.payload);
      }
    });

    child.on('exit', (code) => {
      log(`DiagnosticsManager: UtilityProcess exited (code=${code})`);
      child = null;
      rejectAllPending(`Diagnostics UtilityProcess exited with code ${code}`);
      if (stopping) return;
      if (Date.now() - startedAt > 60000) restartCount = 0;
      if (restartCount < maxRestarts) restartCount += 1;
    });
  }

  /** Sends a timed RPC request to the diagnostics UtilityProcess and returns its result promise. */
  function request(action, payload = undefined, timeoutMs = 45000) {
    if (!child) spawnWorker();
    if (!child) return Promise.reject(new Error('Diagnostics UtilityProcess is unavailable'));

    return new Promise((resolve, reject) => {
      const id = nextRpcId++;
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        reject(new Error(`Diagnostics RPC "${action}" timed out after ${timeoutMs}ms`));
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

  /** Gracefully stops the diagnostics UtilityProcess and rejects any pending RPC calls. */
  async function shutdown() {
    stopping = true;
    if (child) {
      try { await request('shutdown', undefined, 2000); } catch (_) {}
      try { child.kill(); } catch (_) {}
      child = null;
    }
    rejectAllPending('DiagnosticsManager shut down');
  }

  return { start: spawnWorker, request, shutdown };
}

module.exports = { createDiagnosticsManager };
