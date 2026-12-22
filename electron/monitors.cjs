const { readSafely } = require('./platform.cjs');

/**
 * Multi-monitor system overview combining Electron's `screen` API (exact virtual
 * desktop geometry, scale factor, rotation, primary status, workArea) with
 * `systeminformation.graphics()` (model, connection, refresh rate).
 */
function mergeDisplayData(electronDisplays = [], siDisplays = []) {
  if (electronDisplays.length) {
    return electronDisplays.map((d, index) => {
      const matched = siDisplays[index] || siDisplays.find((s) =>
        (s.currentResX === d.size?.width && s.currentResY === d.size?.height) ||
        (s.resolutionX === Math.round((d.size?.width || 0) * (d.scaleFactor || 1)) &&
         s.resolutionY === Math.round((d.size?.height || 0) * (d.scaleFactor || 1)))
      ) || {};

      const scaleFactor = d.scaleFactor || 1;
      const bounds = d.bounds || { x: 0, y: 0, width: d.size?.width || 0, height: d.size?.height || 0 };
      const workArea = d.workArea || bounds;

      return {
        id: String(d.id ?? index),
        index,
        label: d.label || matched.model || `Display ${index + 1}`,
        primary: index === 0 ? (d.bounds?.x === 0 && d.bounds?.y === 0) || Boolean(matched.main) : Boolean(matched.main),
        internal: Boolean(d.internal ?? matched.builtin),
        bounds,
        workArea,
        logicalWidth: bounds.width,
        logicalHeight: bounds.height,
        physicalWidth: Math.round(bounds.width * scaleFactor),
        physicalHeight: Math.round(bounds.height * scaleFactor),
        scaleFactor,
        rotation: d.rotation || 0,
        refreshRateHz: d.displayFrequency || matched.currentRefreshRate || null,
        colorDepth: d.colorDepth || matched.pixelDepth || null,
        colorSpace: d.colorSpace || null,
        touchSupport: d.touchSupport || 'unknown',
        connection: matched.connection || (d.internal ? 'Internal' : 'External'),
        vendor: matched.vendor || null,
        model: matched.model || d.label || null,
      };
    });
  }

  // Fallback when Electron `screen` isn't available (e.g., headless unit test)
  let xOffset = 0;
  return siDisplays.map((s, index) => {
    const width = s.currentResX || s.resolutionX || 1920;
    const height = s.currentResY || s.resolutionY || 1080;
    const bounds = {
      x: Number.isFinite(s.positionX) ? s.positionX : xOffset,
      y: Number.isFinite(s.positionY) ? s.positionY : 0,
      width,
      height,
    };
    xOffset += width;
    return {
      id: String(index),
      index,
      label: s.model || `Display ${index + 1}`,
      primary: Boolean(s.main || index === 0),
      internal: Boolean(s.builtin),
      bounds,
      workArea: bounds,
      logicalWidth: width,
      logicalHeight: height,
      physicalWidth: s.resolutionX || width,
      physicalHeight: s.resolutionY || height,
      scaleFactor: s.resolutionX && width ? Number((s.resolutionX / width).toFixed(2)) : 1,
      rotation: 0,
      refreshRateHz: s.currentRefreshRate || null,
      colorDepth: s.pixelDepth || null,
      colorSpace: null,
      touchSupport: 'unknown',
      connection: s.connection || 'Unknown',
      vendor: s.vendor || null,
      model: s.model || null,
    };
  });
}

/**
 * Computes the bounding box spanning all connected monitors in virtual desktop coordinates.
 * @param {Array<object>} [monitors=[]] - Normalized monitor descriptors.
 * @returns {{ minX: number, minY: number, maxX: number, maxY: number, totalWidth: number, totalHeight: number }} Desktop bounds.
 */
function computeDesktopBounds(monitors = []) {
  if (!monitors.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, totalWidth: 0, totalHeight: 0 };
  const minX = Math.min(...monitors.map((m) => m.bounds.x));
  const minY = Math.min(...monitors.map((m) => m.bounds.y));
  const maxX = Math.max(...monitors.map((m) => m.bounds.x + m.bounds.width));
  const maxY = Math.max(...monitors.map((m) => m.bounds.y + m.bounds.height));
  return { minX, minY, maxX, maxY, totalWidth: maxX - minX, totalHeight: maxY - minY };
}

/**
 * Builds a multi-monitor overview by merging Electron `screen` displays with `systeminformation.graphics()`.
 * @param {{ screenApi?: object, si?: object }} [deps={}] - Electron screen API and systeminformation module.
 * @returns {Promise<object>} Monitor count, virtual desktop bounds, and per-display details.
 */
async function getMonitorsOverview({ screenApi, si } = {}) {
  const [graphics] = await Promise.all([
    readSafely(() => si.graphics(), { controllers: [], displays: [] }),
  ]);

  let electronDisplays = [];
  let primaryId = null;
  if (screenApi && typeof screenApi.getAllDisplays === 'function') {
    try {
      electronDisplays = screenApi.getAllDisplays() || [];
      primaryId = screenApi.getPrimaryDisplay?.()?.id ?? null;
    } catch (_) {
      electronDisplays = [];
    }
  }

  const monitors = mergeDisplayData(electronDisplays, graphics?.displays || []).map((m) => ({
    ...m,
    primary: primaryId != null ? String(primaryId) === m.id : m.primary,
  }));

  return {
    capturedAt: Date.now(),
    count: monitors.length,
    desktopBounds: computeDesktopBounds(monitors),
    monitors,
  };
}

module.exports = { getMonitorsOverview, mergeDisplayData, computeDesktopBounds };
