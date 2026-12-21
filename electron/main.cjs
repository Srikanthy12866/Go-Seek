const path = require('node:path');
const os = require('node:os');
const { log } = require('./platform.cjs');

log('main.cjs started. Node: ' + process.version + ', Platform: ' + process.platform);

process.on('uncaughtException', (err) => {
  log('Uncaught Exception: ' + (err?.stack || err));
});
process.on('unhandledRejection', (reason) => {
  log('Unhandled Rejection: ' + (reason?.stack || reason));
});

const electronApi = require('electron');
if (typeof electronApi === 'string') {
  log('Invoked in Node mode instead of Electron. Self-respawning as Electron...');
  const { spawn } = require('node:child_process');
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn(electronApi, [path.join(__dirname, '..'), ...process.argv.slice(2)], {
    env: cleanEnv,
    stdio: 'ignore',
    windowsHide: false,
    detached: true,
  });
  child.unref();
  process.exit(0);
}

const { app, BrowserWindow, ipcMain, shell, Tray, Menu, Notification, nativeImage, screen, session, utilityProcess, powerMonitor } = electronApi;
const systemInformation = require('systeminformation');
const { createStore } = require('./store.cjs');
const { createTelemetryManager } = require('./services/telemetryManager.cjs');
const { createDiagnosticsManager } = require('./services/diagnosticsManager.cjs');
const { hardenSession, hardenWindow } = require('./security/appHardening.cjs');
const { getMonitorsOverview } = require('./monitors.cjs');
const { redactSnapshot } = require('./privacy.cjs');
const { createReportScheduler } = require('./scheduler.cjs');

let tray = null;
let lastAlertTime = 0;

/** Initializes the system tray icon, context menu, and double-click restore handler. */
function createTray() {
  try {
    const iconPath = path.join(__dirname, '..', 'public', 'favicon.ico');
    const trayIcon = require('node:fs').existsSync(iconPath)
      ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
      : nativeImage.createEmpty();

    tray = new Tray(trayIcon);
    tray.setToolTip('Go-Seek Systems Telemetry | Initializing...');

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Show Go-Seek Systems',
        click: () => {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Quick Hardware Snapshot',
        click: async () => {
          try {
            const snap = await getHardwareSnapshot();
            const cpuLoad = snap.cpu?.utilizationPercent ? Math.round(snap.cpu.utilizationPercent) : 'N/A';
            const memUsed = snap.memory?.usedPercent ? Math.round(snap.memory.usedPercent) : 'N/A';
            if (Notification.isSupported()) {
              new Notification({
                title: 'Go-Seek Hardware Snapshot',
                body: `CPU Utilization: ${cpuLoad}%\nMemory Usage: ${memUsed}%\nOperating System: ${snap.operatingSystem || 'Windows'}`,
              }).show();
            }
          } catch (_) {}
        },
      },
      { type: 'separator' },
      {
        label: 'Always on Top',
        type: 'checkbox',
        checked: false,
        click: (item) => {
          if (mainWindow) mainWindow.setAlwaysOnTop(item.checked);
        },
      },
      { type: 'separator' },
      {
        label: 'Quit Go-Seek',
        click: () => {
          app.isQuitting = true;
          app.quit();
        },
      },
    ]);

    tray.setContextMenu(contextMenu);
    tray.on('double-click', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch (err) {
    log('Failed to create tray: ' + err.message);
  }
}

/**
 * Updates the system tray tooltip and triggers threshold notifications from a telemetry sample.
 * @param {object} entry - Latest telemetry sample entry.
 */
function updateTrayFromSample(entry) {
  if (!tray || !entry) return;
  const cpuLoad = Math.round(entry.cpu?.load || 0);
  const memLoad = Math.round(entry.memory?.usedPct || 0);
  const clock = entry.cpu?.speedGhz ? entry.cpu.speedGhz.toFixed(2) + ' GHz' : 'Dynamic';
  tray.setToolTip(`Go-Seek | CPU: ${cpuLoad}% (${clock}) · RAM: ${memLoad}%`);

  const now = Date.now();
  if ((cpuLoad > 90 || memLoad > 92) && (now - lastAlertTime > 5 * 60 * 1000)) {
    lastAlertTime = now;
    if (Notification.isSupported()) {
      new Notification({
        title: cpuLoad > 90 ? '⚠️ High CPU Utilization Alert' : '⚠️ High Memory Pressure Alert',
        body: `CPU is at ${cpuLoad}% utilization and RAM is at ${memLoad}%. Inspect details in Go-Seek.`,
      }).show();
    }
  }
}

/** Placeholder hook retained for lifecycle symmetry; tray updates are driven by telemetry samples. */
function startBackgroundMonitor() {
  // Tray updates are now driven directly by telemetrySampler's onSample callback
  // to avoid redundant systeminformation polling every few seconds.
}

// Import segregated menu modules
const overviewMenu = require('./menus/overview.cjs');
const computeMenu = require('./menus/compute.cjs');
const applicationsMenu = require('./menus/applications.cjs');
const memoryMenu = require('./menus/memory.cjs');
const boardMenu = require('./menus/board.cjs');
const displayMenu = require('./menus/display.cjs');
const storageMenu = require('./menus/storage.cjs');
const connectivityMenu = require('./menus/connectivity.cjs');
const devicesMenu = require('./menus/devices.cjs');

// TTL cache for slow/static collectors so live snapshot polling doesn't spawn
// heavy OS subprocesses (lscpu, lsblk, dmidecode, ps, pci scan) every second.
const menuCache = new Map();
/**
 * Executes a menu collector with an in-memory TTL cache and in-flight request deduplication.
 * @param {string} key - Cache key.
 * @param {number} ttlMs - Cache time-to-live in milliseconds.
 * @param {Function} loader - Async function producing the menu payload.
 * @returns {Promise<*>} Cached or freshly loaded payload.
 */
async function cachedMenu(key, ttlMs, loader) {
  const now = Date.now();
  const entry = menuCache.get(key);
  if (entry && entry.value && now - entry.at < ttlMs) return entry.value;
  if (entry && entry.promise) return entry.promise;
  const promise = Promise.resolve().then(loader).then((value) => {
    menuCache.set(key, { value, at: Date.now(), promise: null });
    return value;
  }).catch((err) => {
    menuCache.delete(key);
    throw err;
  });
  menuCache.set(key, { value: entry?.value || null, at: entry?.at || 0, promise });
  return promise;
}

/**
 * Aggregates all segregated menu collectors into a unified desktop hardware snapshot.
 * @returns {Promise<object>} Complete hardware snapshot payload.
 */
async function getHardwareSnapshot() {
  const [
    overviewData,
    computeData,
    applicationsData,
    memoryData,
    boardData,
    displayData,
    storageData,
    connectivityData,
    devicesData,
  ] = await Promise.all([
    cachedMenu('overview', 30000, () => overviewMenu.getOverviewData()),
    cachedMenu('compute', 1500, () => computeMenu.getComputeData()),
    cachedMenu('applications', 10000, () => applicationsMenu.getApplicationsData()),
    cachedMenu('memory', 2500, () => memoryMenu.getMemoryData()),
    cachedMenu('board', 60000, () => boardMenu.getBoardData()),
    cachedMenu('display', 30000, () => displayMenu.getDisplayData()),
    cachedMenu('storage', 10000, () => storageMenu.getStorageData()),
    cachedMenu('connectivity', 3000, () => connectivityMenu.getConnectivityData()),
    cachedMenu('devices', 15000, () => devicesMenu.getDevicesData()),
  ]);

  return {
    runtime: 'desktop',
    capturedAt: Date.now(),
    platform: overviewData.platform,
    operatingSystem: overviewData.operatingSystem,
    architecture: overviewData.architecture,
    soc: computeData.soc,
    cpu: computeData.cpu,
    cpuInventory: computeData.cpuInventory,
    bench: {
      singleThread: null,
      multiThread: null,
      referenceComparison: null,
      stressTest: null,
    },
    applicationsSupported: applicationsData.applicationsSupported,
    applications: applicationsData.applications,
    graphics: computeData.graphics,
    memory: memoryData.memory,
    system: boardData.system,
    mainboard: boardData.mainboard,
    bios: boardData.bios,
    display: displayData.display,
    storage: storageData.storage,
    storageIO: storageData.storageIO,
    network: connectivityData.network,
    networkTraffic: connectivityData.networkTraffic,
    usb: devicesData.usb,
    pci: devicesData.pci,
    battery: devicesData.battery,
    sensors: devicesData.sensors,
    staticTelemetry: {
      ...(boardData.staticTelemetry || {}),
      ...(displayData.staticTelemetry || {}),
      ...(computeData.staticTelemetry || {}),
      ...(devicesData.staticTelemetry || {}),
    },
    dynamicTelemetry: {
      ...(boardData.dynamicTelemetry || {}),
      ...(computeData.dynamicTelemetry || {}),
      ...(memoryData.dynamicTelemetry || {}),
      ...(storageData.dynamicTelemetry || {}),
      ...(connectivityData.dynamicTelemetry || {}),
      ...(devicesData.dynamicTelemetry || {}),
      fans: devicesData.sensors?.fans || devicesData.dynamicTelemetry?.fans || [],
    },
  };
}

// Register Segregated Menu IPC Handlers
ipcMain.handle('device:get-overview', async () => {
  log('device:get-overview requested');
  return overviewMenu.getOverviewData();
});

ipcMain.handle('device:get-compute', async () => {
  log('device:get-compute requested');
  return computeMenu.getComputeData();
});

ipcMain.handle('device:get-applications', async () => {
  log('device:get-applications requested');
  return applicationsMenu.getApplicationsData();
});

ipcMain.handle('device:get-memory', async () => {
  log('device:get-memory requested');
  return memoryMenu.getMemoryData();
});

ipcMain.handle('device:get-board', async () => {
  log('device:get-board requested');
  return boardMenu.getBoardData();
});

ipcMain.handle('device:get-display', async () => {
  log('device:get-display requested');
  return displayMenu.getDisplayData();
});

ipcMain.handle('device:get-storage', async () => {
  log('device:get-storage requested');
  return storageMenu.getStorageData();
});

ipcMain.handle('device:get-connectivity', async () => {
  log('device:get-connectivity requested');
  return connectivityMenu.getConnectivityData();
});

ipcMain.handle('device:get-devices', async () => {
  log('device:get-devices requested');
  return devicesMenu.getDevicesData();
});

// Master snapshot IPC handlers (served from UtilityProcess TelemetryManager mirror)
ipcMain.handle('device:get-hardware-snapshot', async () => {
  initDiagnosticsServices();
  if (telemetryManager) {
    return telemetryManager.getSnapshot({ forceRefresh: false });
  }
  return getHardwareSnapshot();
});

ipcMain.handle('device:refresh-hardware-snapshot', async () => {
  initDiagnosticsServices();
  if (telemetryManager) {
    return telemetryManager.getSnapshot({ forceRefresh: true });
  }
  menuCache.clear();
  return getHardwareSnapshot();
});

ipcMain.handle('device:get-collector-stats', async () => {
  initDiagnosticsServices();
  return telemetryManager ? telemetryManager.request('stats:get') : { collectors: {} };
});

// Phase 1–4 Services (backed by two isolated Electron UtilityProcesses:
// 1. telemetryManager -> continuous adaptive telemetry, alerts, anomalies, plugins
// 2. diagnosticsManager -> heavy on-demand probes: SMART, processes, speed/latency tests)
let appStore = null;
let telemetryManager = null;
let diagnosticsManager = null;
let reportScheduler = null;
let latestTelemetrySample = null;
let notificationsEnabled = true;

/**
 * Safely forwards an IPC event payload to the main BrowserWindow renderer if available.
 * @param {string} channel - IPC channel name.
 * @param {*} payload - Serializable event payload.
 */
function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.send(channel, payload); } catch (_) {}
  }
}

/** Lazily initializes the persistent store, telemetry/diagnostics UtilityProcesses, OS event hooks, and report scheduler. */
function initDiagnosticsServices() {
  if (appStore) return;
  const userDataDir = app.getPath('userData');
  appStore = createStore(path.join(userDataDir, 'go-seek-state.json'));

  telemetryManager = createTelemetryManager({
    utilityProcessApi: utilityProcess,
    userDataDir,
    log,
    onDelta: (delta) => {
      sendToRenderer('telemetry:delta', delta);
    },
    onSample: (entry) => {
      latestTelemetrySample = entry;
      updateTrayFromSample(entry);
      sendToRenderer('telemetry:sample', entry);
    },
    onAlert: (evt) => {
      sendToRenderer('alerts:event', evt);
      if (evt.type === 'fired' && notificationsEnabled && Notification.isSupported()) {
        new Notification({
          title: `Go Seek Alert (${evt.severity.toUpperCase()})`,
          body: evt.message,
        }).show();
      }
    },
    onAnomaly: (anomaly) => {
      sendToRenderer('anomalies:event', anomaly);
    },
    onHardwareEvent: (evt) => {
      log(`Hardware event detected: ${evt.type} (${evt.section})`);
    },
  });
  telemetryManager.start();

  diagnosticsManager = createDiagnosticsManager({
    utilityProcessApi: utilityProcess,
    userDataDir,
    log,
    onNetworkProgress: (p) => sendToRenderer('network-test:progress', p),
  });
  diagnosticsManager.start();

  // Forward OS power & display events to the UtilityProcess (event-driven inventory refresh)
  if (powerMonitor && typeof powerMonitor.on === 'function') {
    ['on-ac', 'on-battery', 'resume', 'thermal-state-change'].forEach((evtName) => {
      try {
        powerMonitor.on(evtName, (detail) => telemetryManager?.notifyExternalEvent(evtName, detail));
      } catch (_) {}
    });
  }
  if (screen && typeof screen.on === 'function') {
    ['display-added', 'display-removed', 'display-metrics-changed'].forEach((evtName) => {
      try {
        screen.on(evtName, () => telemetryManager?.notifyExternalEvent(evtName));
      } catch (_) {}
    });
  }

  reportScheduler = createReportScheduler({
    reportsDir: path.join(userDataDir, 'reports'),
    store: appStore,
    getSnapshot: () => (telemetryManager ? telemetryManager.getSnapshot() : getHardwareSnapshot()),
  });
  reportScheduler.start();
}

// Phase 1 IPC Handlers (offloaded to isolated UtilityProcesses)
ipcMain.handle('device:get-telemetry-history', (_event, sinceT) => {
  initDiagnosticsServices();
  return telemetryManager.request('history:get', { sinceT: sinceT || 0 });
});
ipcMain.handle('device:get-processes', () => {
  initDiagnosticsServices();
  return diagnosticsManager.request('processes:get');
});
ipcMain.handle('device:get-thermals', () => {
  initDiagnosticsServices();
  return diagnosticsManager.request('thermals:get', { latestSample: latestTelemetrySample });
});
ipcMain.handle('device:get-battery-health', () => {
  initDiagnosticsServices();
  return diagnosticsManager.request('battery:get');
});

// Phase 2 IPC Handlers
ipcMain.handle('device:get-metric-catalog', () => {
  initDiagnosticsServices();
  return telemetryManager.request('metrics:catalog');
});
ipcMain.handle('device:get-alert-config', async () => {
  initDiagnosticsServices();
  const cfg = await telemetryManager.request('alerts:get-config');
  if (cfg) notificationsEnabled = cfg.notifications !== false;
  return cfg;
});
ipcMain.handle('device:set-alert-config', async (_event, config) => {
  initDiagnosticsServices();
  const saved = await telemetryManager.request('alerts:set-config', config);
  if (saved) notificationsEnabled = saved.notifications !== false;
  return saved;
});
ipcMain.handle('device:get-alert-history', () => {
  initDiagnosticsServices();
  return telemetryManager.request('alerts:get-history');
});
ipcMain.handle('device:clear-alert-history', () => {
  initDiagnosticsServices();
  return telemetryManager.request('alerts:clear-history');
});
ipcMain.handle('device:get-smart-health', () => {
  initDiagnosticsServices();
  return diagnosticsManager.request('smart:get');
});
ipcMain.handle('device:run-latency-test', (_event, options = {}) => {
  initDiagnosticsServices();
  return diagnosticsManager.request('network:latency', options, 60000);
});
ipcMain.handle('device:run-speed-test', (_event, options = {}) => {
  initDiagnosticsServices();
  return diagnosticsManager.request('network:speed', options, 60000);
});
ipcMain.handle('device:get-monitors', () => getMonitorsOverview({ screenApi: screen, si: systemInformation }));

// Phase 3 IPC Handlers
ipcMain.handle('device:get-report-schedule', () => {
  initDiagnosticsServices();
  return {
    config: reportScheduler.getConfig(),
    lastRunAt: appStore.get('lastScheduledReportAt', null),
    reportsDir: reportScheduler.reportsDir,
  };
});
ipcMain.handle('device:set-report-schedule', (_event, config) => {
  initDiagnosticsServices();
  return reportScheduler.setConfig(config);
});
ipcMain.handle('device:run-scheduled-report', (_event, overrideConfig) => {
  initDiagnosticsServices();
  return reportScheduler.runNow(overrideConfig);
});
ipcMain.handle('device:list-scheduled-reports', () => {
  initDiagnosticsServices();
  return reportScheduler.listReports();
});
ipcMain.handle('device:read-scheduled-report', (_event, filename) => {
  initDiagnosticsServices();
  return reportScheduler.readReport(filename);
});
ipcMain.handle('device:delete-scheduled-report', (_event, filename) => {
  initDiagnosticsServices();
  return reportScheduler.deleteReport(filename);
});
ipcMain.handle('device:open-reports-folder', () => {
  initDiagnosticsServices();
  require('node:fs').mkdirSync(reportScheduler.reportsDir, { recursive: true });
  return shell.openPath(reportScheduler.reportsDir);
});
ipcMain.handle('device:redact-snapshot', (_event, snapshot, presetOrOptions) => redactSnapshot(snapshot, presetOrOptions));

// Phase 4 IPC Handlers
ipcMain.handle('device:get-anomalies', () => {
  initDiagnosticsServices();
  return telemetryManager.request('anomalies:get');
});
ipcMain.handle('device:clear-anomalies', () => {
  initDiagnosticsServices();
  return telemetryManager.request('anomalies:clear');
});
ipcMain.handle('device:list-plugins', () => {
  initDiagnosticsServices();
  return telemetryManager.request('plugins:list');
});
ipcMain.handle('device:install-plugin', (_event, manifest) => {
  initDiagnosticsServices();
  return telemetryManager.request('plugins:install', manifest);
});
ipcMain.handle('device:install-sample-plugin', () => {
  initDiagnosticsServices();
  return telemetryManager.request('plugins:install-sample');
});
ipcMain.handle('device:remove-plugin', (_event, pluginId) => {
  initDiagnosticsServices();
  return telemetryManager.request('plugins:remove', pluginId);
});
ipcMain.handle('device:set-plugin-enabled', (_event, pluginId, enabled) => {
  initDiagnosticsServices();
  return telemetryManager.request('plugins:toggle', { pluginId, enabled });
});
ipcMain.handle('device:reload-plugins', () => {
  initDiagnosticsServices();
  return telemetryManager.request('plugins:reload');
});

let mainWindow = null;

/** Creates, hardens, and loads the primary Electron BrowserWindow with tray-minimize behavior. */
function createWindow() {
  log('createWindow called');
  const iconPath = path.join(__dirname, '..', 'mobile', 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#121516',
    title: 'Go Seek | Device Report',
    icon: iconPath,
    show: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
    },
  });

  hardenWindow(mainWindow, { isPackaged: app.isPackaged, log });

  mainWindow.once('ready-to-show', () => {
    log('ready-to-show event fired');
    if (typeof mainWindow.restore === 'function') mainWindow.restore();
    mainWindow.center();
    mainWindow.show();
    mainWindow.setAlwaysOnTop(true);
    mainWindow.focus();
    setTimeout(() => {
      if (mainWindow) mainWindow.setAlwaysOnTop(false);
    }, 300);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  const buildIndexPath = path.join(__dirname, '..', 'build', 'index.html');
  if (app.isPackaged) {
    log('Loading packaged file: ' + buildIndexPath);
    mainWindow.loadFile(buildIndexPath);
  } else if (process.env.ELECTRON_START_URL) {
    log('Loading start url: ' + process.env.ELECTRON_START_URL);
    mainWindow.loadURL(process.env.ELECTRON_START_URL);
  } else {
    const http = require('node:http');
    let loaded = false;
    const fallbackToBuild = () => {
      if (loaded) return;
      loaded = true;
      if (require('node:fs').existsSync(buildIndexPath)) {
        log('Loading build index: ' + buildIndexPath);
        mainWindow.loadFile(buildIndexPath);
      } else {
        log('Fallback to localhost:3000');
        mainWindow.loadURL('http://localhost:3000');
      }
    };
    const req = http.get('http://127.0.0.1:3000', (res) => {
      if (!loaded && res.statusCode === 200) {
        loaded = true;
        log('Dev server running on 3000, loading URL');
        mainWindow.loadURL('http://127.0.0.1:3000');
      } else {
        fallbackToBuild();
      }
    });
    req.setTimeout(800, () => {
      req.destroy();
      fallbackToBuild();
    });
    req.on('error', () => {
      fallbackToBuild();
    });
  }

  mainWindow.webContents.on('did-finish-load', () => {
    log('Window webContents did-finish-load');
  });
  mainWindow.webContents.on('did-fail-load', (e, code, desc) => {
    log(`Window webContents did-fail-load: ${code} - ${desc}`);
  });
  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
      if (Notification.isSupported()) {
        new Notification({
          title: 'Go-Seek Minimized to Tray',
          body: 'Go-Seek continues monitoring in the background. Right-click or double-click tray icon to restore.',
        }).show();
      }
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  log('Another instance already running. Exiting second instance.');
  app.quit();
} else {
  app.on('second-instance', () => {
    log('Second instance attempted. Focusing primary window.');
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.center();
      mainWindow.show();
      mainWindow.setAlwaysOnTop(true);
      mainWindow.focus();
      setTimeout(() => {
        if (mainWindow) mainWindow.setAlwaysOnTop(false);
      }, 300);
    }
  });

  app.whenReady().then(() => {
    log('app.whenReady resolved');
    hardenSession(session.defaultSession, { isPackaged: app.isPackaged, log });
    initDiagnosticsServices();
    createWindow();
    createTray();
    startBackgroundMonitor();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('before-quit', () => {
  telemetryManager?.shutdown();
  diagnosticsManager?.shutdown();
  reportScheduler?.stop();
  appStore?.flush();
});

app.on('window-all-closed', () => {
  log('window-all-closed fired');
  if (process.platform !== 'darwin') app.quit();
});
