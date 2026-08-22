/**
 * Transient status messages.
 * @module core/toast
 */

import { h } from './dom.js';
import { icon } from './icons.js';

/** @type {HTMLElement|null} */
let container = null;

function ensureContainer() {
  if (container && document.body.contains(container)) return container;
  container = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
  document.body.appendChild(container);
  return container;
}

/**
 * Show a toast.
 * @param {string} message
 * @param {{ type?: 'info'|'success'|'error', duration?: number }} [options]
 */
export function toast(message, options = {}) {
  const type = options.type || 'info';
  const duration = options.duration === undefined ? (type === 'error' ? 5200 : 2200) : options.duration;
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'info';
  const node = h(
    'div',
    { class: `toast toast-${type}` },
    icon(iconName, { size: 16 }),
    h('span.toast-text', null, message),
  );
  const root = ensureContainer();
  root.appendChild(node);
  requestAnimationFrame(() => node.classList.add('is-visible'));
  const remove = () => {
    node.classList.remove('is-visible');
    setTimeout(() => node.remove(), 220);
  };
  const timer = setTimeout(remove, duration);
  node.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });
}

/** @param {string} message */
export const toastSuccess = (message) => toast(message, { type: 'success' });
/** @param {string} message */
export const toastError = (message) => toast(message, { type: 'error' });
