// Centralized authentication, multi-role RBAC & per-API assetAccess store with single-flight refresh rotation

const DEFAULT_AUTH_URL = 'https://auth-service-v3f4.onrender.com';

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
  getRoles: () => activeAuthUser?.roles || [],
  getAssetAccess: () => activeAuthUser?.assetAccess || [],
  isAuthenticated: () => Boolean(activeAuthToken && activeAuthUser),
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
  hasClientAccess: () => {
    if (!activeAuthToken || !activeAuthUser) return false;
    const roles = activeAuthUser.roles || [];
    const assets = activeAuthUser.assetAccess || [];
    return roles.includes('CLIENT') || assets.some((a) => a.endsWith(':client'));
  },
  hasAssetAccess: (asset) => {
    if (!activeAuthToken || !activeAuthUser) return false;
    return (activeAuthUser.assetAccess || []).includes(String(asset || '').trim().toLowerCase());
  },
  isAdmin: () => authStore.hasAdminAccess(),

  setAuth: (token, user, refreshToken = undefined) => {
    activeAuthToken = token || null;
    activeAuthUser = normalizeUser(user, activeAuthToken);
    if (refreshToken !== undefined) {
      activeRefreshToken = refreshToken || null;
    }
    persistState();
    emitChange();
  },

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

  decodeTokenClaims: () => decodeJwtPayload(activeAuthToken),

  subscribe: (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export default authStore;
