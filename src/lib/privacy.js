const SENSITIVE_KEY_PATTERN = /(serial|uuid|mac|ip4|ip6|hostname|username|user$|fqdn|asset|productkey|password|token|secret)/i;

export const PRIVACY_PRESETS = {
  full: {
    label: 'Full (Unredacted)',
    description: 'Includes all collected telemetry fields for local archival.',
    redactIdentifiers: false,
    redactNetwork: false,
    redactProcesses: false,
    redactStorageSerials: false,
  },
  standard: {
    label: 'Standard Share (Recommended)',
    description: 'Redacts serial numbers, MAC/IP addresses, hostnames, and usernames.',
    redactIdentifiers: true,
    redactNetwork: true,
    redactProcesses: false,
    redactStorageSerials: true,
  },
  strict: {
    label: 'Strict Anonymous',
    description: 'Redacts identifiers, network addresses, running processes, and storage serials.',
    redactIdentifiers: true,
    redactNetwork: true,
    redactProcesses: true,
    redactStorageSerials: true,
  },
};

/**
 * Recursively clones and redacts sensitive fields from a snapshot value according to options.
 * @param {*} obj - Value to sanitize.
 * @param {object} options - Redaction flags.
 * @param {string} [parentKey=''] - Parent property name for context.
 * @param {{redactedFields: number}} [stats] - Mutable counter tracking redacted fields.
 * @returns {*} Sanitized copy of the input value.
 */
function sanitizeValue(obj, options, parentKey = '', stats = { redactedFields: 0 }) {
  if (obj == null) return obj;
  if (Array.isArray(obj)) {
    if (options.redactProcesses && (parentKey === 'applications' || parentKey === 'processes')) {
      if (obj.length) stats.redactedFields += obj.length;
      return [];
    }
    return obj.map((item) => sanitizeValue(item, options, parentKey, stats));
  }
  if (typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj.toISOString();

  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    if (options.redactProcesses && (key === 'applications' || key === 'processes')) {
      if (Array.isArray(value) && value.length) stats.redactedFields += value.length;
      out[key] = [];
      continue;
    }
    if (options.redactNetwork && /^(ip4|ip6|mac|gateway|dns|ssid|bssid|ifaceName)$/i.test(key)) {
      if (value != null && value !== '') stats.redactedFields += 1;
      out[key] = '[REDACTED]';
      continue;
    }
    if (options.redactStorageSerials && /^(serial|serialNum|serialNumber|wwn)$/i.test(key)) {
      if (value != null && value !== '') stats.redactedFields += 1;
      out[key] = '[REDACTED]';
      continue;
    }
    if (options.redactIdentifiers && SENSITIVE_KEY_PATTERN.test(key)) {
      if (value != null && value !== '') {
        stats.redactedFields += 1;
        out[key] = '[REDACTED]';
        continue;
      }
    }
    out[key] = sanitizeValue(value, options, key, stats);
  }
  return out;
}

/**
 * Produces a privacy-redacted copy of a hardware snapshot with redaction metadata.
 * @param {object|null} snapshot - Hardware snapshot to redact.
 * @param {string|object} [presetOrOptions='standard'] - Preset name or custom redaction options.
 * @returns {{data: object|null, redactedFields: number}} Redacted snapshot and count of redacted fields.
 */
export function redactSnapshot(snapshot, presetOrOptions = 'standard') {
  if (!snapshot) return { data: null, redactedFields: 0 };
  const opts = typeof presetOrOptions === 'string'
    ? (PRIVACY_PRESETS[presetOrOptions] || PRIVACY_PRESETS.standard)
    : { ...PRIVACY_PRESETS.standard, ...presetOrOptions };

  const stats = { redactedFields: 0 };
  const sanitized = sanitizeValue(snapshot, opts, '', stats);
  return {
    data: {
      ...sanitized,
      privacyMeta: {
        preset: typeof presetOrOptions === 'string' ? presetOrOptions : 'custom',
        redactedAt: new Date().toISOString(),
        redactedFields: stats.redactedFields,
        options: {
          redactIdentifiers: Boolean(opts.redactIdentifiers),
          redactNetwork: Boolean(opts.redactNetwork),
          redactProcesses: Boolean(opts.redactProcesses),
          redactStorageSerials: Boolean(opts.redactStorageSerials),
        },
      },
    },
    redactedFields: stats.redactedFields,
  };
}
