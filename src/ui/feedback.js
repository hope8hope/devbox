/**
 * Badges, stats, callouts, empty states and error displays.
 * @module ui/feedback
 */

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

/**
 * @param {string} text
 * @param {{ tone?: 'default'|'success'|'warning'|'danger'|'info'|'accent', icon?: string, title?: string }} [options]
 * @returns {HTMLElement}
 */
export function badge(text, options = {}) {
  return h(
    'span',
    { class: `badge${options.tone && options.tone !== 'default' ? ` badge-${options.tone}` : ''}`, title: options.title },
    options.icon ? icon(options.icon, { size: 11 }) : null,
    text,
  );
}

/**
 * @param {string} label
 * @param {string|number} value
 * @param {{ title?: string }} [options]
 * @returns {HTMLElement}
 */
export function stat(label, value, options = {}) {
  return h(
    'div.stat',
    { title: options.title },
    h('span.stat-value', null, String(value)),
    h('span.stat-label', null, label),
  );
}

/**
 * @param {string|Node} message
 * @param {{ tone?: 'info'|'warning'|'danger'|'success', title?: string, icon?: string }} [options]
 * @returns {HTMLElement}
 */
export function callout(message, options = {}) {
  const tone = options.tone || 'info';
  const iconName = options.icon || (tone === 'danger' || tone === 'warning' ? 'alert' : tone === 'success' ? 'shield' : 'info');
  return h(
    'div',
    { class: `callout callout-${tone}` },
    icon(iconName, { size: 15 }),
    h(
      'div.callout-body',
      null,
      options.title ? h('div.callout-title', null, options.title) : null,
      message,
    ),
  );
}

/**
 * @param {{ icon?: string, title: string, hint?: string, action?: Node|null }} options
 * @returns {HTMLElement}
 */
export function emptyState(options) {
  return h(
    'div.empty',
    null,
    h('div.empty-icon', null, icon(options.icon || 'info', { size: 20 })),
    h('div.empty-title', null, options.title),
    options.hint ? h('div.empty-hint', null, options.hint) : null,
    options.action || null,
  );
}

/**
 * Render a parse error with its location and a caret under the offending column.
 * @param {{ message: string, line?: number, column?: number, snippet?: string, hint?: string }} error
 * @returns {HTMLElement}
 */
export function errorBox(error) {
  const where =
    error.line !== undefined && error.column !== undefined
      ? h('code', null, `line ${error.line}:${error.column}`)
      : null;
  const snippet =
    error.snippet && error.column
      ? h(
          'div.error-snippet',
          null,
          `${error.snippet}\n`,
          h('span.error-caret', null, `${' '.repeat(Math.max(0, error.column - 1))}^`),
        )
      : null;
  return h(
    'div',
    null,
    h(
      'div.error-line',
      null,
      icon('alert', { size: 15 }),
      h('div', null, h('div', null, error.message, ' ', where), error.hint ? h('div.faint', null, error.hint) : null),
    ),
    snippet,
  );
}

/**
 * A determinate progress bar.
 * @returns {{ el: HTMLElement, set: (ratio: number) => void }}
 */
export function progressBar() {
  const bar = h('div.progress-bar', { style: { width: '0%' } });
  return {
    el: h('div.progress', null, bar),
    set(ratio) {
      bar.style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`;
    },
  };
}
