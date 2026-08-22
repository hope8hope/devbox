/**
 * The "keyboard shortcuts" dialog, built from whatever is currently registered.
 * @module shell/shortcuts
 */

import { h } from '../core/dom.js';
import { activeBindings, formatCombo } from '../core/hotkeys.js';
import { openModal } from '../ui/modal.js';

/**
 * Show every active shortcut, grouped by scope.
 * @returns {import('../ui/modal.js').ModalHandle}
 */
export function openShortcutsDialog() {
  const groups = activeBindings().filter((group) => group.bindings.length);
  const table = h('table.shortcut-table');

  if (!groups.length) {
    table.appendChild(h('tr', null, h('td', { class: 'muted' }, 'No shortcuts are registered right now.')));
  }

  for (const group of groups) {
    table.appendChild(
      h('tr', null, h('td', { class: 'shortcut-group-title', colspan: '2' }, group.scope)),
    );
    for (const binding of group.bindings) {
      table.appendChild(
        h(
          'tr',
          null,
          h('td', null, binding.label),
          h('td', null, h('kbd', null, formatCombo(binding.combo))),
        ),
      );
    }
  }

  return openModal({
    title: 'Keyboard shortcuts',
    width: '480px',
    body: h(
      'div',
      null,
      table,
      h(
        'p',
        { class: 'faint', style: { marginTop: '16px', fontSize: 'var(--text-sm)' } },
        'Tool shortcuts change with the tool you have open.',
      ),
    ),
  });
}
