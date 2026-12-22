import { useState, useEffect, useRef } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { HardwareProvider, useHardware } from './context/HardwareContext';
import { Icon } from './components/HardwareUI';
import OverviewPage from './pages/OverviewPage';
import ComputePage from './pages/ComputePage';
import ApplicationsPage from './pages/ApplicationsPage';
import MemoryPage from './pages/MemoryPage';
import BoardPage from './pages/BoardPage';
import DisplayPage from './pages/DisplayPage';
import StoragePage from './pages/StoragePage';
import ConnectivityPage from './pages/ConnectivityPage';
import DevicesPage from './pages/DevicesPage';
import EnvironmentPage from './pages/EnvironmentPage';
import TelemetryPage from './pages/TelemetryPage';
import ProcessesPage from './pages/ProcessesPage';
import HealthAlertsPage from './pages/HealthAlertsPage';
import ReportsComparePage from './pages/ReportsComparePage';
import IntelligencePluginsPage from './pages/IntelligencePluginsPage';
import TicketsPage from './pages/TicketsPage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import ChatPage from './pages/ChatPage';
import { searchParameters } from './lib/searchParameters';
import { applyAccessibilityClasses, loadAccessibilityPrefs, saveAccessibilityPrefs } from './lib/accessibility';
import AuthModal from './components/AuthModal';
import TicketModal from './components/TicketModal';
import ReportExportModal from './components/ReportExportModal';
import ShortcutsModal from './components/ShortcutsModal';
import { authStore } from './services/authStore';
import './App.css';

// IEEE-structured hardware taxonomy navigation groups
const hardwareMenuGroups = [
  {
    title: 'SYSTEM OVERVIEW',
    items: [
      { id: 'overview', label: 'Overview', icon: 'grid' },
    ],
  },
  {
    title: 'SILICON & ARCHITECTURE',
    items: [
      { id: 'compute', label: 'Compute & graphics', icon: 'chip' },
      { id: 'memory', label: 'Memory', icon: 'chip' },
      { id: 'board', label: 'Board & BIOS', icon: 'display' },
      { id: 'display', label: 'Display', icon: 'display' },
    ],
  },
  {
    title: 'I/O & SUBSYSTEMS',
    items: [
      { id: 'storage', label: 'Storage', icon: 'chip', desktopOnly: true },
      { id: 'connectivity', label: 'Connectivity', icon: 'wifi' },
      { id: 'devices', label: 'Devices & power', icon: 'display', desktopOnly: true },
      { id: 'applications', label: 'Applications', icon: 'grid', desktopOnly: true },
    ],
  },
  {
    title: 'ENVIRONMENT',
    items: [
      { id: 'environment', label: 'Browser environment', icon: 'globe' },
    ],
  },
];

const diagnosticsSuiteSections = [
  { id: 'telemetry', label: 'Telemetry & thermals', icon: 'chip' },
  { id: 'processes', label: 'Processes', icon: 'grid' },
  { id: 'health', label: 'Health & alerts', icon: 'wifi' },
  { id: 'reports', label: 'Reports & compare', icon: 'download' },
  { id: 'intelligence', label: 'Intelligence & plugins', icon: 'chip' },
];

/**
 * Main application shell rendering sidebar navigation, parameter search, modals, and route views.
 */
function AppLayout() {
  const { hardware, activeAlertCount, anomalyCount, loading, refresh } = useHardware();
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  // Authentication, Ticketing & Accessibility State
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState('login');
  const [isTicketOpen, setIsTicketOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [a11yPrefs, setA11yPrefs] = useState(() => loadAccessibilityPrefs());
  const [currentUser, setCurrentUser] = useState(() => authStore.getUser());

  useEffect(() => {
    applyAccessibilityClasses(a11yPrefs);
    saveAccessibilityPrefs(a11yPrefs);
  }, [a11yPrefs]);

  useEffect(() => {
    const onKeyDown = (event) => {
      const target = event.target;
      const isEditable = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);

      if (event.key === 'Escape') {
        setIsShortcutsOpen(false);
        setIsExportOpen(false);
        setIsTicketOpen(false);
        setIsAuthOpen(false);
        return;
      }

      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        const altRoutes = {
          '1': '/overview',
          '2': '/telemetry',
          '3': '/processes',
          '4': '/health',
          '5': '/reports',
          '6': '/intelligence',
        };
        if (altRoutes[event.key]) {
          event.preventDefault();
          navigate(altRoutes[event.key]);
          return;
        }
      }

      if (isEditable || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === '/') {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === '?') {
        event.preventDefault();
        setIsShortcutsOpen((open) => !open);
      } else if (event.key.toLowerCase() === 'r') {
        event.preventDefault();
        refresh();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, refresh]);

  useEffect(() => {
    const unsubscribe = authStore.subscribe(({ user }) => {
      setCurrentUser(user);
    });
    authStore.verifySession();
    return unsubscribe;
  }, []);

  const handleLogout = async () => {
    await authStore.logout();
    setCurrentUser(null);
  };

  const searchResults = searchParameters(hardware, searchQuery);
  const visibleHardwareGroups = hardwareMenuGroups
    .map((group) => ({
      ...group,
      items: window.deviceHardware ? group.items : group.items.filter((item) => !item.desktopOnly),
    }))
    .filter((group) => group.items.length > 0);

  const isAuthenticated = authStore.isAuthenticated();
  const hasAdminAccess = authStore.hasAdminAccess();
  const hasClientAccess = authStore.hasClientAccess();
  const showClientMenus = !isAuthenticated || hasClientAccess;
  const showAdminMenus = !isAuthenticated || hasAdminAccess;

  const exportReport = () => {
    setIsExportOpen(true);
  };

  const copyReport = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(hardware, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      setCopied(false);
    }
  };

  const selectSearchResult = (result) => {
    navigate(result.route);
    setSearchQuery('');
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink className="brand" to="/overview" aria-label="Go Seek home">
          <span className="brand-mark"><span /><span /><span /><span /></span>
          <span className="brand-name">GO SEEK<span> / SYSTEMS</span></span>
        </NavLink>

        {/* User Account / Auth Section */}
        <div className="sidebar-user-card">
          {currentUser ? (
            <div className="user-profile-badge">
              <div className="user-avatar">{currentUser.name ? currentUser.name[0].toUpperCase() : 'U'}</div>
              <div className="user-details">
                <span className="user-name">{currentUser.name}</span>
                <span className="user-role">
                  {hasAdminAccess && hasClientAccess
                    ? 'ADMIN + CLIENT'
                    : (currentUser.roles || [currentUser.role || 'CLIENT']).join(' · ')}
                </span>
              </div>
              <button className="user-logout-btn" onClick={handleLogout} title="Log Out" aria-label="Log Out">✕</button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', width: '100%' }}>
              <button
                className="sidebar-auth-btn"
                onClick={() => {
                  setAuthModalMode('login');
                  setIsAuthOpen(true);
                }}
              >
                <Icon name="lock" size={14} /> Sign In / Register
              </button>
              <button
                className="sidebar-auth-btn"
                style={{ borderColor: 'rgba(34, 197, 94, 0.45)', color: '#22c55e' }}
                onClick={() => {
                  setAuthModalMode('admin');
                  setIsAuthOpen(true);
                }}
              >
                <Icon name="lock" size={14} /> Login as Admin
              </button>
            </div>
          )}
        </div>

        {visibleHardwareGroups.map((group) => (
          <div key={group.title}>
            <div className="sidebar-label">{group.title}</div>
            <nav className="side-nav" aria-label={group.title}>
              {group.items.map((section) => (
                <NavLink
                  key={section.id}
                  to={`/${section.id}`}
                  end
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  aria-label={section.label}
                >
                  <Icon name={section.icon} /><span>{section.label}</span>{location.pathname === `/${section.id}` && <i />}
                </NavLink>
              ))}
            </nav>
          </div>
        ))}

        <div className="sidebar-label">LIVE DIAGNOSTICS</div>
        <nav className="side-nav" aria-label="Diagnostics suite">
          {diagnosticsSuiteSections.map((section) => {
            const badge = section.id === 'health' && activeAlertCount > 0
              ? activeAlertCount
              : section.id === 'intelligence' && anomalyCount > 0
                ? anomalyCount
                : null;
            return (
              <NavLink
                key={section.id}
                to={`/${section.id}`}
                end
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                aria-label={section.label}
              >
                <Icon name={section.icon} />
                <span>{section.label}</span>
                {badge != null && <span className="nav-badge">{badge}</span>}
                {location.pathname === `/${section.id}` && <i />}
              </NavLink>
            );
          })}
        </nav>

        {/* Role-Based Client Menus: Shown to Guests, Clients, AND Admins with Client permissions */}
        {showClientMenus && (
          <>
            <div className="sidebar-label">CLIENT MENUS</div>
            <nav className="side-nav" aria-label="Client menus">
              {(!isAuthenticated || authStore.hasAssetAccess('asset:tickets:client')) && (
                <NavLink
                  to="/tickets"
                  end
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  aria-label="My Tickets"
                >
                  <Icon name="lock" /><span>My Tickets</span>{location.pathname === '/tickets' && <i />}
                </NavLink>
              )}
              {(!isAuthenticated || authStore.hasAssetAccess('asset:chat:client')) && (
                <NavLink
                  to="/chat"
                  end
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  aria-label="Client Chat"
                >
                  <Icon name="wifi" /><span>Client Chat</span>{location.pathname === '/chat' && <i />}
                </NavLink>
              )}
            </nav>
          </>
        )}

        {/* Role-Based Admin Menus: Shown to Admins (alongside Client Menus when dual access is granted) */}
        {showAdminMenus && (
          <>
            <div className="sidebar-label">ADMIN MENUS</div>
            <nav className="side-nav" aria-label="Admin menus">
              <NavLink
                to="/admin"
                end
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                aria-label="Admin Hub"
              >
                <Icon name="grid" /><span>Admin Hub</span>{location.pathname === '/admin' && <i />}
              </NavLink>
              {hasAdminAccess && !showClientMenus && authStore.hasAssetAccess('asset:tickets:admin') && (
                <NavLink
                  to="/tickets"
                  end
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  aria-label="All Tickets"
                >
                  <Icon name="lock" /><span>All Tickets</span>{location.pathname === '/tickets' && <i />}
                </NavLink>
              )}
              {hasAdminAccess && !showClientMenus && authStore.hasAssetAccess('asset:chat:admin') && (
                <NavLink
                  to="/chat"
                  end
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  aria-label="Admin Chat"
                >
                  <Icon name="wifi" /><span>Admin Chat</span>{location.pathname === '/chat' && <i />}
                </NavLink>
              )}
            </nav>
          </>
        )}

        {/* Issue Ticketing Trigger Button */}
        <div className="sidebar-ticket-cta">
          <button className="ticket-trigger-btn" onClick={() => setIsTicketOpen(true)}>
            <Icon name="display" size={14} /> Report Issue / Ticket
          </button>
        </div>

        <div className="sidebar-bottom">
          <span className="live-dot" /> PROTECTED · ISOLATED<br />
          <strong>Local session · Anti-capture active</strong>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">DIAGNOSTICS <span>/</span> DEVICE PROFILE</div>
          <div className="parameter-search">
            <Icon name="search" size={16} />
            <input
              ref={searchInputRef}
              aria-label="Search parameters"
              aria-controls="parameter-search-results"
              autoComplete="off"
              disabled={!hardware}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && searchResults[0]) selectSearchResult(searchResults[0]);
                if (event.key === 'Escape') setSearchQuery('');
              }}
              placeholder="Search parameters"
              role="searchbox"
              type="search"
              value={searchQuery}
            />
            {searchQuery.trim() && (
              <div className="parameter-search-results" id="parameter-search-results" role="listbox" aria-label="Matching hardware parameters">
                {searchResults.length ? searchResults.map(result => (
                  <button key={result.key} role="option" aria-selected="false" className="parameter-search-result" onClick={() => selectSearchResult(result)}>
                    <span><strong>{result.label}</strong><small>{result.value}</small></span>
                    <span className="parameter-search-route">{result.route.slice(1)}</span>
                  </button>
                )) : <div className="parameter-search-empty">No matching parameters</div>}
              </div>
            )}
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="topbar-a11y-btn"
              onClick={() => setIsShortcutsOpen(true)}
              title="Accessibility & Keyboard Shortcuts (?)"
              aria-label="Accessibility and keyboard shortcuts"
            >
              A11y / ?
            </button>
            <button className="topbar-ticket-link" onClick={() => setIsTicketOpen(true)}>
              Report Issue
            </button>
            <div className="topbar-status">
              <span className="live-dot" /> {window.deviceHardware ? 'LIVE · 1 SECOND' : 'BROWSER SNAPSHOT'}
            </div>
          </div>
        </header>

        <div className="content-wrap">
          <div className="page-heading">
            <div>
              <div className="eyebrow">HARDWARE & SYSTEM PROFILE <span>•</span> LIVE READOUT</div>
              <h1>Your device,<br className="mobile-break" /> in detail.</h1>
              <p className="subtitle">{window.deviceHardware ? 'Local operating-system hardware telemetry, refreshed every second.' : 'Browser-limited snapshot. Run the desktop app for host hardware details.'}</p>
            </div>
            <div className="heading-actions">
              <button className="icon-button" onClick={copyReport} disabled={!hardware} title="Copy report JSON" aria-label="Copy report JSON">
                <Icon name={copied ? 'check' : 'copy'} />
              </button>
              <button className="secondary-button" onClick={exportReport} disabled={!hardware}>
                <Icon name="download" /> Export report
              </button>
              <button className="primary-button" onClick={refresh} disabled={loading}>
                <Icon name="refresh" /> {loading ? 'Reading…' : 'Refresh'}
              </button>
            </div>
          </div>

          {!window.deviceHardware && (
            <div className="notice-bar">
              <span className="notice-symbol">i</span>
              <p><strong>Browser-limited report.</strong> Exact CPU model, installed RAM, disk inventory, serial numbers, and sensors are restricted to native system tools. Launch the desktop build to read the computer running this app.</p>
              <NavLink className="notice-access-link" to="/environment">ABOUT ACCESS <span>↗</span></NavLink>
            </div>
          )}

          {hardware && (
            <div className="snapshot-line">
              <span><span className="live-dot" /> CAPTURED {hardware.updatedAt.toLocaleTimeString()}</span>
              <span>COLLECTION SOURCE <strong>{hardware.runtime === 'desktop' ? `${hardware.operatingSystem} · LOCAL HOST` : 'WEB PLATFORM APIs'}</strong></span>
            </div>
          )}

          <Routes>
            <Route path="/" element={<Navigate to="/overview" replace />} />
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/compute" element={<ComputePage />} />
            <Route path="/applications" element={<ApplicationsPage />} />
            <Route path="/memory" element={<MemoryPage />} />
            <Route path="/board" element={<BoardPage />} />
            <Route path="/display" element={<DisplayPage />} />
            <Route path="/storage" element={<StoragePage />} />
            <Route path="/connectivity" element={<ConnectivityPage />} />
            <Route path="/devices" element={<DevicesPage />} />
            <Route path="/telemetry" element={<TelemetryPage />} />
            <Route path="/processes" element={<ProcessesPage />} />
            <Route path="/health" element={<HealthAlertsPage />} />
            <Route path="/reports" element={<ReportsComparePage />} />
            <Route path="/intelligence" element={<IntelligencePluginsPage />} />
            <Route
              path="/tickets"
              element={
                <TicketsPage
                  currentUser={currentUser}
                  onOpenAuth={() => {
                    setAuthModalMode('login');
                    setIsAuthOpen(true);
                  }}
                  onOpenAdminAuth={() => {
                    setAuthModalMode('admin');
                    setIsAuthOpen(true);
                  }}
                  onOpenTicket={() => setIsTicketOpen(true)}
                />
              }
            />
            <Route
              path="/chat"
              element={
                <ChatPage
                  currentUser={currentUser}
                  onOpenAuth={() => {
                    setAuthModalMode('login');
                    setIsAuthOpen(true);
                  }}
                  onOpenAdminAuth={() => {
                    setAuthModalMode('admin');
                    setIsAuthOpen(true);
                  }}
                />
              }
            />
            <Route
              path="/admin"
              element={
                <AdminDashboardPage
                  currentUser={currentUser}
                  onOpenAdminAuth={() => {
                    setAuthModalMode('admin');
                    setIsAuthOpen(true);
                  }}
                  onNavigateTickets={() => navigate('/tickets')}
                  onNavigateChat={() => navigate('/chat')}
                />
              }
            />
            <Route path="/environment" element={<EnvironmentPage />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>

          {loading && !hardware && (
            <div className="loading-state">
              <span className="loader" /> Reading available device information…
            </div>
          )}

          <footer className="page-footer">
            <span>GO SEEK SYSTEMS <span className="footer-divider">/</span> DEVICE REPORT</span>
            <span>COMMERCIAL ENTERPRISE EDITION · SECURE TELEMETRY</span>
            <span className="print-attribution">Powered by Srikanth Yepalagunta</span>
          </footer>
        </div>
      </main>

      {/* Auth Modal (Goal 1) */}
      <AuthModal
        isOpen={isAuthOpen}
        initialMode={authModalMode}
        onClose={() => setIsAuthOpen(false)}
        onAuthSuccess={(user, wasAdminLogin) => {
          setCurrentUser(user);
          if (wasAdminLogin || user?.role === 'ADMIN') {
            navigate('/admin');
          }
        }}
      />

      {/* Issue Ticketing Modal (Goal 7) */}
      <TicketModal
        isOpen={isTicketOpen}
        onClose={() => setIsTicketOpen(false)}
        currentUser={currentUser}
        hardwareSnapshot={hardware}
        onViewTickets={() => navigate('/tickets')}
      />

      {/* Executive Report Exporter */}
      <ReportExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        hardware={hardware}
      />

      {/* Keyboard Shortcuts & Accessibility Mode */}
      <ShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
        prefs={a11yPrefs}
        onChangePrefs={setA11yPrefs}
      />
    </div>
  );
}

/**
 * Root application component that wraps the layout in HashRouter and HardwareProvider.
 */
export default function App() {
  return (
    <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <HardwareProvider>
        <AppLayout />
      </HardwareProvider>
    </HashRouter>
  );
}
