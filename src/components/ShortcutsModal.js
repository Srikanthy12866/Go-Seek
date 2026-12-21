import React from 'react';
import { KEYBOARD_SHORTCUTS } from '../lib/accessibility';

/**
 * Modal for toggling visual accessibility preferences and viewing available keyboard shortcuts.
 * @param {{ isOpen: boolean, onClose: Function, prefs: Object, onChangePrefs: Function }} props
 */
export default function ShortcutsModal({ isOpen, onClose, prefs, onChangePrefs }) {
  if (!isOpen) return null;

  const toggle = (key) => {
    onChangePrefs({ ...prefs, [key]: !prefs[key] });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="a11y-modal-title"
      onClick={onClose}
    >
      <div className="modal-card a11y-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="a11y-modal-title">Accessibility &amp; Keyboard Shortcuts</h2>
            <p className="modal-subtitle">Tune visual accessibility preferences and navigate Go Seek hands-free.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close accessibility modal">✕</button>
        </div>

        <div className="a11y-grid">
          <section className="a11y-section">
            <h3>Accessibility Mode</h3>
            <label className="toggle-row">
              <span>
                <strong>High-contrast theme</strong>
                <small>Boosts foreground/background contrast and border visibility.</small>
              </span>
              <input
                type="checkbox"
                checked={Boolean(prefs.highContrast)}
                onChange={() => toggle('highContrast')}
              />
            </label>
            <label className="toggle-row">
              <span>
                <strong>Larger text scale</strong>
                <small>Increases base typography size for easier readability.</small>
              </span>
              <input
                type="checkbox"
                checked={Boolean(prefs.largeText)}
                onChange={() => toggle('largeText')}
              />
            </label>
            <label className="toggle-row">
              <span>
                <strong>Reduce motion</strong>
                <small>Disables transitions and hover animations across panels.</small>
              </span>
              <input
                type="checkbox"
                checked={Boolean(prefs.reducedMotion)}
                onChange={() => toggle('reducedMotion')}
              />
            </label>
            <label className="toggle-row">
              <span>
                <strong>Enhanced keyboard focus ring</strong>
                <small>Shows high-visibility focus outlines on interactive controls.</small>
              </span>
              <input
                type="checkbox"
                checked={Boolean(prefs.enhancedFocus)}
                onChange={() => toggle('enhancedFocus')}
              />
            </label>
          </section>

          <section className="a11y-section">
            <h3>Keyboard Shortcuts</h3>
            <div className="shortcuts-list">
              {KEYBOARD_SHORTCUTS.map((item) => (
                <div key={item.keys} className="shortcut-row">
                  <kbd className="kbd-pill">{item.keys}</kbd>
                  <span>{item.description}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
