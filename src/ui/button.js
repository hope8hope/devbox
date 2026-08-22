/**
 * Buttons and button-shaped controls.
 * @module ui/button
 */

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { copyText } from '../core/clipboard.js';
import { toast } from '../core/toast.js';
import { formatCombo } from '../core/hotkeys.js';

/**
 * @typedef {object} ButtonOptions
 * @property {string} [label]
 * @property {string} [icon]
 * @property {'default'|'primary'|'ghost'|'danger'} [variant]
 * @property {'sm'|'md'} [size]
 * @property {string} [title]
 * @property {string} [combo]     Shortcut appended to the tooltip.
 * @property {boolean} [disabled]
 * @property {boolean} [block]
 * @property {() => void} [onClick]
 */

/**
 * @param {ButtonOptions} options
 * @returns {HTMLButtonElement}
 */
export function button(options) {
  const classes = ['btn'];
  if (options.variant && options.variant !== 'default') classes.push(`btn-${options.variant}`);
  if (options.size === 'sm') classes.push('btn-sm');
  if (!options.label) classes.push('btn-icon');
  if (options.block) classes.push('btn-block');
  const title = options.combo
    ? `${options.title || options.label || ''} (${formatCombo(options.combo)})`.trim()
    : options.title || (options.label ? undefined : options.icon);
  return /** @type {HTMLButtonElement} */ (
    h(
      'button',
      {
        class: classes.join(' '),
        type: 'button',
        title,
        'aria-label': options.label ? undefined : title,
        disabled: options.disabled,
        onclick: options.onClick,
      },
      options.icon ? icon(options.icon, { size: options.size === 'sm' ? 13 : 15 }) : null,
      options.label || null,
    )
  );
}

/**
 * A copy button that confirms in place.
 * @param {() => string | null | undefined} getValue
 * @param {{ label?: string, size?: 'sm'|'md', title?: string, combo?: string, variant?: ButtonOptions['variant'] }} [options]
 * @returns {HTMLButtonElement}
 */
export function copyButton(getValue, options = {}) {
  let timer = 0;
  const element = button({
    icon: 'copy',
    label: options.label,
    size: options.size || 'sm',
    variant: options.variant || 'ghost',
    title: options.title || 'Copy to clipboard',
    combo: options.combo,
    async onClick() {
      const value = getValue();
      if (!value) {
        toast('Nothing to copy', { type: 'error' });
        return;
      }
      const ok = await copyText(value);
      if (!ok) {
        toast('Could not access the clipboard', { type: 'error' });
        return;
      }
      element.replaceChildren(icon('check', { size: options.size === 'md' ? 15 : 13 }));
      if (options.label) element.append('Copied');
      element.classList.add('is-success');
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        element.replaceChildren(icon('copy', { size: options.size === 'md' ? 15 : 13 }));
        if (options.label) element.append(options.label);
        element.classList.remove('is-success');
      }, 1400);
    },
  });
  return element;
}

/**
 * A segmented (radio-style) control.
 * @template T
 * @param {{ value: T, label: string, title?: string }[]} items
 * @param {T} active
 * @param {(value: T) => void} onChange
 * @param {{ accent?: boolean }} [options]
 * @returns {HTMLElement}
 */
export function segmented(items, active, onChange, options = {}) {
  const root = h('div', { class: `segmented${options.accent ? ' is-accent' : ''}`, role: 'group' });
  for (const item of items) {
    root.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: item.value === active ? 'is-active' : '',
          title: item.title,
          'aria-pressed': String(item.value === active),
          onclick: () => onChange(item.value),
        },
        item.label,
      ),
    );
  }
  return root;
}

/**
 * Update which item of a segmented control is active without rebuilding it.
 * @param {HTMLElement} root
 * @param {number} index
 */
export function setSegmentedActive(root, index) {
  [...root.children].forEach((child, i) => {
    child.classList.toggle('is-active', i === index);
    child.setAttribute('aria-pressed', String(i === index));
  });
}
