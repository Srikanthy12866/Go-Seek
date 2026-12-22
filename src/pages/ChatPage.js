import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DataPanel } from '../components/HardwareUI';
import { authStore } from '../services/authStore';
import { getActiveBackendApi } from '../services/serviceUrls';
import './ChatPage.css';

const APP_API = getActiveBackendApi();

/**
 * Formats a message timestamp into a localized date-time string.
 * @param {string|number|Date} val - Timestamp value to format.
 * @returns {string}
 */
const fmtTime = (val) => {
  if (!val) return '';
  try {
    return new Date(val).toLocaleString();
  } catch {
    return String(val);
  }
};

/**
 * Encrypted direct chat page supporting both client conversations and multi-thread admin inbox management.
 * @param {object} props - Component props including currentUser, onOpenAuth, and onOpenAdminAuth.
 */
export default function ChatPage({ currentUser, onOpenAuth, onOpenAdminAuth }) {
  const isAuthenticated = authStore.isAuthenticated();
  const canUseAdminChat = authStore.hasAssetAccess('asset:chat:admin');
  const canUseClientChat = authStore.hasAssetAccess('asset:chat:client');
  const [chatMode, setChatMode] = useState(canUseAdminChat ? 'admin' : 'client');
  const isAdmin = canUseAdminChat && (!canUseClientChat || chatMode === 'admin');

  useEffect(() => {
    if (canUseAdminChat && !canUseClientChat) setChatMode('admin');
    else if (!canUseAdminChat && canUseClientChat) setChatMode('client');
  }, [canUseAdminChat, canUseClientChat]);

  const [threads, setThreads] = useState([]);
  const [activeThread, setActiveThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [showCipher, setShowCipher] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const endRef = useRef(null);

  const loadUserChat = useCallback(async (silent = false) => {
    if (!authStore.isAuthenticated()) return;
    if (!silent) setLoading(true);
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/chat/my`, { method: 'GET' });
      if (res.status === 401) {
        authStore.clearAuth();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setActiveThread(data.thread || null);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
      }
    } catch {
      if (!silent) setError('Unable to load encrypted chat.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadThreadMessages = async (threadId, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/chat/admin/threads/${threadId}/messages`, {
        method: 'GET',
      });
      if (res.ok) {
        const data = await res.json();
        setActiveThread(data.thread || null);
        setMessages(Array.isArray(data.messages) ? data.messages : []);
        setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, unreadByAdmin: 0 } : t)));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const loadAdminThreads = useCallback(async (silent = false) => {
    if (!authStore.isAuthenticated() || !authStore.isAdmin()) return;
    if (!silent) setLoading(true);
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/chat/admin/threads`, { method: 'GET' });
      if (res.ok) {
        const list = await res.json();
        const safe = Array.isArray(list) ? list : [];
        setThreads(safe);
        if (!activeThread && safe.length > 0) {
          await loadThreadMessages(safe[0].id, true);
        }
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [activeThread]);

  useEffect(() => {
    if (!isAuthenticated) {
      setThreads([]);
      setActiveThread(null);
      setMessages([]);
      return undefined;
    }

    if (isAdmin) {
      loadAdminThreads();
    } else {
      loadUserChat();
    }

    const timer = setInterval(() => {
      if (isAdmin) {
        loadAdminThreads(true);
        if (activeThread?.id) loadThreadMessages(activeThread.id, true);
      } else {
        loadUserChat(true);
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [isAuthenticated, isAdmin, currentUser, activeThread?.id, loadAdminThreads, loadUserChat]);

  const handleStartThread = async (e) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setError('');
    try {
      const res = await authStore.authorizedFetch(`${APP_API}/chat/admin/threads/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: newEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Could not open thread.');
      setActiveThread(data.thread);
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setNewEmail('');
      loadAdminThreads(true);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    if (isAdmin && !activeThread?.id) return;

    setSending(true);
    setError('');
    setNotice('');
    try {
      const url = isAdmin
        ? `${APP_API}/chat/admin/threads/${activeThread.id}/messages`
        : `${APP_API}/chat/my/messages`;
      const res = await authStore.authorizedFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: draft.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to send message.');

      if (data.message) setMessages((prev) => [...prev, data.message]);
      if (data.thread) setActiveThread(data.thread);
      setDraft('');
      setNotice('Encrypted message sent & notifications dispatched to both parties.');
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="goseek-chat-page">
        <DataPanel title="Encrypted Direct Chat" icon="lock">
          <div className="tickets-auth-gate">
            <h3>Sign in to start an encrypted chat</h3>
            <p>
              Messages are encrypted with AES-256-GCM using a per-user key derived from{' '}
              <code>SHA-256(userId + createdAt)</code>, and notifications are sent to both parties.
            </p>
            <div className="tickets-gate-actions">
              <button type="button" className="tickets-btn primary" onClick={onOpenAuth}>
                Sign In / Register
              </button>
              <button type="button" className="tickets-btn admin-accent" onClick={onOpenAdminAuth}>
                Login as Admin
              </button>
            </div>
          </div>
        </DataPanel>
      </div>
    );
  }

  return (
    <div className="goseek-chat-page">
      {canUseAdminChat && canUseClientChat && (
        <div className="tickets-scope-toggle" role="group" aria-label="Chat mode">
          <button
            type="button"
            className={`tickets-scope-btn ${chatMode === 'admin' ? 'active' : ''}`}
            onClick={() => {
              setChatMode('admin');
              setActiveThread(null);
              setMessages([]);
            }}
          >
            Admin Inbox (All Users)
          </button>
          <button
            type="button"
            className={`tickets-scope-btn ${chatMode === 'client' ? 'active' : ''}`}
            onClick={() => {
              setChatMode('client');
              setActiveThread(null);
              setMessages([]);
            }}
          >
            Client Direct Chat
          </button>
        </div>
      )}
      {error && <div className="tickets-banner error">{error}</div>}
      {notice && <div className="tickets-banner success">{notice}</div>}

      <div className={`goseek-chat-layout ${isAdmin ? 'with-sidebar' : ''}`}>
        {isAdmin && (
          <DataPanel title={`Conversations (${threads.length})`} icon="globe">
            <form onSubmit={handleStartThread} className="goseek-chat-start-form">
              <input
                type="email"
                className="tickets-filter-control"
                placeholder="Start chat by email…"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                required
              />
              <button type="submit" className="tickets-btn primary">+</button>
            </form>
            <div className="goseek-thread-list">
              {threads.length === 0 ? (
                <div className="hub-muted">No conversations yet.</div>
              ) : (
                threads.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`goseek-thread-btn ${activeThread?.id === t.id ? 'active' : ''}`}
                    onClick={() => loadThreadMessages(t.id)}
                  >
                    <div className="goseek-thread-top">
                      <strong>{t.participantName || t.participantEmail}</strong>
                      {t.unreadByAdmin > 0 && <span className="goseek-unread-pill">{t.unreadByAdmin}</span>}
                    </div>
                    <small>{t.participantEmail}</small>
                    <small>Key FP: <code>{t.keyFingerprint || '—'}</code></small>
                  </button>
                ))
              )}
            </div>
          </DataPanel>
        )}

        <DataPanel
          title={
            isAdmin
              ? activeThread
                ? `Encrypted Chat — ${activeThread.participantName} (${activeThread.participantEmail})`
                : 'Encrypted Admin Chat'
              : 'Encrypted Direct Chat with Srikanth (Admin)'
          }
          icon="lock"
        >
          <div className="goseek-chat-enc-bar">
            <span className="goseek-enc-badge">
              AES-256-GCM · Key = SHA-256(userId + createdAt)
              {activeThread?.keyFingerprint ? ` · FP ${activeThread.keyFingerprint}` : ''}
            </span>
            <div className="goseek-chat-bar-actions">
              <button
                type="button"
                className="tickets-btn secondary"
                onClick={() => setShowCipher((s) => !s)}
              >
                {showCipher ? 'Hide Cipher' : 'Inspect Cipher'}
              </button>
              <button
                type="button"
                className="tickets-btn secondary"
                onClick={() => (isAdmin && activeThread ? loadThreadMessages(activeThread.id) : loadUserChat())}
                disabled={loading}
              >
                {loading ? 'Syncing…' : 'Refresh'}
              </button>
            </div>
          </div>

          <div className="goseek-chat-feed">
            {messages.length === 0 ? (
              <div className="goseek-chat-empty">
                No messages yet. Every message is encrypted with <code>SHA-256(userId + createdAt)</code> and notifies both parties.
              </div>
            ) : (
              messages.map((m) => {
                const isMine = isAdmin ? m.senderRole === 'ADMIN' : m.senderRole !== 'ADMIN';
                return (
                  <div key={m.id} className={`goseek-bubble-row ${isMine ? 'mine' : 'theirs'}`}>
                    <div className={`goseek-bubble ${isMine ? 'mine' : 'theirs'}`}>
                      <div className="goseek-bubble-meta">
                        <span>{m.senderName || m.senderEmail} ({m.senderRole})</span>
                        <span>{fmtTime(m.createdAt)}</span>
                      </div>
                      <div className="goseek-bubble-body">{m.content}</div>
                      {showCipher && m.encryptedPreview && (
                        <div className="goseek-cipher-preview">
                          Ciphertext: <code>{m.encryptedPreview}</code>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={handleSend} className="goseek-chat-composer">
            <input
              type="text"
              className="tickets-filter-control"
              placeholder={isAdmin && !activeThread ? 'Select or start a thread…' : 'Write an encrypted message…'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={sending || (isAdmin && !activeThread)}
              maxLength={4000}
            />
            <button
              type="submit"
              className="tickets-btn primary"
              disabled={sending || !draft.trim() || (isAdmin && !activeThread)}
            >
              {sending ? 'Sending…' : 'Send Encrypted'}
            </button>
          </form>
        </DataPanel>
      </div>
    </div>
  );
}
