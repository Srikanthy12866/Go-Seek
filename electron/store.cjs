const fs = require('node:fs');
const path = require('node:path');

/**
 * Minimal JSON key/value store persisted under the Electron userData directory.
 * Writes are debounced and atomic (write to temp file, then rename).
 */
function createStore(filePath, { debounceMs = 400 } = {}) {
  let data = {};
  let timer = null;

  try {
    if (fs.existsSync(filePath)) {
      data = JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
    }
  } catch (_) {
    data = {};
  }

  const flush = () => {
    timer = null;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
      fs.renameSync(tmp, filePath);
    } catch (_) {
      // Persistence is best effort; monitoring keeps working in memory.
    }
  };

  return {
    filePath,
    get(key, fallback) {
      return data[key] === undefined ? fallback : data[key];
    },
    set(key, value) {
      data[key] = value;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
      if (typeof timer.unref === 'function') timer.unref();
    },
    flush() {
      if (timer) clearTimeout(timer);
      flush();
    },
  };
}

module.exports = { createStore };
