/**
 * Form controls.
 * @module ui/field
 */

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

let sequence = 0;
const nextId = (prefix) => `${prefix}-${(sequence += 1)}`;

/**
 * Wrap a control with a label and optional hint.
 * @param {{ label?: string, hint?: string, control: HTMLElement, extra?: Node|null }} options
 * @returns {HTMLElement}
 */
export function field(options) {
  const id = options.control.id || nextId('field');
  options.control.id = id;
  return h(
    'div.field',
    null,
    options.label
      ? h(
          'label.field-label',
          { for: id },
          options.label,
          options.extra ? h('span', { class: 'spacer' }) : null,
          options.extra || null,
        )
      : null,
    options.control,
    options.hint ? h('span.field-hint', null, options.hint) : null,
  );
}

/**
 * Merge a base class list with a caller supplied one.
 * @param {string} base
 * @param {Record<string, any>} props
 * @returns {string}
 */
function mergeClass(base, props) {
  return [base, props.class].filter(Boolean).join(' ');
}

/**
 * @param {Record<string, any>} [props]
 * @returns {HTMLInputElement}
 */
export function input(props = {}) {
  const { mono, class: _ignored, ...rest } = props;
  return /** @type {HTMLInputElement} */ (
    h('input', {
      type: 'text',
      spellcheck: 'false',
      ...rest,
      class: mergeClass(`input${mono ? ' mono' : ''}`, props),
    })
  );
}

/**
 * @param {Record<string, any>} [props]
 * @returns {HTMLTextAreaElement}
 */
export function textarea(props = {}) {
  const { mono, class: _ignored, ...rest } = props;
  return /** @type {HTMLTextAreaElement} */ (
    h('textarea', {
      spellcheck: 'false',
      autocapitalize: 'off',
      autocomplete: 'off',
      autocorrect: 'off',
      ...rest,
      class: mergeClass(`textarea${mono === false ? '' : ' mono'}`, props),
    })
  );
}

/**
 * A borderless editor textarea for panel bodies.
 * @param {Record<string, any>} [props]
 * @returns {HTMLTextAreaElement}
 */
export function editor(props = {}) {
  const { class: _ignored, ...rest } = props;
  return /** @type {HTMLTextAreaElement} */ (
    h('textarea', {
      spellcheck: 'false',
      autocapitalize: 'off',
      autocomplete: 'off',
      autocorrect: 'off',
      wrap: 'off',
      ...rest,
      class: mergeClass('editor', props),
    })
  );
}

/**
 * @param {{ value: string, label: string }[]} options
 * @param {Record<string, any>} [props]
 * @returns {HTMLSelectElement}
 */
export function select(options, props = {}) {
  const { class: _ignored, ...rest } = props;
  const element = /** @type {HTMLSelectElement} */ (
    h('select', { ...rest, class: mergeClass('select', props) })
  );
  for (const option of options) {
    element.appendChild(h('option', { value: option.value }, option.label));
  }
  if (props.value !== undefined) element.value = props.value;
  return element;
}

/**
 * A labelled on/off switch.
 * @param {{ label?: string, checked: boolean, onChange: (checked: boolean) => void, id?: string }} options
 * @returns {HTMLElement}
 */
export function toggle(options) {
  const box = /** @type {HTMLInputElement} */ (
    h('input', {
      type: 'checkbox',
      checked: options.checked,
      id: options.id,
      onchange: (event) => options.onChange(/** @type {HTMLInputElement} */ (event.target).checked),
    })
  );
  return h('label.switch', null, box, h('span.switch-track'), options.label ? h('span', null, options.label) : null);
}

/**
 * Search box with a magnifier.
 * @param {Record<string, any>} [props]
 * @returns {{ root: HTMLElement, input: HTMLInputElement }}
 */
export function searchField(props = {}) {
  const control = input({ type: 'search', ...props });
  return { root: h('div.search-input', null, icon('search', { size: 14 }), control), input: control };
}

/**
 * A number input with sane defaults.
 * @param {Record<string, any>} [props]
 * @returns {HTMLInputElement}
 */
export function numberInput(props = {}) {
  return input({ type: 'number', inputmode: 'numeric', ...props });
}
