/**
 * Command palette (Cmd/Ctrl+K): jump to a tool or run a global command.
 * @module shell/palette
 */

import { h, clear, on } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { formatCombo } from '../core/hotkeys.js';
import { TOOLS } from '../tools/registry.js';

/**
 * @typedef {object} Command
 * @property {string} id
 * @property {string} name
 * @property {string} [tagline]
 * @property {string} icon
 * @property {string[]} [keywords]
 * @property {string} [combo]
 * @property {() => void} run
 */

let openInstance = null;

/**
 * Open the palette. Calling it again while open just refocuses.
 * @param {{ commands?: Command[], navigate: (id: string) => void }} options
 */
export function openPalette(options) {
  if (openInstance) {
    openInstance.focus();
    return openInstance;
  }

  /** @type {Command[]} */
  const commands = [
    ...TOOLS.map((tool) => ({
      id: `tool:${tool.id}`,
      name: tool.name,
      tagline: tool.tagline,
      icon: tool.icon,
      keywords: tool.keywords,
      run: () => options.navigate(tool.id),
    })),
    ...(options.commands || []),
  ];

  let filtered = commands;
  let active = 0;

  const list = h('div.palette-list', { role: 'listbox' });
  const searchInput = /** @type {HTMLInputElement} */ (
    h('input', {
      type: 'text',
      placeholder: 'Search tools and commands…',
      'aria-label': 'Search tools and commands',
      autocomplete: 'off',
      spellcheck: 'false',
      oninput: () => {
        filter(searchInput.value);
      },
    })
  );

  /** @param {string} query */
  function filter(query) {
    const text = query.trim().toLowerCase();
    filtered = !text
      ? commands
      : commands
          .map((command) => {
            const haystack = [command.name, command.tagline || '', ...(command.keywords || [])]
              .join(' ')
              .toLowerCase();
            let score = 0;
            if (command.name.toLowerCase().startsWith(text)) score += 100;
            if (haystack.includes(text)) score += 30;
            if (fuzzy(command.name.toLowerCase(), text)) score += 10;
            return { command, score };
          })
          .filter((entry) => entry.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((entry) => entry.command);
    active = 0;
    renderList();
  }

  function renderList() {
    clear(list);
    if (!filtered.length) {
      list.appendChild(
        h('div', { class: 'empty', style: { minHeight: '120px' } }, h('div.empty-title', null, 'No matches')),
      );
      return;
    }
    filtered.forEach((command, index) => {
      list.appendChild(
        h(
          'button',
          {
            class: `palette-item${index === active ? ' is-active' : ''}`,
            type: 'button',
            role: 'option',
            'aria-selected': String(index === active),
            onmousemove: () => {
              if (active === index) return;
              active = index;
              renderList();
            },
            onclick: () => choose(index),
          },
          icon(command.icon, { size: 16 }),
          h(
            'div',
            { style: { minWidth: '0' } },
            h('div.palette-name', null, command.name),
            command.tagline ? h('div.palette-tagline', null, command.tagline) : null,
          ),
          command.combo ? h('span', { class: 'kbd', style: { marginLeft: 'auto' } }, formatCombo(command.combo)) : null,
        ),
      );
    });
    const activeNode = list.children[active];
    if (activeNode instanceof HTMLElement) activeNode.scrollIntoView({ block: 'nearest' });
  }

  /** @param {number} index */
  function choose(index) {
    const command = filtered[index];
    if (!command) return;
    close();
    command.run();
  }

  const overlay = h(
    'div.overlay',
    {
      onclick: (event) => {
        if (event.target === overlay) close();
      },
    },
    h(
      'div.palette',
      { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Command palette' },
      h('div.palette-search', null, icon('search', { size: 17 }), searchInput),
      list,
      h(
        'div.palette-foot',
        null,
        h('span', null, h('span', { class: 'kbd' }, '↑↓'), ' navigate'),
        h('span', null, h('span', { class: 'kbd' }, '↵'), ' open'),
        h('span', null, h('span', { class: 'kbd' }, 'Esc'), ' close'),
      ),
    ),
  );

  const offKeys = on(
    document,
    'keydown',
    (event) => {
      const keyEvent = /** @type {KeyboardEvent} */ (event);
      if (keyEvent.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (keyEvent.key === 'ArrowDown') {
        event.preventDefault();
        active = (active + 1) % Math.max(1, filtered.length);
        renderList();
      } else if (keyEvent.key === 'ArrowUp') {
        event.preventDefault();
        active = (active - 1 + filtered.length) % Math.max(1, filtered.length);
        renderList();
      } else if (keyEvent.key === 'Enter') {
        event.preventDefault();
        choose(active);
      }
    },
    true,
  );

  function close() {
    offKeys();
    overlay.remove();
    openInstance = null;
  }

  renderList();
  document.body.appendChild(overlay);
  searchInput.focus();

  openInstance = { close, focus: () => searchInput.focus() };
  return openInstance;
}

/**
 * Subsequence match, so "b64" finds "Base64".
 * @param {string} text
 * @param {string} query
 * @returns {boolean}
 */
function fuzzy(text, query) {
  let index = 0;
  for (const char of query) {
    index = text.indexOf(char, index);
    if (index === -1) return false;
    index += 1;
  }
  return true;
}
