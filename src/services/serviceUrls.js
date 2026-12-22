/**
 * Centralized DR Gateway URL resolver for Go-Seek (Desktop / Web).
 * All requests route through the single Cloudflare Worker DR Gateway, which handles:
 * - Timeline rotation: Slot A (UTC Days 1–15), Slot B (UTC Days 16–31)
 * - Instant per-service failover on timeout / network error / 502-504
 *
 * Explicit env vars (REACT_APP_GATEWAY_URL, REACT_APP_APP_API, REACT_APP_AUTH_URL)
 * always take precedence when set.
 */

export const DR_GATEWAY_URL =
  process.env.REACT_APP_GATEWAY_URL || 'https://go-seek-dr-gateway.sonicc12866.workers.dev';

export function getActiveSlotKey(date = new Date()) {
  return date.getUTCDate() <= 15 ? 'A' : 'B';
}

export function getActiveBackendApi() {
  if (process.env.REACT_APP_APP_API) return process.env.REACT_APP_APP_API;
  return `${DR_GATEWAY_URL}/api`;
}

export function getActiveAuthUrl() {
  if (process.env.REACT_APP_AUTH_URL) return process.env.REACT_APP_AUTH_URL;
  return DR_GATEWAY_URL;
}

export async function fetchWithFailover(_serviceKey, path, options = {}) {
  const base = DR_GATEWAY_URL.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return fetch(`${base}${cleanPath}`, options);
}
