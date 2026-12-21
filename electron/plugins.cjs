const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const SAFE_ID = /^[a-z0-9][a-z0-9-_]{1,48}$/i;
const VALID_KINDS = new Set(['file', 'builtin', 'json-file']);

/**
 * Declarative & extensible sensor plugin manager.
 *
 * Plugins are JSON manifests stored in `<pluginsDir>/<id>.json` (or `<id>/plugin.json`).
 * Supported sensor source kinds:
 *  - `file`: reads a numeric value from a local file (e.g. `/sys/class/hwmon/.../temp1_input`
 *    or `/proc/loadavg`), with optional regex capture and scale multiplier/offset.
 *  - `json-file`: reads a JSON file and extracts a dotted numeric path.
 *  - `builtin`: built-in safe collectors (`loadavg1m`, `loadavg5m`, `uptimeHours`, `freeMemPercent`).
 *
 * Keeping plugins declarative JSON avoids executing arbitrary untrusted code in the
 * Electron main process while still allowing users to add custom sysfs/hardware/file sensors.
 */
function validatePluginManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') return { valid: false, error: 'Manifest must be a JSON object' };
  if (!SAFE_ID.test(String(manifest.id || ''))) return { valid: false, error: 'Plugin id must be 2–49 alphanumeric/dash/underscore characters' };
  if (!manifest.name || typeof manifest.name !== 'string') return { valid: false, error: 'Plugin name is required' };
  if (!Array.isArray(manifest.sensors) || !manifest.sensors.length) return { valid: false, error: 'Plugin must declare at least one sensor' };

  for (const sensor of manifest.sensors) {
    if (!SAFE_ID.test(String(sensor?.id || ''))) return { valid: false, error: `Invalid sensor id: ${sensor?.id}` };
    if (!sensor.label || typeof sensor.label !== 'string') return { valid: false, error: `Sensor ${sensor.id} requires a label` };
    if (!VALID_KINDS.has(sensor.kind)) return { valid: false, error: `Sensor ${sensor.id} has unsupported kind "${sensor.kind}" (use file, json-file, or builtin)` };
    if ((sensor.kind === 'file' || sensor.kind === 'json-file') && typeof sensor.path !== 'string') {
      return { valid: false, error: `Sensor ${sensor.id} requires a file path` };
    }
  }
  return { valid: true };
}

/**
 * Reads a built-in OS sensor metric (`loadavg1m`, `loadavg5m`, `loadavg15m`, `uptimeHours`, or `freeMemPercent`).
 * @param {string} builtinName - Built-in sensor identifier.
 * @returns {number|null} Current numeric reading, or `null` if unknown.
 */
function readBuiltinSensor(builtinName) {
  switch (builtinName) {
    case 'loadavg1m': return Number(os.loadavg()[0].toFixed(2));
    case 'loadavg5m': return Number(os.loadavg()[1].toFixed(2));
    case 'loadavg15m': return Number(os.loadavg()[2].toFixed(2));
    case 'uptimeHours': return Number((os.uptime() / 3600).toFixed(2));
    case 'freeMemPercent': {
      const total = os.totalmem();
      return total > 0 ? Number(((os.freemem() / total) * 100).toFixed(1)) : null;
    }
    default: return null;
  }
}

/**
 * Evaluates a single declarative sensor definition (`builtin`, `file`, or `json-file`) and applies scale/offset.
 * @param {object} sensor - Sensor descriptor from a plugin manifest.
 * @returns {Promise<number|null>} Scaled numeric value, or `null` if unreadable.
 */
async function evaluateSensor(sensor) {
  let rawValue = null;
  if (sensor.kind === 'builtin') {
    rawValue = readBuiltinSensor(sensor.builtin || sensor.id);
  } else if (sensor.kind === 'file') {
    const content = await fs.promises.readFile(sensor.path, 'utf8');
    let matched = content.trim();
    if (sensor.regex) {
      const m = content.match(new RegExp(sensor.regex));
      matched = m ? (m[1] ?? m[0]) : '';
    }
    const n = Number(String(matched).trim());
    rawValue = Number.isFinite(n) ? n : null;
  } else if (sensor.kind === 'json-file') {
    const data = JSON.parse(await fs.promises.readFile(sensor.path, 'utf8'));
    const extracted = String(sensor.jsonPath || '').split('.').filter(Boolean).reduce((acc, k) => (acc == null ? undefined : acc[k]), data);
    const n = Number(extracted);
    rawValue = Number.isFinite(n) ? n : null;
  }

  if (rawValue == null || !Number.isFinite(rawValue)) return null;
  const scale = Number.isFinite(Number(sensor.scale)) ? Number(sensor.scale) : 1;
  const offset = Number.isFinite(Number(sensor.offset)) ? Number(sensor.offset) : 0;
  return Number((rawValue * scale + offset).toFixed(2));
}

const SAMPLE_PLUGIN_MANIFEST = {
  id: 'os-vitals-sample',
  name: 'OS Load & Uptime Sensors',
  version: '1.0.0',
  description: 'Sample sensor plugin exposing system load averages and uptime hours.',
  enabled: true,
  sensors: [
    { id: 'load1m', label: '1-min load average', unit: '', kind: 'builtin', builtin: 'loadavg1m', warn: 8, critical: 16 },
    { id: 'uptime', label: 'System uptime', unit: 'hrs', kind: 'builtin', builtin: 'uptimeHours' },
    { id: 'free-mem', label: 'Free memory ratio', unit: '%', kind: 'builtin', builtin: 'freeMemPercent', warn: 10, direction: 'below' },
  ],
};

/**
 * Creates a declarative JSON sensor plugin manager backed by a directory and state store.
 * @param {{ pluginsDir: string, store: object }} deps - Plugin manifest directory and state store.
 * @returns {object} Plugin lifecycle and sensor evaluation API.
 */
function createPluginManager({ pluginsDir, store }) {
  let plugins = [];
  let latestReadings = {}; // `${pluginId}/${sensorId}` -> { value, error, updatedAt }

  const getDisabledSet = () => new Set(store.get('disabledPlugins', []));

  /** Ensures the plugins directory exists on disk. */
  function ensureDir() {
    fs.mkdirSync(pluginsDir, { recursive: true });
  }

  /** Scans `pluginsDir`, validates all manifests, and reloads the active plugin list. */
  function loadAll() {
    ensureDir();
    const disabled = getDisabledSet();
    const loaded = [];
    const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });
    for (const entry of entries) {
      let manifestPath = null;
      if (entry.isFile() && entry.name.endsWith('.json')) {
        manifestPath = path.join(pluginsDir, entry.name);
      } else if (entry.isDirectory()) {
        const candidate = path.join(pluginsDir, entry.name, 'plugin.json');
        if (fs.existsSync(candidate)) manifestPath = candidate;
      }
      if (!manifestPath) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        const check = validatePluginManifest(manifest);
        if (!check.valid) {
          loaded.push({ id: entry.name, name: entry.name, valid: false, error: check.error, enabled: false, sensors: [], filePath: manifestPath });
          continue;
        }
        loaded.push({
          ...manifest,
          valid: true,
          enabled: manifest.enabled !== false && !disabled.has(manifest.id),
          filePath: manifestPath,
        });
      } catch (error) {
        loaded.push({ id: entry.name, name: entry.name, valid: false, error: error.message, enabled: false, sensors: [], filePath: manifestPath });
      }
    }
    plugins = loaded;
    return listPlugins();
  }

  /** Validates and writes a plugin manifest to disk, then reloads all plugins. */
  function installPlugin(manifest) {
    const check = validatePluginManifest(manifest);
    if (!check.valid) throw new Error(check.error);
    ensureDir();
    const filePath = path.join(pluginsDir, `${manifest.id}.json`);
    fs.writeFileSync(filePath, JSON.stringify({ ...manifest, enabled: manifest.enabled !== false }, null, 2), 'utf8');
    return loadAll();
  }

  /** Removes an installed plugin manifest by id and reloads all plugins. */
  function removePlugin(pluginId) {
    if (!SAFE_ID.test(String(pluginId || ''))) return false;
    const filePath = path.join(pluginsDir, `${pluginId}.json`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      loadAll();
      return true;
    }
    return false;
  }

  /** Persists a plugin's enabled/disabled state in the store and reloads all plugins. */
  function setPluginEnabled(pluginId, enabled) {
    const disabled = getDisabledSet();
    if (enabled) disabled.delete(pluginId);
    else disabled.add(pluginId);
    store.set('disabledPlugins', [...disabled]);
    return loadAll();
  }

  /** Returns flattened sensor descriptors for all valid, enabled plugins. */
  function getSensorCatalog() {
    const sensors = [];
    for (const plugin of plugins) {
      if (!plugin.valid || !plugin.enabled) continue;
      for (const s of plugin.sensors) {
        const key = `${plugin.id}/${s.id}`;
        sensors.push({
          ...s,
          pluginId: plugin.id,
          pluginName: plugin.name,
          key,
          metric: `plugin:${key}`,
          reading: latestReadings[key] || null,
        });
      }
    }
    return sensors;
  }

  /** Evaluates all enabled plugin sensors and returns a map of `"pluginId/sensorId"` to numeric value. */
  async function readAllSensors() {
    const numericMap = {};
    const now = Date.now();
    for (const plugin of plugins) {
      if (!plugin.valid || !plugin.enabled) continue;
      await Promise.all(plugin.sensors.map(async (sensor) => {
        const key = `${plugin.id}/${sensor.id}`;
        try {
          const value = await evaluateSensor(sensor);
          latestReadings[key] = { value, error: null, updatedAt: now };
          if (value != null) numericMap[key] = value;
        } catch (error) {
          latestReadings[key] = { value: null, error: error.message, updatedAt: now };
        }
      }));
    }
    return numericMap;
  }

  /** Returns serializable metadata and latest sensor readings for all discovered plugins. */
  function listPlugins() {
    return plugins.map((p) => ({
      id: p.id,
      name: p.name,
      version: p.version || '1.0.0',
      description: p.description || '',
      valid: p.valid,
      error: p.error || null,
      enabled: p.enabled,
      sensors: (p.sensors || []).map((s) => {
        const key = `${p.id}/${s.id}`;
        return {
          ...s,
          key,
          metric: `plugin:${key}`,
          reading: latestReadings[key] || null,
        };
      }),
    }));
  }

  return {
    pluginsDir,
    loadAll,
    installPlugin,
    removePlugin,
    setPluginEnabled,
    getSensorCatalog,
    readAllSensors,
    listPlugins,
    installSamplePlugin: () => installPlugin(SAMPLE_PLUGIN_MANIFEST),
  };
}

module.exports = {
  createPluginManager,
  validatePluginManifest,
  evaluateSensor,
  SAMPLE_PLUGIN_MANIFEST,
};
