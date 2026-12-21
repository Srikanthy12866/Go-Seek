const fs = require('node:fs');
const path = require('node:path');
const { redactSnapshot } = require('./privacy.cjs');

const DEFAULT_SCHEDULE_CONFIG = {
  enabled: false,
  intervalMinutes: 60,
  format: 'json', // 'json' | 'markdown'
  privacyPreset: 'standard',
  maxReports: 30,
};

/**
 * Validates and clamps a user-supplied report schedule configuration.
 * @param {object} [input={}] - Raw schedule configuration.
 * @returns {object} Normalized schedule configuration.
 */
function normalizeScheduleConfig(input = {}) {
  return {
    enabled: Boolean(input.enabled),
    intervalMinutes: Math.min(Math.max(Number(input.intervalMinutes) || 60, 1), 10080),
    format: input.format === 'markdown' ? 'markdown' : 'json',
    privacyPreset: ['full', 'standard', 'strict'].includes(input.privacyPreset) ? input.privacyPreset : 'standard',
    maxReports: Math.min(Math.max(Number(input.maxReports) || 30, 1), 500),
  };
}

/**
 * Renders a redacted hardware snapshot into a human-readable Markdown diagnostic report.
 * @param {object} snapshot - Hardware snapshot object.
 * @returns {string} Markdown report content.
 */
function formatMarkdownReport(snapshot) {
  const lines = [
    '# Go Seek Diagnostic Report',
    '',
    `- **Captured:** ${new Date(snapshot.capturedAt || Date.now()).toISOString()}`,
    `- **OS:** ${snapshot.operatingSystem || 'Unknown'}`,
    `- **Architecture:** ${snapshot.architecture || 'Unknown'}`,
    `- **Privacy Preset:** ${snapshot.privacyMeta?.preset || 'full'}`,
    '',
    '## CPU & Compute',
    `- **Processor:** ${snapshot.soc?.name || 'Not reported'}`,
    `- **Cores:** ${snapshot.cpu?.physicalCores ?? 'N/A'} physical / ${snapshot.cpu?.logicalCores ?? 'N/A'} logical`,
    `- **Average Clock:** ${snapshot.cpu?.averageSpeedGhz != null ? `${snapshot.cpu.averageSpeedGhz} GHz` : 'N/A'}`,
    `- **Utilization:** ${snapshot.cpu?.utilizationPercent != null ? `${snapshot.cpu.utilizationPercent}%` : 'N/A'}`,
    `- **Temperature:** ${snapshot.cpu?.temperatureC != null ? `${snapshot.cpu.temperatureC} °C` : 'N/A'}`,
    '',
    '## Memory',
    `- **Total:** ${snapshot.memory?.totalBytes ? `${(snapshot.memory.totalBytes / 1024 ** 3).toFixed(2)} GB` : 'N/A'}`,
    `- **Available:** ${snapshot.memory?.availableBytes ? `${(snapshot.memory.availableBytes / 1024 ** 3).toFixed(2)} GB` : 'N/A'}`,
    '',
    '## Storage Disks',
    ...(snapshot.storage?.disks?.length
      ? snapshot.storage.disks.map((d) => `- **${d.name || 'Disk'}** (${d.type || 'Unknown'}, ${d.smartStatus || 'SMART N/A'})`)
      : ['- None reported']),
    '',
    '## Battery',
    snapshot.battery?.hasBattery
      ? `- **Charge:** ${snapshot.battery.percent ?? 'N/A'}% (${snapshot.battery.isCharging ? 'Charging' : 'Discharging'})`
      : '- No battery reported',
    '',
  ];
  return lines.join('\n');
}

/**
 * Scheduled diagnostic report runner. Writes redacted snapshots to `reportsDir`
 * on a recurring interval and prunes old reports beyond `maxReports`.
 */
function createReportScheduler({
  reportsDir,
  store,
  getSnapshot,
  onReportCreated = () => {},
}) {
  let timer = null;

  const getConfig = () => normalizeScheduleConfig(store.get('reportSchedule', DEFAULT_SCHEDULE_CONFIG));

  const ensureDir = () => {
    fs.mkdirSync(reportsDir, { recursive: true, mode: 0o700 });
  };

  /** Lists saved diagnostic reports in `reportsDir` sorted newest first. */
  function listReports() {
    try {
      if (!fs.existsSync(reportsDir)) return [];
      const files = fs.readdirSync(reportsDir)
        .filter((name) => name.startsWith('goseek-report-') && (name.endsWith('.json') || name.endsWith('.md')))
        .map((name) => {
          const fullPath = path.join(reportsDir, name);
          const stat = fs.statSync(fullPath);
          return {
            filename: name,
            path: fullPath,
            format: name.endsWith('.md') ? 'markdown' : 'json',
            sizeBytes: stat.size,
            createdAt: stat.mtimeMs,
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      return files;
    } catch (_) {
      return [];
    }
  }

  /** Deletes oldest saved reports beyond `maxReports`. */
  function pruneReports(maxReports) {
    const reports = listReports();
    if (reports.length <= maxReports) return;
    reports.slice(maxReports).forEach((r) => {
      try { fs.unlinkSync(r.path); } catch (_) {}
    });
  }

  /** Captures, redacts, and writes a diagnostic report immediately, then prunes old reports. */
  async function runNow(overrideConfig = null) {
    const config = overrideConfig ? normalizeScheduleConfig({ ...getConfig(), ...overrideConfig }) : getConfig();
    ensureDir();
    const raw = await getSnapshot();
    const redacted = redactSnapshot(raw, config.privacyPreset);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const ext = config.format === 'markdown' ? 'md' : 'json';
    const filename = `goseek-report-${stamp}.${ext}`;
    const fullPath = path.join(reportsDir, filename);
    const content = config.format === 'markdown'
      ? formatMarkdownReport(redacted)
      : JSON.stringify(redacted, null, 2);

    fs.writeFileSync(fullPath, content, { encoding: 'utf8', mode: 0o600 });
    pruneReports(config.maxReports);

    const meta = {
      filename,
      path: fullPath,
      format: config.format,
      privacyPreset: config.privacyPreset,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      createdAt: Date.now(),
    };
    store.set('lastScheduledReportAt', meta.createdAt);
    onReportCreated(meta);
    return meta;
  }

  /** Reads a saved diagnostic report file by basename, returning `null` if invalid or missing. */
  function readReport(filename) {
    const safeName = path.basename(String(filename || ''));
    if (!safeName.startsWith('goseek-report-')) return null;
    const fullPath = path.join(reportsDir, safeName);
    if (!fs.existsSync(fullPath)) return null;
    return {
      filename: safeName,
      format: safeName.endsWith('.md') ? 'markdown' : 'json',
      content: fs.readFileSync(fullPath, 'utf8'),
    };
  }

  /** Deletes a saved diagnostic report file by basename, returning `true` if removed. */
  function deleteReport(filename) {
    const safeName = path.basename(String(filename || ''));
    if (!safeName.startsWith('goseek-report-')) return false;
    const fullPath = path.join(reportsDir, safeName);
    if (!fs.existsSync(fullPath)) return false;
    fs.unlinkSync(fullPath);
    return true;
  }

  /** Resets the recurring report interval timer based on the current schedule configuration. */
  function reschedule() {
    if (timer) { clearInterval(timer); timer = null; }
    const config = getConfig();
    if (!config.enabled) return;
    timer = setInterval(() => {
      runNow().catch(() => {});
    }, config.intervalMinutes * 60 * 1000);
    if (typeof timer.unref === 'function') timer.unref();
  }

  /** Saves a normalized schedule configuration and restarts the timer. */
  function setConfig(next) {
    const normalized = normalizeScheduleConfig(next);
    store.set('reportSchedule', normalized);
    reschedule();
    return normalized;
  }

  return {
    getConfig,
    setConfig,
    start: reschedule,
    stop() { if (timer) clearInterval(timer); timer = null; },
    runNow,
    listReports,
    readReport,
    deleteReport,
    reportsDir,
  };
}

module.exports = {
  DEFAULT_SCHEDULE_CONFIG,
  normalizeScheduleConfig,
  formatMarkdownReport,
  createReportScheduler,
};
