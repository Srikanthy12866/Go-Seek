const STORAGE_KEY = 'goseek.accessibility.v1';

export const DEFAULT_A11Y_PREFS = {
  highContrast: false,
  largeText: false,
  reducedMotion: false,
  enhancedFocus: false,
};

export const KEYBOARD_SHORTCUTS = [
  { keys: '/', description: 'Focus hardware parameter search' },
  { keys: 'r', description: 'Refresh current hardware snapshot' },
  { keys: '?', description: 'Open keyboard shortcuts & accessibility panel' },
  { keys: 'Alt + 1', description: 'Go to Overview' },
  { keys: 'Alt + 2', description: 'Go to Telemetry & Thermals' },
  { keys: 'Alt + 3', description: 'Go to Processes' },
  { keys: 'Alt + 4', description: 'Go to Health, Alerts & Network Tests' },
  { keys: 'Alt + 5', description: 'Go to Reports & Comparison' },
  { keys: 'Alt + 6', description: 'Go to Intelligence & Sensor Plugins' },
  { keys: 'Esc', description: 'Close active modal or clear search' },
];

/**
 * Loads persisted accessibility preferences from localStorage, falling back to defaults.
 * @returns {object} Merged accessibility preference flags.
 */
export function loadAccessibilityPrefs() {
  try {
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_A11Y_PREFS };
    return { ...DEFAULT_A11Y_PREFS, ...JSON.parse(raw) };
  } catch (_) {
    return { ...DEFAULT_A11Y_PREFS };
  }
}

/**
 * Saves accessibility preferences to localStorage.
 * @param {object} prefs - Accessibility preference flags to persist.
 * @returns {void}
 */
export function saveAccessibilityPrefs(prefs) {
  try {
    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch (_) {}
}

/**
 * Toggles accessibility CSS classes on the document root element according to preferences.
 * @param {object} prefs - Accessibility preference flags.
 * @returns {void}
 */
export function applyAccessibilityClasses(prefs) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('a11y-high-contrast', Boolean(prefs.highContrast));
  root.classList.toggle('a11y-large-text', Boolean(prefs.largeText));
  root.classList.toggle('a11y-reduced-motion', Boolean(prefs.reducedMotion));
  root.classList.toggle('a11y-enhanced-focus', Boolean(prefs.enhancedFocus));
}
