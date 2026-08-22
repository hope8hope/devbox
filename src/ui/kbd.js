/**
 * Keyboard shortcut display helpers.
 * @module ui/kbd
 */

import { h } from '../core/dom.js';
import { formatCombo } from '../core/hotkeys.js';

/**
 * Render a combo as one or more <kbd> chips.
 * @param {string} combo
 * @returns {HTMLElement}
 */
export function kbd(combo) {
  return h('kbd', null, formatCombo(combo));
}

/**
 * A label with its shortcut, for headers and footers.
 * @param {string} combo
 * @param {string} [label]
 * @returns {HTMLElement}
 */
export function shortcutHint(combo, label) {
  return h('span.shortcut-hint', null, label ? `${label} ` : null, kbd(combo));
}
