/**
 * Application isolation & anti-inspection hardening for Go-Seek Desktop.
 * Protects window contents from capture/snooping by other applications,
 * enforces strict Content-Security-Policy, blocks unauthorized navigation/webviews,
 * and denies unnecessary Chromium permission requests.
 */
function buildCspHeader(isPackaged) {
  if (isPackaged) {
    return [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' https:",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');
  }
  return [
    "default-src 'self' http://localhost:3000 http://127.0.0.1:3000",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:3000 http://127.0.0.1:3000",
    "style-src 'self' 'unsafe-inline' http://localhost:3000 http://127.0.0.1:3000",
    "img-src 'self' data: blob: http://localhost:3000 http://127.0.0.1:3000",
    "connect-src 'self' ws://localhost:3000 ws://127.0.0.1:3000 http://localhost:3000 http://127.0.0.1:3000 https:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
  ].join('; ');
}

/**
 * Hardens an Electron session by denying unnecessary permissions and injecting strict security response headers.
 * @param {object} sessionApi - Electron `Session` instance.
 * @param {{ isPackaged?: boolean, log?: Function }} [options={}] - Packaging mode and logger.
 */
function hardenSession(sessionApi, { isPackaged = false, log = () => {} } = {}) {
  if (!sessionApi) return;

  // Deny all browser permission requests (camera, mic, screen capture, geo, etc.)
  if (typeof sessionApi.setPermissionRequestHandler === 'function') {
    sessionApi.setPermissionRequestHandler((_wc, permission, callback) => {
      const allowed = permission === 'clipboard-sanitized-write';
      if (!allowed) log(`Security: denied permission request "${permission}"`);
      callback(allowed);
    });
  }
  if (typeof sessionApi.setPermissionCheckHandler === 'function') {
    sessionApi.setPermissionCheckHandler((_wc, permission) => permission === 'clipboard-sanitized-write');
  }

  // Enforce strict Content-Security-Policy and anti-framing headers
  const csp = buildCspHeader(isPackaged);
  if (sessionApi.webRequest && typeof sessionApi.webRequest.onHeadersReceived === 'function') {
    sessionApi.webRequest.onHeadersReceived((details, callback) => {
      const headers = {
        ...(details.responseHeaders || {}),
        'Content-Security-Policy': [csp],
        'X-Content-Type-Options': ['nosniff'],
        'X-Frame-Options': ['DENY'],
        'Referrer-Policy': ['no-referrer'],
      };
      callback({ responseHeaders: headers });
    });
  }
}

/**
 * Hardens a BrowserWindow with content protection, webview/navigation blocking, and packaged DevTools lockdown.
 * @param {object} mainWindow - Electron `BrowserWindow` instance.
 * @param {{ isPackaged?: boolean, log?: Function }} [options={}] - Packaging mode and logger.
 */
function hardenWindow(mainWindow, { isPackaged = false, log = () => {} } = {}) {
  if (!mainWindow) return;

  // Prevent other applications / screen-capture tools from reading window contents
  if (typeof mainWindow.setContentProtection === 'function') {
    try {
      mainWindow.setContentProtection(true);
      log('Security: OS window content protection enabled');
    } catch (err) {
      log(`Security: setContentProtection failed: ${err.message}`);
    }
  }

  const wc = mainWindow.webContents;
  if (!wc) return;

  // Block <webview> attachment and unauthorized navigations
  wc.on('will-attach-webview', (event) => {
    event.preventDefault();
    log('Security: blocked webview attachment');
  });

  wc.on('will-navigate', (event, targetUrl) => {
    const allowed = targetUrl.startsWith('file://') || (!isPackaged && (targetUrl.startsWith('http://localhost:3000') || targetUrl.startsWith('http://127.0.0.1:3000')));
    if (!allowed) {
      event.preventDefault();
      log(`Security: blocked navigation to ${targetUrl}`);
    }
  });

  // In packaged builds, prevent external inspection via DevTools
  if (isPackaged) {
    wc.on('devtools-opened', () => {
      wc.closeDevTools();
      log('Security: closed DevTools in packaged build');
    });
    wc.on('before-input-event', (event, input) => {
      const isDevToolsShortcut =
        input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && ['I', 'J', 'C'].includes(String(input.key).toUpperCase()));
      if (isDevToolsShortcut) event.preventDefault();
    });
  }
}

module.exports = { hardenSession, hardenWindow, buildCspHeader };
