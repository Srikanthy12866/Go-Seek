/**
 * Versioned in-memory snapshot store with delta computation and collector timing stats.
 * Lives inside the UtilityProcess (and mirrored as a read cache in TelemetryManager).
 */
function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) return false;
  }
  return true;
}

/**
 * Creates a versioned in-memory snapshot store that computes minimal deltas and tracks collector timing stats.
 * @param {object} [initialSnapshot={}] - Initial snapshot state.
 * @returns {object} Snapshot store API (`applyPatch`, `replaceSnapshot`, `recordCollectorTiming`, getters).
 */
function createSnapshotStore(initialSnapshot = {}) {
  let version = 0;
  let updatedAt = Date.now();
  let snapshot = { ...initialSnapshot };
  const collectorStats = {}; // name -> { lastDurationMs, avgDurationMs, runs, errors, lastError, lastRunAt }

  /** Records execution duration and error status for a named telemetry collector. */
  function recordCollectorTiming(name, durationMs, error = null) {
    const prev = collectorStats[name] || { runs: 0, errors: 0, avgDurationMs: 0 };
    const runs = prev.runs + 1;
    const avgDurationMs = Number((((prev.avgDurationMs * prev.runs) + durationMs) / runs).toFixed(2));
    collectorStats[name] = {
      runs,
      errors: prev.errors + (error ? 1 : 0),
      lastDurationMs: Number(durationMs.toFixed(2)),
      avgDurationMs,
      lastError: error ? String(error.message || error) : null,
      lastRunAt: Date.now(),
    };
  }

  /**
   * Merges a partial patch into the snapshot and returns only the top-level
   * keys that meaningfully changed (delta), or null if nothing changed.
   */
  function applyPatch(patch = {}) {
    const changes = {};
    let changed = false;

    for (const [key, nextVal] of Object.entries(patch)) {
      if (nextVal === undefined) continue;
      const prevVal = snapshot[key];

      // Deep-merge plain objects one level so e.g. cpu.utilizationPercent updates
      // without clobbering static cpu fields (logicalCores, maxSpeedGhz, caches).
      if (
        prevVal && nextVal &&
        typeof prevVal === 'object' && typeof nextVal === 'object' &&
        !Array.isArray(prevVal) && !Array.isArray(nextVal)
      ) {
        const subChanges = {};
        let subChanged = false;
        const merged = { ...prevVal };
        for (const [subKey, subVal] of Object.entries(nextVal)) {
          if (subVal === undefined) continue;
          if (!deepEqual(prevVal[subKey], subVal)) {
            merged[subKey] = subVal;
            subChanges[subKey] = subVal;
            subChanged = true;
          }
        }
        if (subChanged) {
          snapshot[key] = merged;
          changes[key] = subChanges;
          changed = true;
        }
      } else if (!deepEqual(prevVal, nextVal)) {
        snapshot[key] = nextVal;
        changes[key] = nextVal;
        changed = true;
      }
    }

    if (!changed) return null;
    version += 1;
    updatedAt = Date.now();
    snapshot.capturedAt = updatedAt;
    return {
      version,
      timestamp: updatedAt,
      changes,
    };
  }

  /** Replaces the entire snapshot, increments the version, and returns the updated envelope. */
  function replaceSnapshot(nextSnapshot) {
    version += 1;
    updatedAt = Date.now();
    snapshot = { ...nextSnapshot, capturedAt: updatedAt };
    return { version, timestamp: updatedAt, snapshot };
  }

  return {
    applyPatch,
    replaceSnapshot,
    recordCollectorTiming,
    getSnapshot: () => ({ ...snapshot, capturedAt: updatedAt }),
    getVersion: () => version,
    getCollectorStats: () => ({ ...collectorStats }),
  };
}

module.exports = { createSnapshotStore, deepEqual };
