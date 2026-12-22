import React, { useState, useEffect } from 'react';
import { authStore } from '../services/authStore';
import { getActiveBackendApi } from '../services/serviceUrls';
import './TicketModal.css';

const APP_API = getActiveBackendApi();

/**
 * Modal form for submitting support/bug tickets with optional attached hardware diagnostics.
 * @param {{ isOpen: boolean, onClose: Function, currentUser?: Object, hardwareSnapshot?: Object, onViewTickets?: Function }} props
 */
export default function TicketModal({ isOpen, onClose, currentUser, hardwareSnapshot, onViewTickets }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [name, setName] = useState(currentUser?.name || '');
  const [priority, setPriority] = useState('MEDIUM');
  const [attachDiagnostics, setAttachDiagnostics] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [submittedTicket, setSubmittedTicket] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(() => authStore.isAuthenticated());

  useEffect(() => {
    if (currentUser?.email) setEmail(currentUser.email);
    if (currentUser?.name) setName(currentUser.name);
  }, [currentUser, isOpen]);

  useEffect(() => {
    return authStore.subscribe(({ isAuthenticated: authed, user }) => {
      setIsAuthenticated(authed);
      if (user?.email) setEmail(user.email);
      if (user?.name) setName(user.name);
    });
  }, []);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!title.trim()) {
      setError('Please provide an issue title.');
      return;
    }
    if (!description.trim()) {
      setError('Please describe the issue.');
      return;
    }
    if (!email.trim()) {
      setError('Please provide your email address.');
      return;
    }

    setLoading(true);

    let systemInfo = '';
    if (attachDiagnostics && hardwareSnapshot) {
      try {
        systemInfo = JSON.stringify({
          runtime: hardwareSnapshot.runtime || 'browser',
          os: hardwareSnapshot.operatingSystem,
          browser: hardwareSnapshot.browser,
          screen: hardwareSnapshot.screen,
          cpu: hardwareSnapshot.cpu?.logicalCores ? `${hardwareSnapshot.cpu.logicalCores} cores` : hardwareSnapshot.cpuThreads,
          memory: hardwareSnapshot.memory?.totalBytes || hardwareSnapshot.memory,
          battery: hardwareSnapshot.battery,
          capturedAt: hardwareSnapshot.updatedAt,
        }, null, 2);
      } catch (err) {
        systemInfo = 'Could not serialize telemetry context.';
      }
    }

    const payload = {
      appSource: 'Go-Seek',
      title: title.trim(),
      description: description.trim(),
      userEmail: email.trim(),
      userName: name.trim() || 'Go-Seek User',
      priority,
      systemInfo,
    };

    try {
      const response = isAuthenticated
        ? await authStore.authorizedFetch(`${APP_API}/tickets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch(`${APP_API}/tickets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(payload),
          });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Failed to submit issue ticket.');
      }

      setSubmittedTicket(data);
    } catch (err) {
      setError(err.message || 'Could not connect to support service. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setSubmittedTicket(null);
    setTitle('');
    setDescription('');
    onClose();
  };

  return (
    <div className="ticket-overlay" onClick={onClose}>
      <div className="ticket-dialog" onClick={(e) => e.stopPropagation()}>
        <button className="ticket-close-btn" onClick={onClose} aria-label="Close">✕</button>

        {submittedTicket ? (
          <div className="ticket-success-view">
            <div className="success-icon-badge">✓</div>
            <h2>Ticket Submitted Successfully!</h2>
            <p className="ticket-ref-text">
              Ticket ID: <strong>{submittedTicket.ticketCode}</strong>
            </p>
            <p className="success-desc">
              Your issue report has been logged successfully and our support engineering team has been notified.
            </p>
            <div className="ticket-summary-box">
              <div><span>Title:</span> {submittedTicket.title}</div>
              <div><span>Priority:</span> {submittedTicket.priority}</div>
              <div><span>Reported by:</span> {submittedTicket.userEmail}</div>
            </div>
            <div style={{ display: 'flex', gap: '10px', width: '100%' }}>
              {onViewTickets && (
                <button
                  type="button"
                  className="ticket-submit-btn"
                  style={{ flex: 1, background: '#2563eb' }}
                  onClick={() => {
                    handleReset();
                    onViewTickets();
                  }}
                >
                  View Tickets
                </button>
              )}
              <button type="button" className="ticket-submit-btn" style={{ flex: 1 }} onClick={handleReset}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="ticket-header">
              <div className="ticket-badge">GO-SEEK ISSUE DESK</div>
              <h2>Report an Issue or Bug</h2>
              <p className="ticket-subtitle">
                Found a telemetry anomaly or hardware readout issue? Submit a ticket and our development team will inspect it.
              </p>
            </div>

            <div
              className="ticket-token-container"
              style={{
                background: isAuthenticated ? 'rgba(16, 185, 129, 0.08)' : 'rgba(255, 255, 255, 0.04)',
                border: isAuthenticated ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '8px',
                padding: '10px 14px',
                marginBottom: '16px',
                fontSize: '12px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              {isAuthenticated && currentUser ? (
                <>
                  <span style={{ color: '#10b981', fontWeight: 600 }}>
                    ● Verified Session: {currentUser.email}
                  </span>
                  <span style={{ color: '#94a3b8', fontSize: '11px', fontWeight: 700 }}>
                    {currentUser.role || 'USER'}
                  </span>
                </>
              ) : (
                <span style={{ color: '#94a3b8', fontSize: '11px' }}>
                  Submitting as Guest. Sign in from the sidebar to bind tickets to your account and track them in the Tickets tab.
                </span>
              )}
            </div>

            {error && <div className="ticket-error-banner">{error}</div>}

            <form onSubmit={handleSubmit} className="ticket-form">
              <div className="form-row">
                <div className="form-group flex-1">
                  <label htmlFor="ticket-title">Issue Summary *</label>
                  <input
                    id="ticket-title"
                    type="text"
                    placeholder="e.g. CPU clocks not updating on Ubuntu 24.04"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group priority-group">
                  <label htmlFor="ticket-priority">Priority</label>
                  <select
                    id="ticket-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="ticket-desc">Detailed Description *</label>
                <textarea
                  id="ticket-desc"
                  rows={4}
                  placeholder="Describe what occurred, your OS environment, or unexpected behavior..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                />
              </div>

              <div className="form-row">
                <div className="form-group flex-1">
                  <label htmlFor="ticket-name">Your Name</label>
                  <input
                    id="ticket-name"
                    type="text"
                    placeholder="Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>
                <div className="form-group flex-1">
                  <label htmlFor="ticket-email">Your Email *</label>
                  <input
                    id="ticket-email"
                    type="email"
                    placeholder="user@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    readOnly={isAuthenticated && Boolean(currentUser?.email)}
                    required
                  />
                </div>
              </div>

              {hardwareSnapshot && (
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={attachDiagnostics}
                    onChange={(e) => setAttachDiagnostics(e.target.checked)}
                  />
                  <span>Attach local hardware &amp; browser telemetry snapshot for faster diagnosis</span>
                </label>
              )}

              <button type="submit" className="ticket-submit-btn" disabled={loading}>
                {loading ? 'Submitting & Dispatching Alert…' : 'Submit Issue Ticket'}
              </button>
            </form>

            <div className="ticket-footer-note">
              Sends an instant notification alert to <strong>srikanthy12866@gmail.com</strong>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
