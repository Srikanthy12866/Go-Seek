// Centralized authentication, multi-role RBAC & per-API assetAccess store with single-flight refresh rotation
import { getActiveAuthUrl } from './serviceUrls';

const DEFAULT_AUTH_URL = getActiveAuthUrl();

export const ADMIN_ASSET_CATALOG = [
  'asset:admin:dashboard',
  'asset:admin:notifications',
  'asset:admin:users',
  'asset:tickets:admin',
  'asset:contacts:admin',
  'asset:chat:admin',
  'asset:resume:admin',
];

export const CLIENT_ASSET_CATALOG = [
  'asset:tickets:client',
  'asset:chat:client',
  'asset:tasks:client',
];

/**
 * Resolves the auth-service base URL from environment variables or the default endpoint.
 * @returns {string} Base URL without trailing slashes.
 */
function resolveAuthBaseUrl() {
  if (process.env.REACT_APP_AUTH_URL) {
    return process.env.REACT_APP_AUTH_URL.replace(/\/+$/, '');
  }
  if (process.env.REACT_APP_AUTH_API) {
    return process.env.REACT_APP_AUTH_API.replace(/\/api\/auth\/?$/, '').replace(/\/+$/, '');
  }
  return DEFAULT_AUTH_URL;
}

const AUTH_BASE_URL = resolveAuthBaseUrl();

const STORAGE_KEYS = {
  token: 'goseek_auth_token',
  refreshToken: 'goseek_refresh_token',
  user: 'goseek_auth_user',
};

/**
 * Decodes the JSON payload section of a JWT without verifying its signature.
 * @param {string|null} token - Encoded JWT string.
 * @returns {object|null} Decoded claims object, or null if invalid.
 */
function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

/**
 * Normalizes user profile fields, roles, and assetAccess permissions using user data and JWT claims.
 * @param {object|null} user - Raw user object.
 * @param {string|null} token - Associated access token.
 * @returns {object|null} Normalized user record, or null if no user provided.
 */
function normalizeUser(user, token) {
  if (!user) return null;
  const claims = decodeJwtPayload(token);
  const primaryRole = (user.role || claims?.role || 'CLIENT').toUpperCase();

  const rawRoles = Array.isArray(user.roles) && user.roles.length > 0
    ? user.roles
    : Array.isArray(claims?.roles) && claims.roles.length > 0
    ? claims.roles
    : primaryRole === 'ADMIN'
    ? ['ADMIN', 'CLIENT']
    : ['CLIENT'];
  const roles = Array.from(new Set(rawRoles.map((r) => String(r).trim().toUpperCase()).filter(Boolean)));

  const rawAssets = Array.isArray(user.assetAccess)
    ? user.assetAccess
    : Array.isArray(user.permissions)
    ? user.permissions
    : Array.isArray(claims?.assetAccess)
    ? claims.assetAccess
    : Array.isArray(claims?.permissions)
    ? claims.permissions
    : [
        ...(roles.includes('ADMIN') ? ADMIN_ASSET_CATALOG : []),
        ...(roles.includes('CLIENT') || roles.includes('USER') ? CLIENT_ASSET_CATALOG : []),
      ];
  const assetAccess = Array.from(new Set(rawAssets.map((a) => String(a).trim().toLowerCase()).filter(Boolean)));

  return {
    id: user.id ?? user.userId ?? claims?.userId ?? null,
    name: user.name || claims?.name || '',
    email: (user.email || claims?.sub || '').toLowerCase(),
    role: primaryRole,
    roles,
    assetAccess,
    createdAt: user.createdAt || claims?.createdAt || null,
  };
}

/**
 * Reads persisted auth tokens and user profile from sessionStorage.
 * @returns {{token: string|null, refreshToken: string|null, user: object|null}} Restored auth state.
 */
function readPersisted() {
  try {
    if (typeof sessionStorage === 'undefined') {
      return { token: null, refreshToken: null, user: null };
    }
    const token = sessionStorage.getItem(STORAGE_KEYS.token) || null;
    const refreshToken = sessionStorage.getItem(STORAGE_KEYS.refreshToken) || null;
    const rawUser = sessionStorage.getItem(STORAGE_KEYS.user);
    const parsed = rawUser ? JSON.parse(rawUser) : null;
    return { token, refreshToken, user: normalizeUser(parsed, token) };
  } catch {
    return { token: null, refreshToken: null, user: null };
  }
}

const initial = readPersisted();
let activeAuthToken = initial.token;
let activeRefreshToken = initial.refreshToken;
let activeAuthUser = initial.user;
let inflightRefreshPromise = null;
const listeners = new Set();

/**
 * Persists the active auth tokens and user profile to sessionStorage and clears legacy localStorage keys.
 * @returns {void}
 */
function persistState() {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (activeAuthToken) sessionStorage.setItem(STORAGE_KEYS.token, activeAuthToken);
    else sessionStorage.removeItem(STORAGE_KEYS.token);

    if (activeRefreshToken) sessionStorage.setItem(STORAGE_KEYS.refreshToken, activeRefreshToken);
    else sessionStorage.removeItem(STORAGE_KEYS.refreshToken);

    if (activeAuthUser) sessionStorage.setItem(STORAGE_KEYS.user, JSON.stringify(activeAuthUser));
    else sessionStorage.removeItem(STORAGE_KEYS.user);

    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('goseek_token');
      localStorage.removeItem('goseek_user');
    }
  } catch {
    // Ignore storage restriction errors
  }
}

/**
 * Notifies all subscribed listeners with the latest authentication and RBAC state snapshot.
 * @returns {void}
 */
function emitChange() {
  const snapshot = {
    token: activeAuthToken,
    user: activeAuthUser,
    refreshToken: activeRefreshToken,
    isAuthenticated: Boolean(activeAuthToken && activeAuthUser),
    isAdmin: authStore.hasAdminAccess(),
    hasAdminAccess: authStore.hasAdminAccess(),
    hasClientAccess: authStore.hasClientAccess(),
    roles: activeAuthUser?.roles || [],
    assetAccess: activeAuthUser?.assetAccess || [],
  };
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch (e) {
      console.error('Error invoking auth listener', e);
    }
  });
}

/**
 * Safely parses a Fetch Response body as JSON, falling back to an `{ error }` object on non-JSON text.
 * @param {Response} res - Fetch API response.
 * @returns {Promise<object>} Parsed JSON body or error wrapper.
 */
async function parseJsonSafely(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

/**
 * Centralized authentication, RBAC, and single-flight token-refresh store.
 */
export const authStore = {
  /** @returns {string} Resolved auth-service base URL. */
  getAuthBaseUrl: () => AUTH_BASE_URL,
  /** @returns {string|null} Active JWT access token. */
  getToken: () => activeAuthToken,
  /** @returns {string|null} Active refresh token. */
  getRefreshToken: () => activeRefreshToken,
  /** @returns {object|null} Normalized active user profile. */
  getUser: () => activeAuthUser,
  /** @returns {Array<string>} Active user roles. */
  getRoles: () => activeAuthUser?.roles || [],
  /** @returns {Array<string>} Active user per-API assetAccess permissions. */
  getAssetAccess: () => activeAuthUser?.assetAccess || [],
  /** @returns {boolean} True when both an access token and user profile are present. */
  isAuthenticated: () => Boolean(activeAuthToken && activeAuthUser),
  /** @returns {boolean} True if the authenticated user holds admin role or admin asset access. */
  hasAdminAccess: () => {
    if (!activeAuthToken || !activeAuthUser) return false;
    const roles = activeAuthUser.roles || [];
    const assets = activeAuthUser.assetAccess || [];
    return (
      (activeAuthUser.role || '').toUpperCase() === 'ADMIN' ||
      roles.includes('ADMIN') ||
      assets.some((a) => a.includes(':admin'))
    );
  },
  /** @returns {boolean} True if the authenticated user holds client role or client asset access. */
  hasClientAccess: () => {
    if (!activeAuthToken || !activeAuthUser) return false;
    const roles = activeAuthUser.roles || [];
    const assets = activeAuthUser.assetAccess || [];
    return roles.includes('CLIENT') || assets.some((a) => a.endsWith(':client'));
  },
  /**
   * Checks whether the authenticated user has access to a specific asset key.
   * @param {string} asset - Asset permission identifier.
   * @returns {boolean} True if granted.
   */
  hasAssetAccess: (asset) => {
    if (!activeAuthToken || !activeAuthUser) return false;
    return (activeAuthUser.assetAccess || []).includes(String(asset || '').trim().toLowerCase());
  },
  /** @returns {boolean} Alias for `hasAdminAccess()`. */
  isAdmin: () => authStore.hasAdminAccess(),

  /**
   * Updates active auth tokens and normalized user state, persisting and notifying listeners.
   * @param {string|null} token - Access token.
   * @param {object|null} user - User profile object.
   * @param {string|null} [refreshToken] - Optional refresh token to update.
   */
  setAuth: (token, user, refreshToken = undefined) => {
    activeAuthToken = token || null;
    activeAuthUser = normalizeUser(user, activeAuthToken);
    if (refreshToken !== undefined) {
      activeRefreshToken = refreshToken || null;
    }
    persistState();
    emitChange();
  },

  /**
   * Rotates the active session using the refresh token with single-flight deduplication.
   * @returns {Promise<string|null>} New access token, or null if refresh fails.
   */
  refreshSession: async () => {
    if (inflightRefreshPromise) return inflightRefreshPromise;
    if (!activeRefreshToken) return null;

    inflightRefreshPromise = (async () => {
      try {
        const res = await fetch(`${AUTH_BASE_URL}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ refreshToken: activeRefreshToken }),
        });

        if (!res.ok) {
          authStore.clearAuth();
          return null;
        }

        const data = await parseJsonSafely(res);
        const nextToken = data.accessToken || data.token || null;
        const nextRefresh = data.refreshToken || null;
        if (!nextToken) {
          authStore.clearAuth();
          return null;
        }

        const nextUser = {
          id: data.userId ?? activeAuthUser?.id ?? null,
          name: data.name || activeAuthUser?.name || '',
          email: data.email || activeAuthUser?.email || '',
          role: (data.role || activeAuthUser?.role || 'CLIENT').toUpperCase(),
          roles: data.roles || activeAuthUser?.roles,
          assetAccess: data.assetAccess || data.permissions || activeAuthUser?.assetAccess,
          createdAt: data.createdAt || activeAuthUser?.createdAt || null,
        };

        authStore.setAuth(nextToken, nextUser, nextRefresh);
        return nextToken;
      } catch {
        return null;
      } finally {
        inflightRefreshPromise = null;
      }
    })();

    return inflightRefreshPromise;
  },

  /**
   * Verifies the current session against `/api/auth/me` and syncs the user profile.
   * @returns {Promise<object|null>} Verified user profile, or null if unauthenticated.
   */
  verifySession: async () => {
    if (!activeAuthToken) return null;
    try {
      const res = await authStore.authorizedFetch(`${AUTH_BASE_URL}/api/auth/me`, {
        method: 'GET',
      });
      if (!res.ok) {
        if (res.status === 401) {
          authStore.clearAuth();
        }
        return null;
      }
      const profile = await parseJsonSafely(res);
      const syncedUser = {
        id: profile.id ?? activeAuthUser?.id ?? null,
        name: profile.name || activeAuthUser?.name || '',
        email: profile.email || activeAuthUser?.email || '',
        role: (profile.role || activeAuthUser?.role || 'CLIENT').toUpperCase(),
        roles: profile.roles || activeAuthUser?.roles,
        assetAccess: profile.assetAccess || profile.permissions || activeAuthUser?.assetAccess,
        createdAt: profile.createdAt || activeAuthUser?.createdAt || null,
      };
      authStore.setAuth(activeAuthToken, syncedUser);
      return activeAuthUser;
    } catch {
      return activeAuthUser;
    }
  },

  /**
   * Updates a user's roles and assetAccess permissions via the admin API.
   * @param {string|number} userId - Target user ID.
   * @param {Array<string>} roles - Updated roles list.
   * @param {Array<string>} assetAccess - Updated asset permissions list.
   * @returns {Promise<object>} Updated user access response payload.
   */
  updateUserAccess: async (userId, roles, assetAccess) => {
    const res = await authStore.authorizedFetch(`${AUTH_BASE_URL}/api/auth/admin/users/${userId}/access`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roles, assetAccess }),
    });
    const data = await parseJsonSafely(res);
    if (!res.ok) {
      throw new Error(data.message || data.error || 'Failed to update user access.');
    }

    if (activeAuthUser && (activeAuthUser.id === userId || activeAuthUser.email === data.email?.toLowerCase())) {
      const renewed = await authStore.refreshSession();
      if (!renewed) {
        authStore.setAuth(activeAuthToken, data);
      }
    }
    return data;
  },

  /**
   * Clears local auth state and sends a best-effort logout revocation request.
   * @returns {Promise<void>}
   */
  logout: async () => {
    const tokenToRevoke = activeAuthToken;
    authStore.clearAuth();
    if (tokenToRevoke) {
      try {
        await fetch(`${AUTH_BASE_URL}/api/auth/logout`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenToRevoke}`,
            Accept: 'application/json',
          },
        });
      } catch {
        // Best-effort revocation on auth-service
      }
    }
  },

  /**
   * Performs a fetch with the active Bearer token and retries once after refreshing on 401.
   * @param {string} url - Request URL.
   * @param {RequestInit} [options={}] - Fetch options.
   * @returns {Promise<Response>} Fetch response.
   */
  authorizedFetch: async (url, options = {}) => {
    const execute = (token) => {
      const headers = new Headers(options.headers || {});
      if (!headers.has('Accept')) headers.set('Accept', 'application/json');
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      return fetch(url, { ...options, headers });
    };

    let response = await execute(activeAuthToken);
    if (response.status === 401 && activeRefreshToken) {
      const renewedToken = await authStore.refreshSession();
      if (renewedToken) {
        response = await execute(renewedToken);
      }
    }
    return response;
  },

  /**
   * Clears all in-memory and persisted authentication state and notifies subscribers.
   * @returns {void}
   */
  clearAuth: () => {
    activeAuthToken = null;
    activeRefreshToken = null;
    activeAuthUser = null;
    persistState();
    emitChange();
  },

  /** @returns {object|null} Decoded JWT claims for the active access token. */
  decodeTokenClaims: () => decodeJwtPayload(activeAuthToken),

  /**
   * Subscribes a listener to auth state changes.
   * @param {Function} listener - Callback invoked with the updated auth snapshot.
   * @returns {Function} Unsubscribe function.
   */
  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export default authStore;
