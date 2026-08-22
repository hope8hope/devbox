/**
 * The left navigation rail.
 * @module shell/sidebar
 */

import { h, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { formatCombo } from '../core/hotkeys.js';
import { PRIMARY_TOOLS, TOOLS, searchTools } from '../tools/registry.js';
import { searchField } from '../ui/field.js';
import { button } from '../ui/button.js';

/**
 * @typedef {object} SidebarHandle
 * @property {HTMLElement} el
 * @property {(id: string) => void} setActive
 * @property {() => void} focusSearch
 */

/**
 * @param {{ onOpenPalette: () => void, onOpenShortcuts: () => void }} options
 * @returns {SidebarHandle}
 */
export function createSidebar(options) {
  const nav = h('nav.sidebar-nav', { 'aria-label': 'Tools' });
  const search = searchField({
    placeholder: 'Search tools',
    'aria-label': 'Search tools',
    oninput: () => render(search.input.value),
    onkeydown: (event) => {
      const keyEvent = /** @type {KeyboardEvent} */ (event);
      if (keyEvent.key === 'Escape') {
        search.input.value = '';
        render('');
        search.input.blur();
      }
      if (keyEvent.key === 'Enter') {
        const first = nav.querySelector('a.nav-item');
        if (first instanceof HTMLAnchorElement) first.click();
      }
    },
  });

  let activeId = '';

  /** @param {string} query */
  function render(query) {
    clear(nav);
    const matches = query ? searchTools(query) : null;
    const primary = matches ? matches.filter((tool) => tool.id !== 'settings') : PRIMARY_TOOLS;
    const settings = TOOLS.find((tool) => tool.id === 'settings');
    const showSettings = !matches || matches.some((tool) => tool.id === 'settings');

    if (!primary.length && !showSettings) {
      nav.appendChild(h('p', { class: 'faint', style: { padding: '12px 8px', fontSize: 'var(--text-sm)' } }, 'No tool matches that.'));
      return;
    }

    if (primary.length) {
      nav.appendChild(h('div.nav-group-label', null, 'Tools'));
      primary.forEach((tool, index) => nav.appendChild(navItem(tool, index)));
    }
    if (showSettings && settings) {
      nav.appendChild(h('div.nav-group-label', null, 'App'));
      nav.appendChild(navItem(settings, -1));
    }
    highlight();
  }

  /**
   * @param {import('../tools/registry.js').ToolEntry} tool
   * @param {number} index
   */
  function navItem(tool, index) {
    const shortcut = index >= 0 && index < 9 ? `alt+${index + 1}` : null;
    return h(
      'a',
      { class: 'nav-item', href: `#/${tool.id}`, 'data-tool': tool.id, title: tool.tagline },
      icon(tool.icon, { size: 16 }),
      h('span', null, tool.name),
      shortcut ? h('span.nav-key', null, formatCombo(shortcut)) : null,
    );
  }

  function highlight() {
    for (const node of nav.querySelectorAll('.nav-item')) {
      node.classList.toggle('is-active', node.getAttribute('data-tool') === activeId);
    }
  }

  render('');

  const el = h(
    'aside.sidebar',
    null,
    h(
      'div.sidebar-brand',
      null,
      h('div.brand-mark', null, 'D'),
      h(
        'div.brand-text',
        null,
        h('span.brand-name', null, 'DevBox'),
        h('span.brand-sub', null, 'local-first dev tools'),
      ),
    ),
    h('div.sidebar-search', null, search.root),
    nav,
    h(
      'div.sidebar-footer',
      null,
      h(
        'div.privacy-note',
        null,
        icon('shield', { size: 14 }),
        h('span', null, 'Everything runs in this tab'),
      ),
      h(
        'div',
        { class: 'row', style: { gap: '4px' } },
        button({
          icon: 'search',
          label: 'Commands',
          size: 'sm',
          variant: 'ghost',
          combo: 'mod+k',
          onClick: options.onOpenPalette,
        }),
        button({
          icon: 'keyboard',
          size: 'sm',
          variant: 'ghost',
          title: 'Keyboard shortcuts',
          combo: 'shift+/',
          onClick: options.onOpenShortcuts,
        }),
      ),
    ),
  );

  return {
    el,
    setActive(id) {
      activeId = id;
      highlight();
    },
    focusSearch() {
      search.input.focus();
      search.input.select();
    },
  };
}
