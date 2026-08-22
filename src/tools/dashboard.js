/**
 * Dashboard: entry point, quick values, and a link to every tool.
 * @module tools/dashboard
 */

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { formatCombo } from '../core/hotkeys.js';
import { formatBytes } from '../core/format.js';
import { keys as storageKeys, usedBytes, isAvailable } from '../core/storage.js';
import { PRIMARY_TOOLS } from './registry.js';
import { panel } from '../ui/panel.js';
import { button, copyButton } from '../ui/button.js';

import { uuidV4 } from '../lib/uuid.js';
import { isoInZone } from '../lib/timestamp.js';
import { settings } from '../core/settings.js';

export const meta = { id: 'dashboard', name: 'Dashboard', tagline: 'Everything at a glance' };

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  const zone = settings.get().timeZone;

  const unixValue = h('span.quick-value');
  const isoValue = h('span.quick-value');
  const localValue = h('span.quick-value');
  let uuid = uuidV4();
  const uuidValue = h('span.quick-value', null, uuid);

  const tick = () => {
    const now = new Date();
    unixValue.textContent = String(Math.floor(now.getTime() / 1000));
    isoValue.textContent = now.toISOString();
    localValue.textContent = isoInZone(now, zone);
  };
  tick();
  const timer = window.setInterval(tick, 1000);

  const quick = panel(
    { title: 'Right now', icon: 'clock' },
    h(
      'div',
      null,
      quickRow('Unix seconds', unixValue, () => unixValue.textContent || ''),
      quickRow('ISO 8601 (UTC)', isoValue, () => isoValue.textContent || ''),
      quickRow(zone, localValue, () => localValue.textContent || ''),
      quickRow(
        'UUID v4',
        uuidValue,
        () => uuid,
        button({
          icon: 'reset',
          size: 'sm',
          variant: 'ghost',
          title: 'Generate another',
          onClick: () => {
            uuid = uuidV4();
            uuidValue.textContent = uuid;
          },
        }),
      ),
    ),
  );

  const recentHost = h('div');
  const storageInfo = h('p', { class: 'faint', style: { fontSize: 'var(--text-xs)' } });

  const privacy = panel(
    { title: 'How your data is handled', icon: 'shield' },
    h(
      'div.stack-sm',
      null,
      h(
        'p',
        { class: 'muted', style: { fontSize: 'var(--text-sm)', lineHeight: '1.55' } },
        'Every tool runs inside this tab. There is no DevBox server, no analytics and no telemetry: ',
        h('strong', { style: { color: 'var(--text)' } }, 'nothing you paste is uploaded'),
        '. JWTs are decoded locally, files are hashed locally, and QR codes are drawn locally.',
      ),
      h(
        'p',
        { class: 'muted', style: { fontSize: 'var(--text-sm)', lineHeight: '1.55' } },
        'The one exception is the HTTP tool, which sends the request you build to the address you type — and says so before it does.',
      ),
      storageInfo,
      h(
        'div',
        { class: 'row wrap', style: { marginTop: '4px' } },
        button({
          label: 'Settings',
          icon: 'settings',
          size: 'sm',
          onClick: () => context.navigate('settings'),
        }),
        button({
          label: 'Run tests',
          icon: 'check',
          size: 'sm',
          variant: 'ghost',
          onClick: () => window.open('tests/index.html', '_blank', 'noopener'),
        }),
      ),
    ),
  );

  const el = h(
    'div.stack',
    null,
    h(
      'section.dash-hero',
      null,
      h(
        'div',
        { style: { minWidth: '0' } },
        h('h2', null, 'A developer toolbox that never phones home'),
        h(
          'p',
          null,
          'Thirteen everyday utilities in one consistent interface: format JSON, decode a token, hash a file, test a regex, build a request. All of it offline, all of it in this tab.',
        ),
        h(
          'div.dash-hero-actions',
          null,
          button({
            label: 'Open command palette',
            icon: 'search',
            variant: 'primary',
            combo: 'mod+k',
            onClick: () => document.dispatchEvent(new CustomEvent('devbox:palette')),
          }),
          button({ label: 'JSON', icon: 'json', onClick: () => context.navigate('json') }),
          button({ label: 'JWT', icon: 'jwt', onClick: () => context.navigate('jwt') }),
          button({ label: 'HTTP', icon: 'http', onClick: () => context.navigate('http') }),
        ),
      ),
    ),
    h(
      'section',
      null,
      h('div.nav-group-label', { style: { paddingLeft: '2px' } }, 'Tools'),
      h(
        'div.grid-cards',
        null,
        ...PRIMARY_TOOLS.filter((tool) => tool.id !== 'dashboard').map((tool, index) =>
          h(
            'a',
            { class: 'tool-card', href: `#/${tool.id}` },
            h(
              'div.tool-card-head',
              null,
              icon(tool.icon, { size: 16 }),
              h('span.tool-card-name', null, tool.name),
              index < 8
                ? h('span', { class: 'kbd tool-card-key' }, formatCombo(`alt+${index + 2}`))
                : null,
            ),
            h('span.tool-card-tagline', null, tool.tagline),
          ),
        ),
      ),
    ),
    h('div', { class: 'split split-2' }, quick.el, privacy.el),
  );

  /**
   * @param {string} label
   * @param {HTMLElement} valueNode
   * @param {() => string} getValue
   * @param {Node} [extra]
   */
  function quickRow(label, valueNode, getValue, extra) {
    return h(
      'div.quick-row',
      null,
      h('span', { class: 'muted', style: { width: '120px', flex: 'none' } }, label),
      valueNode,
      extra || null,
      copyButton(getValue, { title: `Copy ${label}` }),
    );
  }

  function renderStorage() {
    if (!isAvailable()) {
      storageInfo.textContent = 'Local storage is unavailable here, so nothing is being remembered.';
      return;
    }
    const count = storageKeys().length;
    storageInfo.textContent = count
      ? `Stored locally: ${count} key${count === 1 ? '' : 's'}, about ${formatBytes(usedBytes())}. Clear it any time in Settings.`
      : 'Nothing stored locally yet.';
  }
  renderStorage();

  return {
    el,
    actions: [
      button({
        label: 'Keyboard shortcuts',
        icon: 'keyboard',
        size: 'sm',
        variant: 'ghost',
        onClick: () => document.dispatchEvent(new CustomEvent('devbox:shortcuts')),
      }),
    ],
    destroy() {
      window.clearInterval(timer);
    },
  };
}
