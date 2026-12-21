/**
 * Merges a delta update emitted by the Telemetry UtilityProcess into the
 * current renderer snapshot without clobbering static inventory fields.
 */
export function applyTelemetryDelta(current, delta) {
  if (!current || !delta?.changes) return current;
  const next = { ...current };
  for (const [key, change] of Object.entries(delta.changes)) {
    if (
      change &&
      typeof change === 'object' &&
      !Array.isArray(change) &&
      current[key] &&
      typeof current[key] === 'object' &&
      !Array.isArray(current[key])
    ) {
      next[key] = { ...current[key], ...change };
    } else {
      next[key] = change;
    }
  }
  const ts = delta.timestamp || Date.now();
  next.capturedAt = ts;
  next.updatedAt = new Date(ts);
  return next;
}
