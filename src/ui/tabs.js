/**
 * A tab strip that swaps panes.
 * @module ui/tabs
 */

import { h, clear } from '../core/dom.js';

/**
 * @typedef {object} TabItem
 * @property {string} id
 * @property {string} label
 * @property {() => Node} render  Called each time the tab is shown.
 */

/**
 * @typedef {object} TabsHandle
 * @property {HTMLElement} el
 * @property {HTMLElement} panes
 * @property {(id: string) => void} select
 * @property {() => string} active
 * @property {() => void} refresh
 */

/**
 * @param {TabItem[]} items
 * @param {{ initial?: string, onChange?: (id: string) => void }} [options]
 * @returns {TabsHandle}
 */
export function tabs(items, options = {}) {
  const strip = h('div.tabs', { role: 'tablist' });
  const panes = h('div', { class: 'tab-panes', style: { flex: '1 1 auto', minHeight: '0', overflow: 'auto' } });
  let activeId = options.initial || (items[0] && items[0].id) || '';

  /** @type {Map<string, HTMLButtonElement>} */
  const buttons = new Map();

  const render = () => {
    const item = items.find((entry) => entry.id === activeId) || items[0];
    clear(panes);
    if (item) panes.appendChild(item.render());
    for (const [id, node] of buttons) {
      node.classList.toggle('is-active', id === activeId);
      node.setAttribute('aria-selected', String(id === activeId));
    }
  };

  for (const item of items) {
    const node = /** @type {HTMLButtonElement} */ (
      h(
        'button',
        {
          class: 'tab',
          type: 'button',
          role: 'tab',
          onclick: () => {
            if (activeId === item.id) return;
            activeId = item.id;
            render();
            if (options.onChange) options.onChange(activeId);
          },
        },
        item.label,
      )
    );
    buttons.set(item.id, node);
    strip.appendChild(node);
  }

  const el = h(
    'div',
    { style: { display: 'flex', flexDirection: 'column', minHeight: '0', height: '100%' } },
    strip,
    panes,
  );
  render();

  return {
    el,
    panes,
    select(id) {
      activeId = id;
      render();
    },
    active: () => activeId,
    refresh: render,
  };
}
