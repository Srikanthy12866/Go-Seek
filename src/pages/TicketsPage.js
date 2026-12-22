import React, { useState, useEffect, useCallback } from 'react';
import { DataPanel } from '../components/HardwareUI';
import { authStore } from '../services/authStore';
import { getActiveBackendApi } from '../services/serviceUrls';
import './TicketsPage.css';

const APP_API = getActiveBackendApi();

/**
 * Issue ticketing page displaying admin-pinned Top Issues, user-raised tickets, and admin status/highlight management controls.
 * @param {object} props - Component props including currentUser and modal trigger callbacks.
 */
export default function TicketsPage({ currentUser, onOpenAuth, onOpenAdminAuth, onOpenTicket }) {
  const isAuthenticated = authStore.isAuthenticated();
  const isAdmin = authStore.isAdmin();

  const [viewScope, setViewScope] = useState(isAdmin ? 'all' : 'my');
  const [filterSource, setFilterSource] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [tickets, setTickets] = useState([]);
  const [highlightedTickets, setHighlightedTickets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [statusDrafts, setStatusDrafts] = useState({});
  const [highlightDrafts, setHighlightDrafts] = useState({});
  const [versionDrafts, setVersionDrafts] = useState({});
  const [updatingId, setUpdatingId] = useState(null);

  useEffect(() => {
    setViewScope(isAdmin ? 'all' : 'my');
  }, [isAdmin]);

  const fetchHighlighted = useCallback(async () => {
    try {
      const res = await fetch(`${APP_API}/tickets/highlighted?source=Go-Seek`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        setHighlightedTickets(Array.isArray(data) ? data : []);
      }
    } catch {
      // Keep UI functional offline
    }
  }, []);

  useEffect(() => {
    fetchHighlighted();
  }, [fetchHighlighted]);

  const fetchTickets = useCallback(async () => {
    if (!authStore.isAuthenticated()) {
      setTickets([]);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const effectiveScope = authStore.isAdmin() && viewScope === 'all' ? 'all' : 'my';
      const endpoint =
        effectiveScope === 'all'
          ? `${APP_API}/tickets/admin/all`
          : `${APP_API}/tickets/my`;

      const params = new URLSearchParams();
      if (filterSource) params.set('source', filterSource);
      if (filterStatus) params.set('status', filterStatus);
      if (effectiveScope === 'all' && searchQuery.trim()) {
        params.set('email', searchQuery.trim());
      }

      const url = params.toString() ? `${endpoint}?${params.toString()}` : endpoint;
      const res = await authStore.authorizedFetch(url, { method: 'GET' });

      if (res.status === 401) {
        authStore.clearAuth();
        setTickets([]);
        setError('Your session expired. Please sign in again.');
        return;
      }
      if (res.status === 403) {
        setError('Access denied. Administrator role is required to view all tickets.');
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || body.error || 'Failed to load tickets.');
      }

      const data = await res.json();
      const list = Array.isArray(data) ? data : [];
      setTickets(list);

      const drafts = {};
      const hDrafts = {};
      const vDrafts = {};
      list.forEach((t) => {
        drafts[t.id] = t.status || 'OPEN';
        hDrafts[t.id] = t.highlightLabel || 'TOP_ISSUE';
        vDrafts[t.id] = t.resolvedVersion || '';
      });
      setStatusDrafts(drafts);
      setHighlightDrafts(hDrafts);
      setVersionDrafts(vDrafts);
    } catch (err) {
      setError(err.message || 'Could not reach ticketing service.');
    } finally {
      setLoading(false);
    }
  }, [viewScope, filterSource, filterStatus, searchQuery]);

  useEffect(() => {
    if (isAuthenticated) {
      fetchTickets();
    } else {
      setTickets([]);
    }
  }, [isAuthenticated, currentUser, fetchTickets]);

  const handleStatusUpdate = async (ticketId) => {
    if (!authStore.isAdmin()) return;
    const nextStatus = statusDrafts[ticketId];
    if (!nextStatus) return;

    setUpdatingId(ticketId);
    setError('');
    setStatusMessage('');
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/tickets/${ticketId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: nextStatus,
          resolvedVersion: versionDrafts[ticketId] ?? '',
        }),
      });

      const updated = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(updated.message || updated.error || 'Failed to update ticket status.');
      }

      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticketId
            ? { ...t, status: updated.status, resolvedVersion: updated.resolvedVersion }
            : t
        )
      );
      setStatusMessage(`Ticket ${updated.ticketCode || ticketId} updated to ${updated.status}.`);
      fetchHighlighted();
    } catch (err) {
      setError(err.message || 'Could not update ticket status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleToggleHighlight = async (ticket, nextHighlighted, labelOverride) => {
    if (!authStore.isAdmin()) return;
    const label = labelOverride || highlightDrafts[ticket.id] || ticket.highlightLabel || 'TOP_ISSUE';
    setUpdatingId(ticket.id);
    setError('');
    setStatusMessage('');
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/tickets/${ticket.id}/highlight`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          highlighted: nextHighlighted,
          highlightLabel: label,
          resolvedVersion: versionDrafts[ticket.id] ?? ticket.resolvedVersion ?? '',
        }),
      });
      const updated = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(updated.message || updated.error || 'Failed to update ticket highlight.');
      }

      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? {
                ...t,
                highlighted: updated.highlighted,
                highlightLabel: updated.highlightLabel,
                highlightedAt: updated.highlightedAt,
                resolvedVersion: updated.resolvedVersion,
              }
            : t
        )
      );
      setStatusMessage(
        updated.highlighted
          ? `Pinned ${updated.ticketCode} for all users as ${updated.highlightLabel === 'TOP_NOTED' ? 'TOP NOTED' : 'TOP ISSUE'}.`
          : `Removed highlight from ${updated.ticketCode}.`
      );
      fetchHighlighted();
    } catch (err) {
      setError(err.message || 'Could not update ticket highlight.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="tickets-page">
      {/* Publicly Visible Go-Seek Top Issues / Top Noted Section for ALL Users */}
      {highlightedTickets.length > 0 && (
        <DataPanel title="Go-Seek — Top Issues & Top Noted (Pinned by Admin)" icon="display">
          <div className="highlighted-list">
            {highlightedTickets.map((item) => {
              const isNoted = item.highlightLabel === 'TOP_NOTED';
              return (
                <article
                  key={item.id || item.ticketCode}
                  className={`ticket-card ticket-card-highlighted ${isNoted ? 'is-noted' : 'is-issue'}`}
                >
                  <div className="ticket-card-top">
                    <div className="ticket-card-badges">
                      <span className={`ticket-highlight-pill ${isNoted ? 'noted' : 'issue'}`}>
                        {isNoted ? '★ TOP NOTED' : '★ TOP ISSUE'}
                      </span>
                      <span className="ticket-badge-code">{item.ticketCode}</span>
                      <span className="ticket-badge-source">{item.appSource || 'Go-Seek'}</span>
                      <span className={`ticket-badge-priority priority-${(item.priority || 'MEDIUM').toLowerCase()}`}>
                        {item.priority || 'MEDIUM'}
                      </span>
                    </div>
                    <span className={`ticket-badge-status status-${(item.status || 'OPEN').toLowerCase()}`}>
                      {item.status || 'OPEN'}
                    </span>
                  </div>
                  <h4 className="ticket-card-title">{item.title}</h4>
                  <p className="ticket-card-desc">{item.description}</p>
                  <div className="ticket-card-meta">
                    {item.resolvedVersion ? (
                      <span className="ticket-highlight-pill noted">Resolved in {item.resolvedVersion}</span>
                    ) : (
                      <span>Status: {item.status || 'OPEN'}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </DataPanel>
      )}

      <DataPanel
        title={isAdmin && viewScope === 'all' ? 'All Tickets (Administrator Console)' : 'My Raised Tickets'}
        icon="lock"
      >
        {!isAuthenticated ? (
          <div className="tickets-auth-gate">
            <h3>Sign in to view your tickets</h3>
            <p>
              Ticket records are secured with JWT role-based access control. Sign in with your account to track tickets you raised, or login as Administrator to view all tickets, analytics, and highlight Top Issues.
            </p>
            <div className="tickets-gate-actions">
              <button type="button" className="tickets-btn primary" onClick={onOpenAuth}>
                Sign In / Register
              </button>
              <button
                type="button"
                className="tickets-btn admin-accent"
                onClick={onOpenAdminAuth || onOpenAuth}
              >
                Login as Admin
              </button>
              <button type="button" className="tickets-btn secondary" onClick={onOpenTicket}>
                Report New Issue
              </button>
            </div>
          </div>
        ) : (
          <div className="tickets-workspace">
            <div className="tickets-toolbar">
              <div className="tickets-toolbar-left">
                {isAdmin && (
                  <div className="tickets-scope-toggle" role="group" aria-label="Ticket view scope">
                    <button
                      type="button"
                      className={`tickets-scope-btn ${viewScope === 'all' ? 'active' : ''}`}
                      onClick={() => setViewScope('all')}
                    >
                      All Tickets (Admin)
                    </button>
                    <button
                      type="button"
                      className={`tickets-scope-btn ${viewScope === 'my' ? 'active' : ''}`}
                      onClick={() => setViewScope('my')}
                    >
                      My Tickets
                    </button>
                  </div>
                )}

                <select
                  className="tickets-filter-control"
                  value={filterSource}
                  onChange={(e) => setFilterSource(e.target.value)}
                  aria-label="Filter by source"
                >
                  <option value="">All Sources</option>
                  <option value="Go-Seek">Go-Seek</option>
                  <option value="Portfolio">Portfolio</option>
                </select>

                <select
                  className="tickets-filter-control"
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  aria-label="Filter by status"
                >
                  <option value="">All Statuses</option>
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>

                {isAdmin && viewScope === 'all' && (
                  <input
                    type="search"
                    className="tickets-filter-control tickets-search-input"
                    placeholder="Filter by email, code, or title…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                )}
              </div>

              <div className="tickets-toolbar-right">
                <button type="button" className="tickets-btn secondary" onClick={fetchTickets} disabled={loading}>
                  {loading ? 'Refreshing…' : 'Refresh'}
                </button>
                <button type="button" className="tickets-btn primary" onClick={onOpenTicket}>
                  + New Ticket
                </button>
              </div>
            </div>

            {error && <div className="tickets-banner error">{error}</div>}
            {statusMessage && <div className="tickets-banner success">{statusMessage}</div>}

            {loading ? (
              <div className="tickets-empty">Loading tickets…</div>
            ) : tickets.length === 0 ? (
              <div className="tickets-empty">
                {isAdmin && viewScope === 'all'
                  ? 'No tickets match your current filters.'
                  : `No tickets found for ${currentUser?.email || 'your account'}. Click "+ New Ticket" to report an issue.`}
              </div>
            ) : (
              <div className="tickets-list">
                {tickets.map((ticket) => (
                  <article
                    key={ticket.id}
                    className={`ticket-card ${ticket.highlighted ? 'ticket-card-highlighted is-issue' : ''}`}
                  >
                    <div className="ticket-card-top">
                      <div className="ticket-card-badges">
                        <span className="ticket-badge-code">{ticket.ticketCode}</span>
                        <span className="ticket-badge-source">{ticket.appSource || 'Go-Seek'}</span>
                        <span className={`ticket-badge-priority priority-${(ticket.priority || 'MEDIUM').toLowerCase()}`}>
                          {ticket.priority || 'MEDIUM'}
                        </span>
                        {ticket.highlighted && (
                          <span
                            className={`ticket-highlight-pill ${
                              ticket.highlightLabel === 'TOP_NOTED' ? 'noted' : 'issue'
                            }`}
                          >
                            {ticket.highlightLabel === 'TOP_NOTED' ? '★ TOP NOTED' : '★ TOP ISSUE'}
                          </span>
                        )}
                        {ticket.resolvedVersion && (
                          <span className="ticket-highlight-pill noted">
                            Resolved in {ticket.resolvedVersion}
                          </span>
                        )}
                      </div>
                      <span className={`ticket-badge-status status-${(ticket.status || 'OPEN').toLowerCase()}`}>
                        {ticket.status || 'OPEN'}
                      </span>
                    </div>

                    <h4 className="ticket-card-title">{ticket.title}</h4>
                    <p className="ticket-card-desc">{ticket.description}</p>

                    <div className="ticket-card-footer">
                      <div className="ticket-card-meta">
                        <span>{ticket.userName || 'User'} ({ticket.userEmail})</span>
                        {ticket.createdAt && (
                          <span>{new Date(ticket.createdAt).toLocaleString()}</span>
                        )}
                      </div>

                      {isAdmin && (
                        <div className="ticket-admin-controls">
                          <select
                            className="tickets-filter-control"
                            value={highlightDrafts[ticket.id] || ticket.highlightLabel || 'TOP_ISSUE'}
                            onChange={(e) => {
                              const nextLabel = e.target.value;
                              setHighlightDrafts({ ...highlightDrafts, [ticket.id]: nextLabel });
                              if (ticket.highlighted) {
                                handleToggleHighlight(ticket, true, nextLabel);
                              }
                            }}
                            aria-label={`Highlight label for ${ticket.ticketCode}`}
                          >
                            <option value="TOP_ISSUE">Top Issue</option>
                            <option value="TOP_NOTED">Top Noted</option>
                          </select>
                          <button
                            type="button"
                            className={`tickets-btn ${ticket.highlighted ? 'highlight-active' : 'secondary'}`}
                            disabled={updatingId === ticket.id}
                            onClick={() => handleToggleHighlight(ticket, !ticket.highlighted)}
                          >
                            {ticket.highlighted ? '★ Unhighlight' : '☆ Highlight'}
                          </button>

                          <input
                            type="text"
                            className="tickets-filter-control"
                            style={{ width: '115px' }}
                            placeholder="Resolved ver"
                            value={versionDrafts[ticket.id] ?? ticket.resolvedVersion ?? ''}
                            onChange={(e) =>
                              setVersionDrafts({ ...versionDrafts, [ticket.id]: e.target.value })
                            }
                            aria-label={`Resolved version for ${ticket.ticketCode}`}
                          />
                          <select
                            className="tickets-filter-control"
                            value={statusDrafts[ticket.id] || ticket.status || 'OPEN'}
                            onChange={(e) =>
                              setStatusDrafts({ ...statusDrafts, [ticket.id]: e.target.value })
                            }
                            aria-label={`Status for ${ticket.ticketCode}`}
                          >
                            <option value="OPEN">OPEN</option>
                            <option value="IN_PROGRESS">IN_PROGRESS</option>
                            <option value="RESOLVED">RESOLVED</option>
                            <option value="CLOSED">CLOSED</option>
                          </select>
                          <button
                            type="button"
                            className="tickets-btn primary"
                            disabled={
                              updatingId === ticket.id ||
                              ((statusDrafts[ticket.id] || ticket.status) === ticket.status &&
                                (versionDrafts[ticket.id] ?? ticket.resolvedVersion ?? '') ===
                                  (ticket.resolvedVersion ?? ''))
                            }
                            onClick={() => handleStatusUpdate(ticket.id)}
                          >
                            {updatingId === ticket.id ? 'Saving…' : 'Update'}
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </DataPanel>
    </div>
  );
}
