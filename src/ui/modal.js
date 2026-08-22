/**
 * Overlay dialogs, with focus trapping and Escape to close.
 * @module ui/modal
 */

import { h, on } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button } from './button.js';

/**
 * @typedef {object} ModalHandle
 * @property {HTMLElement} el
 * @property {() => void} close
 */

/**
 * Open a modal dialog.
 * @param {{ title: string, body: Node, footer?: Node|null, onClose?: () => void, width?: string }} options
 * @returns {ModalHandle}
 */
export function openModal(options) {
  const previouslyFocused = /** @type {HTMLElement|null} */ (document.activeElement);
  const closeButton = button({
    icon: 'close',
    variant: 'ghost',
    size: 'sm',
    title: 'Close (Esc)',
    onClick: () => close(),
  });

  const dialog = h(
    'div',
    { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': options.title, style: options.width ? { width: options.width } : undefined },
    h('div.modal-head', null, h('h2', null, options.title), h('div', { class: 'spacer' }), closeButton),
    h('div.modal-body', null, options.body),
    options.footer || null,
  );

  const overlay = h(
    'div.overlay',
    {
      onclick: (event) => {
        if (event.target === overlay) close();
      },
    },
    dialog,
  );

  const offKey = on(document, 'keydown', (event) => {
    const keyEvent = /** @type {KeyboardEvent} */ (event);
    if (keyEvent.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (keyEvent.key !== 'Tab') return;
    const focusable = dialog.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable.length) return;
    const first = /** @type {HTMLElement} */ (focusable[0]);
    const last = /** @type {HTMLElement} */ (focusable[focusable.length - 1]);
    if (keyEvent.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!keyEvent.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, true);

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    offKey();
    overlay.remove();
    if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus();
    if (options.onClose) options.onClose();
  }

  document.body.appendChild(overlay);
  const autofocus = dialog.querySelector('[autofocus], input, button');
  if (autofocus instanceof HTMLElement) autofocus.focus();

  return { el: overlay, close };
}

/**
 * A confirmation dialog for destructive actions.
 * @param {{ title: string, message: string, confirmLabel?: string, onConfirm: () => void }} options
 */
export function confirmDialog(options) {
  const modal = openModal({
    title: options.title,
    width: '420px',
    body: h('p', { class: 'muted' }, options.message),
    footer: h(
      'div',
      { class: 'modal-head', style: { borderTop: '1px solid var(--border)', borderBottom: '0', justifyContent: 'flex-end' } },
      button({ label: 'Cancel', onClick: () => modal.close() }),
      button({
        label: options.confirmLabel || 'Confirm',
        variant: 'danger',
        icon: 'trash',
        onClick: () => {
          modal.close();
          options.onConfirm();
        },
      }),
    ),
  });
  return modal;
}

/** @param {string} name @returns {SVGElement} */
export const modalIcon = (name) => icon(name, { size: 16 });
