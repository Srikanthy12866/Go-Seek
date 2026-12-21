const fs = require('node:fs');
const { isLinux } = require('../../../platform.cjs');

/**
 * Event-driven hardware change listener.
 * Watches lightweight OS topology changes (network interfaces, USB bus) and
 * receives forwarded Electron powerMonitor / display events so we only refresh
 * affected inventory sections when something actually changes.
 */
function createHardwareEvents({ onEvent }) {
  const watchers = [];
  const debounceTimers = new Map();

  /** Coalesces rapid hardware change notifications by type/section before invoking `onEvent`. */
  function emitDebounced(type, section, detail = null, delayMs = 600) {
    const key = `${type}:${section}`;
    if (debounceTimers.has(key)) clearTimeout(debounceTimers.get(key));
    const t = setTimeout(() => {
      debounceTimers.delete(key);
      onEvent({ type, section, detail, t: Date.now() });
    }, delayMs);
    if (typeof t.unref === 'function') t.unref();
    debounceTimers.set(key, t);
  }

  /** Starts Linux sysfs watchers for network interface and USB device topology changes. */
  function start() {
    if (!isLinux) return;
    const targets = [
      { dir: '/sys/class/net', type: 'network-change', section: 'connectivity' },
      { dir: '/sys/bus/usb/devices', type: 'usb-change', section: 'devices' },
    ];
    for (const target of targets) {
      try {
        if (!fs.existsSync(target.dir)) continue;
        const watcher = fs.watch(target.dir, () => {
          emitDebounced(target.type, target.section);
        });
        watcher.on('error', () => {});
        watchers.push(watcher);
      } catch (_) {
        // Not all kernels/containers support fs.watch on sysfs
      }
    }
  }

  /** Maps forwarded Electron powerMonitor and display events into debounced section refresh events. */
  function handleExternalEvent(eventType, detail = null) {
    if (['on-ac', 'on-battery', 'resume', 'thermal-state-change'].includes(eventType)) {
      emitDebounced(eventType, 'devices', detail, 250);
    } else if (['display-added', 'display-removed', 'display-metrics-changed'].includes(eventType)) {
      emitDebounced(eventType, 'display', detail, 300);
    }
  }

  /** Closes all active filesystem watchers and cancels pending debounce timers. */
  function stop() {
    watchers.forEach((w) => { try { w.close(); } catch (_) {} });
    watchers.length = 0;
    debounceTimers.forEach((t) => clearTimeout(t));
    debounceTimers.clear();
  }

  return { start, stop, handleExternalEvent };
}

module.exports = { createHardwareEvents };
