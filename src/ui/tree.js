/**
 * Collapsible JSON tree viewer.
 *
 * Children are only built when a node is expanded, and long arrays are paged,
 * so a multi-megabyte document stays responsive.
 *
 * @module ui/tree
 */

import { h, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { valueKind, pathToString } from '../lib/json.js';
import { copyText } from '../core/clipboard.js';
import { toast } from '../core/toast.js';
import { truncate, pluralize } from '../core/format.js';

/** Children rendered before a "show more" row appears. */
const PAGE_SIZE = 200;

/**
 * @param {unknown} value
 * @param {{ expandDepth?: number }} [options]
 * @returns {HTMLElement}
 */
export function jsonTree(value, options = {}) {
  const expandDepth = options.expandDepth === undefined ? 2 : options.expandDepth;
  const root = h('div.tree');
  root.appendChild(buildNode(value, [], 0, expandDepth, true));
  return root;
}

/**
 * @param {unknown} value
 * @param {(string|number)[]} path
 * @param {number} depth
 * @param {number} expandDepth
 * @param {boolean} isRoot
 * @returns {HTMLElement}
 */
function buildNode(value, path, depth, expandDepth, isRoot) {
  const kind = valueKind(value);
  const container = h('div', { class: `tree-node${isRoot ? '' : ' is-nested'}` });
  const key = path.length ? path[path.length - 1] : null;
  const isBranch = kind === 'object' || kind === 'array';

  const row = h('div', { class: `tree-row${isBranch ? ' is-clickable' : ''}` });
  const toggle = h('span.tree-toggle');
  if (isBranch) toggle.appendChild(icon('chevronRight', { size: 12 }));
  row.appendChild(toggle);

  if (key !== null) {
    row.appendChild(
      h('span.tree-key', null, typeof key === 'number' ? `${key}` : JSON.stringify(key)),
    );
    row.appendChild(h('span.tree-colon', null, ':'));
  }

  if (isBranch) {
    const count = kind === 'array' ? /** @type {unknown[]} */ (value).length : Object.keys(/** @type {object} */ (value)).length;
    row.appendChild(h('span.tree-colon', null, kind === 'array' ? '[' : '{'));
    row.appendChild(
      h('span.tree-meta', null, count === 0 ? '' : ` ${pluralize(count, kind === 'array' ? 'item' : 'key')} `),
    );
    row.appendChild(h('span.tree-colon', null, kind === 'array' ? ']' : '}'));
  } else {
    row.appendChild(h('span', { class: `tree-value tok-${kind}` }, formatLeaf(value, kind)));
  }

  const copy = h(
    'button',
    {
      class: 'tree-copy btn btn-ghost btn-sm btn-icon',
      type: 'button',
      title: `Copy ${pathToString(path)}`,
      onclick: async (event) => {
        event.stopPropagation();
        const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
        const ok = await copyText(String(text));
        toast(ok ? `Copied ${pathToString(path)}` : 'Could not copy', { type: ok ? 'success' : 'error' });
      },
    },
    icon('copy', { size: 12 }),
  );
  row.appendChild(copy);
  container.appendChild(row);

  if (!isBranch) return container;

  const childrenHost = h('div', { style: { display: 'none' } });
  container.appendChild(childrenHost);

  let built = false;
  let open = false;

  const setOpen = (next) => {
    open = next;
    toggle.classList.toggle('is-open', open);
    childrenHost.style.display = open ? '' : 'none';
    if (open && !built) {
      built = true;
      renderChildren(childrenHost, value, path, depth, expandDepth);
    }
  };

  row.addEventListener('click', () => setOpen(!open));
  if (depth < expandDepth) setOpen(true);
  return container;
}

/**
 * @param {HTMLElement} host
 * @param {unknown} value
 * @param {(string|number)[]} path
 * @param {number} depth
 * @param {number} expandDepth
 */
function renderChildren(host, value, path, depth, expandDepth) {
  clear(host);
  const entries = Array.isArray(value)
    ? value.map((item, index) => /** @type {[string|number, unknown]} */ ([index, item]))
    : Object.entries(/** @type {object} */ (value));

  let shown = 0;
  const renderPage = () => {
    const end = Math.min(entries.length, shown + PAGE_SIZE);
    for (let i = shown; i < end; i += 1) {
      const [childKey, childValue] = entries[i];
      host.appendChild(buildNode(childValue, [...path, childKey], depth + 1, expandDepth, false));
    }
    shown = end;
    if (more) more.remove();
    if (shown < entries.length) {
      more = h(
        'button',
        {
          class: 'btn btn-ghost btn-sm',
          type: 'button',
          style: { margin: '2px 0 2px 14px' },
          onclick: renderPage,
        },
        `Show ${Math.min(PAGE_SIZE, entries.length - shown)} more of ${entries.length}`,
      );
      host.appendChild(more);
    }
  };
  /** @type {HTMLElement|null} */
  let more = null;
  renderPage();
}

/**
 * @param {unknown} value
 * @param {string} kind
 * @returns {string}
 */
function formatLeaf(value, kind) {
  if (kind === 'string') {
    const text = /** @type {string} */ (value);
    return text.length > 160 ? `"${truncate(text, 160)}"` : JSON.stringify(text);
  }
  return String(value);
}
