// Centralized authentication & session store with single-flight refresh token rotation

const DEFAULT_AUTH_URL = 'https://auth-service-v3f4.onrender.com';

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

function readPersisted() {
  try {
    if (typeof sessionStorage === 'undefined') {
      return { token: null, refreshToken: null, user: null };
    }
    const token = sessionStorage.getItem(STORAGE_KEYS.token) || null;
    const refreshToken = sessionStorage.getItem(STORAGE_KEYS.refreshToken) || null;
    const rawUser = sessionStorage.getItem(STORAGE_KEYS.user);
    const user = rawUser ? JSON.parse(rawUser) : null;
    return { token, refreshToken, user };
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

function persistState() {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (activeAuthToken) sessionStorage.setItem(STORAGE_KEYS.token, activeAuthToken);
    else sessionStorage.removeItem(STORAGE_KEYS.token);

    if (activeRefreshToken) sessionStorage.setItem(STORAGE_KEYS.refreshToken, activeRefreshToken);
    else sessionStorage.removeItem(STORAGE_KEYS.refreshToken);

    if (activeAuthUser) sessionStorage.setItem(STORAGE_KEYS.user, JSON.stringify(activeAuthUser));
    else sessionStorage.removeItem(STORAGE_KEYS.user);

    // Clear any legacy localStorage keys
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('goseek_token');
      localStorage.removeItem('goseek_user');
    }
  } catch {
    // Ignore storage restriction errors
  }
}

function emitChange() {
  const snapshot = {
    token: activeAuthToken,
    user: activeAuthUser,
    refreshToken: activeRefreshToken,
    isAuthenticated: Boolean(activeAuthToken && activeAuthUser),
    isAdmin: Boolean(activeAuthToken && (activeAuthUser?.role || '').toUpperCase() === 'ADMIN'),
  };
  listeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch (e) {
      console.error('Error invoking auth listener', e);
    }
  });
}

async function parseJsonSafely(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: text };
  }
}

export const authStore = {
  getAuthBaseUrl: () => AUTH_BASE_URL,
  getToken: () => activeAuthToken,
  getRefreshToken: () => activeRefreshToken,
  getUser: () => activeAuthUser,
  isAuthenticated: () => Boolean(activeAuthToken && activeAuthUser),
  isAdmin: () => Boolean(activeAuthToken && (activeAuthUser?.role || '').toUpperCase() === 'ADMIN'),

  setAuth: (token, user, refreshToken = undefined) => {
    activeAuthToken = token || null;
    activeAuthUser = user
      ? {
          id: user.id ?? user.userId ?? null,
          name: user.name || '',
          email: user.email || '',
          role: (user.role || 'USER').toUpperCase(),
        }
      : null;
    if (refreshToken !== undefined) {
      activeRefreshToken = refreshToken || null;
    }
    persistState();
    emitChange();
  },

  refreshSession: async () => {
    if (inflightRefreshPromise) return inflightRefreshPromise;
    if (!activeRefreshToken) {
      authStore.clearAuth();
      return null;
    }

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
        const newToken = data.accessToken || data.token;
        const newRefresh = data.refreshToken;
        if (newToken && newRefresh) {
          const updatedUser = {
            id: data.userId ?? activeAuthUser?.id ?? null,
            name: data.name || activeAuthUser?.name || '',
            email: data.email || activeAuthUser?.email || '',
            role: (data.role || activeAuthUser?.role || 'USER').toUpperCase(),
          };
          authStore.setAuth(newToken, updatedUser, newRefresh);
          return newToken;
        }
        authStore.clearAuth();
        return null;
      } catch {
        return null;
      } finally {
        inflightRefreshPromise = null;
      }
    })();

    return inflightRefreshPromise;
  },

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
      const updatedUser = {
        id: profile.id ?? activeAuthUser?.id ?? null,
        name: profile.name || activeAuthUser?.name || '',
        email: profile.email || activeAuthUser?.email || '',
        role: (profile.role || activeAuthUser?.role || 'USER').toUpperCase(),
      };
      authStore.setAuth(activeAuthToken, updatedUser, activeRefreshToken);
      return updatedUser;
    } catch {
      return activeAuthUser;
    }
  },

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

  clearAuth: () => {
    activeAuthToken = null;
    activeRefreshToken = null;
    activeAuthUser = null;
    persistState();
    emitChange();
  },

  decodeTokenClaims: () => {
    if (!activeAuthToken || typeof activeAuthToken !== 'string') return null;
    try {
      const parts = activeAuthToken.split('.');
      if (parts.length < 2) return null;
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      return JSON.parse(atob(padded));
    } catch {
      return null;
    }
  },

  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export default authStore;
