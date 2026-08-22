/**
 * Panels: the boxes every tool is built from.
 * @module ui/panel
 */

import { h, replace } from '../core/dom.js';
import { icon } from '../core/icons.js';

/**
 * @typedef {object} PanelOptions
 * @property {string} [title]
 * @property {string} [icon]
 * @property {(Node|null)[]} [tools]   Buttons on the right of the header.
 * @property {(Node|null)[]} [footer]
 * @property {boolean} [flush]         Remove body padding.
 * @property {string} [class]
 */

/**
 * @typedef {object} PanelHandle
 * @property {HTMLElement} el
 * @property {HTMLElement} body
 * @property {HTMLElement|null} foot
 * @property {(...children: (Node|string|null)[]) => void} setFooter
 * @property {(error: boolean) => void} setError
 */

/**
 * @param {PanelOptions} options
 * @param {...(Node|string|null)} children
 * @returns {PanelHandle}
 */
export function panel(options, ...children) {
  const body = h('div', { class: `panel-body${options.flush ? ' is-flush' : ''}` }, ...children);
  const head =
    options.title || (options.tools && options.tools.length)
      ? h(
          'div.panel-head',
          null,
          options.title
            ? h(
                'div.panel-title',
                null,
                options.icon ? icon(options.icon, { size: 14 }) : null,
                options.title,
              )
            : null,
          h('div.panel-tools', null, ...(options.tools || []).filter(Boolean)),
        )
      : null;
  const foot = options.footer ? h('div.panel-foot', null, ...options.footer.filter(Boolean)) : null;
  const el = h('div', { class: `panel${options.class ? ` ${options.class}` : ''}` }, head, body, foot);
  return {
    el,
    body,
    foot,
    setFooter(...nodes) {
      if (!foot) return;
      replace(foot, ...nodes);
    },
    setError(isError) {
      el.classList.toggle('is-error', Boolean(isError));
    },
  };
}
