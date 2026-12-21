import React, { useState, useEffect } from 'react';
import { authStore } from '../services/authStore';
import './AuthModal.css';

const AUTH_API = `${authStore.getAuthBaseUrl()}/api/auth`;

/**
 * Modal dialog for user sign-in, administrator login, and account registration.
 * @param {{ isOpen: boolean, onClose: Function, onAuthSuccess: Function, initialMode?: 'login'|'admin'|'register' }} props
 */
export default function AuthModal({ isOpen, onClose, onAuthSuccess, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'admin' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode || 'login');
      setError('');
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter your email address and password.');
      return;
    }

    if (mode === 'register') {
      if (!name.trim()) {
        setError('Please enter your full name.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    const endpoint = mode === 'register' ? `${AUTH_API}/register` : `${AUTH_API}/login`;
    const payload = mode === 'register'
      ? { name: name.trim(), email: trimmedEmail, password }
      : { email: trimmedEmail, password };

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });

      const rawText = await response.text();
      let data = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          data = { error: rawText };
        }
      }

      if (!response.ok) {
        const errorMsg =
          data.message ||
          data.error ||
          (data.details && Object.values(data.details).join(', ')) ||
          'Authentication failed. Please check your credentials.';
        throw new Error(errorMsg);
      }

      const token = data.token || data.accessToken;
      const role = (data.role || 'USER').toUpperCase();

      if (mode === 'admin' && role !== 'ADMIN') {
        throw new Error('Access denied: This account does not have Administrator privileges.');
      }

      const user = {
        id: data.userId ?? data.id ?? null,
        name: data.name || name.trim() || trimmedEmail,
        email: data.email || trimmedEmail.toLowerCase(),
        role,
        roles: data.roles,
        assetAccess: data.assetAccess || data.permissions,
        createdAt: data.createdAt || null,
      };
      authStore.setAuth(token, user, data.refreshToken || null);

      setPassword('');
      setConfirmPassword('');
      onAuthSuccess(user, mode === 'admin');
      onClose();
    } catch (err) {
      setError(err.message || 'Network error connecting to Auth Service.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-overlay" onClick={onClose}>
      <div className="auth-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="auth-close-btn" onClick={onClose} aria-label="Close">✕</button>

        <div className="auth-header">
          <div className="auth-badge">
            {mode === 'admin' ? 'ADMINISTRATOR ACCESS PORTAL' : 'GO-SEEK TELEMETRY SUITE'}
          </div>
          <h2>
            {mode === 'admin'
              ? 'Login as Administrator'
              : mode === 'register'
              ? 'Register New Account'
              : 'Sign In to Your Account'}
          </h2>
          <p className="auth-subtitle">
            {mode === 'admin'
              ? 'Authenticate with an Administrator account for full ecosystem analytics, access details, and Top Issue highlights.'
              : mode === 'register'
              ? 'Create your account to raise and track issue tickets across Go-Seek.'
              : 'Sign in to view your raised tickets or access your account.'}
          </p>
        </div>

        <div className="auth-tabs">
          <button
            type="button"
            className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
            onClick={() => { setMode('login'); setError(''); }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === 'admin' ? 'active' : ''}`}
            onClick={() => { setMode('admin'); setError(''); }}
          >
            Admin Login
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
            onClick={() => { setMode('register'); setError(''); }}
          >
            Register
          </button>
        </div>

        {error && <div className="auth-error-banner">{error}</div>}

        <form onSubmit={handleSubmit} className="auth-form">
          {mode === 'register' && (
            <div className="form-group">
              <label htmlFor="auth-name">Full Name</label>
              <input
                id="auth-name"
                type="text"
                placeholder="Srikanth Yepalagunta"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
          )}

          <div className="form-group">
            <label htmlFor="auth-email">{mode === 'admin' ? 'Administrator Email' : 'Email Address'}</label>
            <input
              id="auth-email"
              type="email"
              placeholder={mode === 'admin' ? 'srikanthy12866@gmail.com' : 'user@example.com'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              placeholder={mode === 'register' ? 'Minimum 8 characters' : '••••••••'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={mode === 'register' ? 8 : undefined}
              required
            />
          </div>

          {mode === 'register' && (
            <div className="form-group">
              <label htmlFor="auth-confirm">Confirm Password</label>
              <input
                id="auth-confirm"
                type="password"
                placeholder="••••••••"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
          )}

          <button type="submit" className="auth-submit-btn" disabled={loading}>
            {loading
              ? 'Please wait…'
              : mode === 'admin'
              ? 'Login as Admin'
              : mode === 'register'
              ? 'Create Account'
              : 'Sign In'}
          </button>
        </form>

        <div className="auth-footer-note">
          Secured with JWT Role-Based Access Control &amp; Rotating Refresh Tokens
        </div>
      </div>
    </div>
  );
}
