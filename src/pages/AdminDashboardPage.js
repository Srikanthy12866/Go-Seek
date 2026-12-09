import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { DataPanel } from '../components/HardwareUI';
import { authStore } from '../services/authStore';
import './AdminDashboardPage.css';

const APP_API = process.env.REACT_APP_APP_API || 'https://go-seek-backend.onrender.com/api';
const AUTH_API = `${authStore.getAuthBaseUrl()}/api/auth`;

const fmtTime = (val) => {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleString();
  } catch {
    return String(val);
  }
};

export default function AdminDashboardPage({ currentUser, onOpenAdminAuth, onNavigateTickets, onNavigateChat }) {
  const isAuthenticated = authStore.isAuthenticated();
  const isAdmin = authStore.isAdmin();

  const [dashboard, setDashboard] = useState(null);
  const [authOverview, setAuthOverview] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyContactId, setBusyContactId] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);

  const claims = useMemo(() => authStore.decodeTokenClaims(), [currentUser]);

  const loadData = useCallback(async () => {
    if (!authStore.isAuthenticated() || !authStore.isAdmin()) return;
    setLoading(true);
    setError('');
    try {
      const [dashRes, authRes, contactsRes] = await Promise.all([
        authStore.authorizedFetch(`${APP_API}/admin/dashboard`, { method: 'GET' }),
        authStore.authorizedFetch(`${AUTH_API}/admin/overview`, { method: 'GET' }),
        authStore.authorizedFetch(`${APP_API}/contact`, { method: 'GET' }),
      ]);

      if (dashRes.status === 401) {
        authStore.clearAuth();
        setError('Session expired. Please sign in as Administrator again.');
        return;
      }

      if (dashRes.ok) setDashboard(await dashRes.json());
      if (authRes.ok) setAuthOverview(await authRes.json());
      if (contactsRes.ok) {
        const list = await contactsRes.json();
        setContacts(Array.isArray(list) ? list : []);
      }
    } catch (err) {
      setError(err.message || 'Unable to reach admin services.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && isAdmin) {
      loadData();
    }
  }, [isAuthenticated, isAdmin, loadData]);

  const handleTestEmail = async () => {
    setSendingEmail(true);
    setMessage('');
    setError('');
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/admin/notifications/test`, {
        method: 'POST',
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.delivered) {
        setMessage(`Test email delivered via ${body.provider} to ${body.recipients}.`);
      } else {
        setError(`Email not sent (provider=${body.provider || 'none'}, detail=${body.detail || 'unconfigured'}).`);
      }
    } catch (err) {
      setError(err.message || 'Test email failed.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleAcceptContact = async (c) => {
    setBusyContactId(c.id);
    setError('');
    setMessage('');
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/contact/${c.id}/accept`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to accept inquiry.');
      setContacts((prev) => prev.map((item) => (item.id === c.id ? { ...item, ...(data.contact || {}), status: 'ACCEPTED' } : item)));
      setMessage(
        data.userCreated
          ? `Accepted ${c.name} (${c.email}): new account created and credentials emailed.`
          : `Accepted ${c.name} (${c.email}): existing user notified without resending credentials.`
      );
      loadData();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyContactId(null);
    }
  };

  const handleRejectContact = async (c) => {
    if (!window.confirm(`Send a polite rejection email to ${c.email} and remove this inquiry?`)) return;
    setBusyContactId(c.id);
    setError('');
    setMessage('');
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/contact/${c.id}/reject`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to reject inquiry.');
      setContacts((prev) => prev.filter((item) => item.id !== c.id));
      setMessage(`Removed inquiry from ${c.name} (${c.email}) and sent polite rejection email.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyContactId(null);
    }
  };

  if (!isAuthenticated || !isAdmin) {
    return (
      <div className="admin-hub-page">
        <DataPanel title="Administrator Command Center" icon="lock">
          <div className="admin-hub-gate">
            <h3>Administrator Login Required</h3>
            <p>
              Sign in as an Administrator to inspect all access details, ecosystem applications, ticket analytics, registered users, contact inquiries, and Top Issue highlights.
            </p>
            <button type="button" className="tickets-btn primary" onClick={onOpenAdminAuth}>
              Login as Admin
            </button>
          </div>
        </DataPanel>
      </div>
    );
  }

  const summary = dashboard?.summary || {};
  const breakdowns = dashboard?.breakdowns || {};
  const systemHealth = dashboard?.systemHealth || {};
  const accessDetails = dashboard?.accessDetails || {};
  const applications = dashboard?.applications || [];
  const days = breakdowns.last7Days || [];
  const maxDay = Math.max(1, ...days.map((d) => Number(d.count || 0)));

  return (
    <div className="admin-hub-page">
      <div className="admin-hub-actions">
        <div>
          <h2>Admin Command Center &amp; Analytics</h2>
          <p className="admin-hub-sub">
            Signed in as <strong>{currentUser?.name}</strong> ({currentUser?.email}) · <code>ROLE_ADMIN</code>
          </p>
        </div>
        <div className="admin-hub-btn-row">
          <button type="button" className="tickets-btn secondary" onClick={onNavigateChat}>
            Encrypted Chat
          </button>
          <button type="button" className="tickets-btn secondary" onClick={onNavigateTickets}>
            Manage Tickets &amp; Highlights
          </button>
          <button type="button" className="tickets-btn primary" onClick={loadData} disabled={loading}>
            {loading ? 'Syncing…' : 'Refresh All'}
          </button>
        </div>
      </div>

      {error && <div className="tickets-banner error">{error}</div>}
      {message && <div className="tickets-banner success">{message}</div>}

      {/* KPI Cards */}
      <div className="admin-hub-kpis">
        <div className="hub-kpi">
          <span>TOTAL TICKETS</span>
          <strong>{summary.totalTickets ?? 0}</strong>
          <small>{summary.openTickets ?? 0} open · {summary.inProgressTickets ?? 0} in progress</small>
        </div>
        <div className="hub-kpi amber">
          <span>TOP ISSUES / NOTED</span>
          <strong>{summary.highlightedTickets ?? 0}</strong>
          <small>Highlighted for all users</small>
        </div>
        <div className="hub-kpi green">
          <span>RESOLUTION RATE</span>
          <strong>{summary.resolutionRate ?? 0}%</strong>
          <small>{(summary.resolvedTickets ?? 0) + (summary.closedTickets ?? 0)} resolved/closed</small>
        </div>
        <div className="hub-kpi blue">
          <span>REGISTERED USERS</span>
          <strong>{authOverview?.totalUsers ?? '—'}</strong>
          <small>{authOverview?.adminCount ?? 0} admins · {authOverview?.activeRefreshTokens ?? 0} active sessions</small>
        </div>
      </div>

      {/* Analytics Row */}
      <div className="admin-hub-grid">
        <DataPanel title="Ticket Volume (Last 7 Days)" icon="grid">
          <div className="hub-bars">
            {days.map((d) => (
              <div key={d.date} className="hub-bar-col">
                <span className="hub-bar-val">{d.count}</span>
                <div className="hub-bar-track">
                  <div className="hub-bar-fill" style={{ height: `${Math.max(8, Math.round(((d.count || 0) / maxDay) * 100))}%` }} />
                </div>
                <span className="hub-bar-day">{d.date.slice(5)}</span>
              </div>
            ))}
          </div>
        </DataPanel>

        <DataPanel title="Connected Applications & Health" icon="display">
          <div className="hub-apps-list">
            {applications.map((app) => (
              <div key={app.name} className="hub-app-row">
                <div>
                  <strong>{app.name}</strong>
                  <div className="hub-muted">{app.type}</div>
                </div>
                <div className="hub-app-right">
                  <span className="hub-pill">{app.status}</span>
                  <span className="hub-muted">{app.ticketCount} tickets</span>
                </div>
              </div>
            ))}
          </div>
          <div className="hub-health-footer">
            <span>
              Email: <strong>{systemHealth.emailConfigured ? `ACTIVE (${systemHealth.emailProvider})` : 'NOT CONFIGURED'}</strong>
            </span>
            <button type="button" className="tickets-btn secondary" onClick={handleTestEmail} disabled={sendingEmail}>
              {sendingEmail ? 'Sending…' : 'Send Test Email'}
            </button>
          </div>
        </DataPanel>
      </div>

      {/* Access Details & Registered Users */}
      <div className="admin-hub-grid">
        <DataPanel title="Administrator Access & Session Details" icon="lock">
          <div className="hub-kv-list">
            <div className="hub-kv"><span>Email</span><strong>{currentUser?.email}</strong></div>
            <div className="hub-kv"><span>Roles</span><code>{(accessDetails.roles || ['ROLE_ADMIN', 'ROLE_USER']).join(', ')}</code></div>
            <div className="hub-kv"><span>JWT Issuer</span><code>{claims?.iss || 'go-seek-auth'}</code></div>
            <div className="hub-kv"><span>JWT Audience</span><code>{claims?.aud || 'go-seek-ecosystem'}</code></div>
            <div className="hub-kv"><span>Expires At</span><span>{claims?.exp ? fmtTime(claims.exp * 1000) : '—'}</span></div>
            <div className="hub-kv"><span>Auth Endpoint</span><code>{authStore.getAuthBaseUrl()}</code></div>
            <div className="hub-kv"><span>Backend API</span><code>{APP_API}</code></div>
          </div>
          <div className="hub-perms">
            {(accessDetails.permissions || []).map((p) => (
              <span key={p} className="hub-perm-chip">{p}</span>
            ))}
          </div>
        </DataPanel>

        <DataPanel title={`Registered Users (${authOverview?.totalUsers ?? 0})`} icon="globe">
          {!authOverview ? (
            <div className="hub-muted">Auth service admin overview unavailable.</div>
          ) : (
            <div className="hub-users-list">
              {(authOverview.users || []).map((u) => (
                <div key={u.id || u.email} className="hub-user-row">
                  <div>
                    <strong>{u.name}</strong>
                    <div className="hub-muted">{u.email}</div>
                  </div>
                  <span className={`hub-role-badge ${u.role === 'ADMIN' ? 'admin' : ''}`}>{u.role}</span>
                </div>
              ))}
            </div>
          )}
        </DataPanel>
      </div>

      {/* Contact Inquiries with Add / Remove Actions */}
      <DataPanel title={`Recent Contact Inquiries (${contacts.length})`} icon="display">
        {contacts.length === 0 ? (
          <div className="hub-muted">No contact inquiries recorded yet.</div>
        ) : (
          <div className="hub-contacts-list">
            {contacts.slice(0, 15).map((c) => {
              const isAccepted = (c.status || 'PENDING').toUpperCase() === 'ACCEPTED';
              return (
                <div key={c.id} className="hub-contact-card">
                  <div className="hub-contact-top">
                    <div>
                      <strong>{c.subject || 'Portfolio Inquiry'}</strong>{' '}
                      <span className={`hub-role-badge ${isAccepted ? 'admin' : ''}`}>
                        {(c.status || 'PENDING').toUpperCase()}
                      </span>
                    </div>
                    <span className="hub-muted">{fmtTime(c.createdAt)}</span>
                  </div>
                  <div className="hub-muted">{c.name} ({c.email})</div>
                  <p>{c.message}</p>
                  <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px', flexWrap: 'wrap' }}>
                    {isAccepted && onNavigateChat && (
                      <button type="button" className="tickets-btn secondary" onClick={onNavigateChat}>
                        Open Encrypted Chat
                      </button>
                    )}
                    <button
                      type="button"
                      className="tickets-btn admin-accent"
                      disabled={busyContactId === c.id || isAccepted}
                      onClick={() => handleAcceptContact(c)}
                    >
                      {busyContactId === c.id ? 'Processing…' : isAccepted ? 'Added / Accepted' : 'Add (Accept)'}
                    </button>
                    <button
                      type="button"
                      className="tickets-btn secondary"
                      style={{ color: '#f87171', borderColor: 'rgba(248, 113, 113, 0.45)' }}
                      disabled={busyContactId === c.id}
                      onClick={() => handleRejectContact(c)}
                    >
                      Remove (Reject)
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DataPanel>
    </div>
  );
}
