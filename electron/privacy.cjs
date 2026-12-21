const SENSITIVE_KEY_PATTERN = /(serial|uuid|mac|ip4|ip6|hostname|username|user$|fqdn|asset|productkey|password|token|secret)/i;

const PRIVACY_PRESETS = {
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
    description: 'Redacts all identifiers, network details, running processes, and USB/PCI serials.',
    redactIdentifiers: true,
    redactNetwork: true,
    redactProcesses: true,
    redactStorageSerials: true,
  },
};

/**
 * Recursively clones and redacts sensitive fields from a snapshot value according to privacy options.
 * @param {*} obj - Value to sanitize.
 * @param {object} options - Redaction flags (`redactIdentifiers`, `redactNetwork`, `redactProcesses`, `redactStorageSerials`).
 * @param {string} [parentKey=''] - Enclosing property name for context-aware redaction.
 * @returns {*} Sanitized copy of the input value.
 */
function sanitizeValue(obj, options, parentKey = '') {
  if (obj == null) return obj;
  if (Array.isArray(obj)) {
    if (options.redactProcesses && (parentKey === 'applications' || parentKey === 'processes')) {
      return [];
    }
    return obj.map((item) => sanitizeValue(item, options, parentKey));
  }
  if (typeof obj !== 'object') return obj;
  if (obj instanceof Date) return obj.toISOString();

  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    if (options.redactProcesses && (key === 'applications' || key === 'processes')) {
      out[key] = [];
      continue;
    }
    if (options.redactNetwork && /^(ip4|ip6|mac|gateway|dns|ssid|bssid|ifaceName)$/i.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (options.redactStorageSerials && /^(serial|serialNum|serialNumber|wwn)$/i.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (options.redactIdentifiers && SENSITIVE_KEY_PATTERN.test(key)) {
      if (value != null && value !== '') {
        out[key] = '[REDACTED]';
        continue;
      }
    }
    out[key] = sanitizeValue(value, options, key);
  }
  return out;
}

/**
 * Applies a privacy preset or custom redaction flags to a hardware snapshot.
 */
function redactSnapshot(snapshot, presetOrOptions = 'standard') {
  if (!snapshot) return null;
  const opts = typeof presetOrOptions === 'string'
    ? (PRIVACY_PRESETS[presetOrOptions] || PRIVACY_PRESETS.standard)
    : { ...PRIVACY_PRESETS.standard, ...presetOrOptions };

  const sanitized = sanitizeValue(snapshot, opts);
  return {
    ...sanitized,
    privacyMeta: {
      preset: typeof presetOrOptions === 'string' ? presetOrOptions : 'custom',
      redactedAt: new Date().toISOString(),
      options: {
        redactIdentifiers: Boolean(opts.redactIdentifiers),
        redactNetwork: Boolean(opts.redactNetwork),
        redactProcesses: Boolean(opts.redactProcesses),
        redactStorageSerials: Boolean(opts.redactStorageSerials),
      },
    },
  };
}

module.exports = { PRIVACY_PRESETS, redactSnapshot };
