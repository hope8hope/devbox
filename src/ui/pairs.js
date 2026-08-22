/**
 * An editable list of enabled/key/value rows — query parameters, headers.
 *
 * Rows are created and removed individually rather than re-rendered, so typing
 * never loses focus or caret position.
 *
 * @module ui/pairs
 */

import { h, clear } from '../core/dom.js';
import { input } from './field.js';
import { button } from './button.js';

/**
 * @typedef {{ key: string, value: string, enabled: boolean }} Pair
 */

/**
 * @typedef {object} PairEditorHandle
 * @property {HTMLElement} el
 * @property {() => Pair[]} get
 * @property {(pairs: Pair[]) => void} set
 * @property {() => number} activeCount
 */

/**
 * @param {{ keyPlaceholder?: string, valuePlaceholder?: string, onChange?: (pairs: Pair[]) => void, suggestions?: string[], initial?: Pair[] }} [options]
 * @returns {PairEditorHandle}
 */
export function pairEditor(options = {}) {
  /** @type {{ pair: Pair, row: HTMLElement }[]} */
  let rows = [];
  const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } });
  const datalistId = options.suggestions ? `suggest-${Math.random().toString(36).slice(2, 8)}` : undefined;
  const datalist = options.suggestions
    ? h('datalist', { id: datalistId }, ...options.suggestions.map((value) => h('option', { value })))
    : null;

  const collect = () =>
    rows
      .map((entry) => entry.pair)
      .filter((pair) => pair.key.trim() !== '' || pair.value.trim() !== '')
      .map((pair) => ({ ...pair }));

  const emit = () => {
    if (options.onChange) options.onChange(collect());
  };

  /**
   * @param {Pair} pair
   * @returns {HTMLElement}
   */
  function makeRow(pair) {
    const enabled = h('input', {
      type: 'checkbox',
      class: 'checkbox',
      checked: pair.enabled,
      title: 'Include this row in the request',
      onchange: (event) => {
        pair.enabled = /** @type {HTMLInputElement} */ (event.target).checked;
        emit();
      },
    });
    const keyField = input({
      placeholder: options.keyPlaceholder || 'key',
      value: pair.key,
      list: datalistId,
      oninput: (event) => {
        pair.key = /** @type {HTMLInputElement} */ (event.target).value;
        ensureTrailingRow();
        emit();
      },
    });
    const valueField = input({
      placeholder: options.valuePlaceholder || 'value',
      value: pair.value,
      oninput: (event) => {
        pair.value = /** @type {HTMLInputElement} */ (event.target).value;
        ensureTrailingRow();
        emit();
      },
    });
    const row = h(
      'div.pair-row',
      null,
      enabled,
      keyField,
      valueField,
      button({
        icon: 'close',
        variant: 'ghost',
        size: 'sm',
        title: 'Remove row',
        onClick: () => {
          const index = rows.findIndex((entry) => entry.row === row);
          if (index !== -1) {
            rows.splice(index, 1);
            row.remove();
          }
          if (!rows.length) addRow({ key: '', value: '', enabled: true });
          emit();
        },
      }),
    );
    return row;
  }

  /**
   * @param {Pair} pair
   * @param {{ focus?: boolean }} [rowOptions]
   */
  function addRow(pair, rowOptions = {}) {
    const row = makeRow(pair);
    rows.push({ pair, row });
    list.appendChild(row);
    if (rowOptions.focus) {
      const first = row.querySelector('input.input');
      if (first instanceof HTMLElement) first.focus();
    }
  }

  function ensureTrailingRow() {
    const last = rows[rows.length - 1];
    if (last && (last.pair.key.trim() !== '' || last.pair.value.trim() !== '')) {
      addRow({ key: '', value: '', enabled: true });
    }
  }

  /** @param {Pair[]} next */
  function setPairs(next) {
    rows = [];
    clear(list);
    const list_ = next.length ? next : [{ key: '', value: '', enabled: true }];
    for (const pair of list_) addRow({ enabled: true, key: '', value: '', ...pair });
    ensureTrailingRow();
  }

  setPairs(options.initial || []);

  const el = h(
    'div',
    null,
    list,
    datalist,
    h(
      'div',
      { style: { marginTop: '8px' } },
      button({
        icon: 'plus',
        label: 'Add row',
        size: 'sm',
        variant: 'ghost',
        onClick: () => addRow({ key: '', value: '', enabled: true }, { focus: true }),
      }),
    ),
  );

  return {
    el,
    get: collect,
    set(next) {
      setPairs(next);
      emit();
    },
    activeCount: () => collect().filter((pair) => pair.enabled && pair.key.trim() !== '').length,
  };
}
