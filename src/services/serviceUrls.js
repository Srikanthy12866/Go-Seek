/**
 * Centralized DR Gateway URL resolver for Go-Seek (Desktop / Web).
 * All service URLs are injected strictly via environment variables:
 *   REACT_APP_GATEWAY_URL  (single Cloudflare Worker DR Gateway endpoint)
 *   REACT_APP_APP_API      (optional override)
 *   REACT_APP_AUTH_URL     (optional override)
 *
 * No backend URLs or slot mappings are hardcoded in source code.
 */

export const DR_GATEWAY_URL = (process.env.REACT_APP_GATEWAY_URL || '').replace(/\/+$/, '');

export function getActiveSlotKey(date = new Date()) {
  return date.getUTCDate() <= 15 ? 'A' : 'B';
}

export function getActiveBackendApi() {
  if (process.env.REACT_APP_APP_API) return process.env.REACT_APP_APP_API;
  return DR_GATEWAY_URL ? `${DR_GATEWAY_URL}/api` : '';
}

export function getActiveAuthUrl() {
  if (process.env.REACT_APP_AUTH_URL) return process.env.REACT_APP_AUTH_URL;
  return DR_GATEWAY_URL;
}

export async function fetchWithFailover(_serviceKey, path, options = {}) {
  if (!DR_GATEWAY_URL) {
    throw new Error('Missing REACT_APP_GATEWAY_URL environment variable');
  }
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return fetch(`${DR_GATEWAY_URL}${cleanPath}`, options);
}
