/**
 * Settings: appearance, defaults, the optional proxy, and local data.
 * @module tools/settings
 */

import { h, replace } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/toast.js';
import { formatBytes } from '../core/format.js';
import { settings, updateSettings, resetSettings } from '../core/settings.js';
import { clearAll as clearStorage, keys as storageKeys, usedBytes, isAvailable } from '../core/storage.js';
import { timeZoneList } from '../lib/timestamp.js';
import { TOOLS } from './registry.js';
import { panel } from '../ui/panel.js';
import { select, toggle, input as textInput, numberInput } from '../ui/field.js';
import { button, segmented } from '../ui/button.js';
import { badge, callout } from '../ui/feedback.js';
import { confirmDialog } from '../ui/modal.js';

export const meta = { id: 'settings', name: 'Settings', tagline: 'Appearance, defaults, local data' };

const ACCENTS = [
  { id: 'blue', color: 'var(--accent-blue)' },
  { id: 'violet', color: 'var(--accent-violet)' },
  { id: 'green', color: 'var(--accent-green)' },
  { id: 'amber', color: 'var(--accent-amber)' },
  { id: 'rose', color: 'var(--accent-rose)' },
];

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  const storageHost = h('div');

  /**
   * @param {string} name
   * @param {string} description
   * @param {Node} control
   */
  function row(name, description, control) {
    return h(
      'div.setting-row',
      null,
      h('div.setting-info', null, h('div.setting-name', null, name), h('div.setting-desc', null, description)),
      h('div.setting-control', null, control),
    );
  }

  const current = () => settings.get();

  const themeSwitch = segmented(
    [
      { value: 'system', label: 'System' },
      { value: 'dark', label: 'Dark' },
      { value: 'light', label: 'Light' },
    ],
    current().theme,
    (value) => {
      updateSettings({ theme: /** @type {any} */ (value) });
      syncSegmented(themeSwitch, ['system', 'dark', 'light'], current().theme);
    },
  );

  const densitySwitch = segmented(
    [
      { value: 'comfortable', label: 'Comfortable' },
      { value: 'compact', label: 'Compact' },
    ],
    current().density,
    (value) => {
      updateSettings({ density: /** @type {any} */ (value) });
      syncSegmented(densitySwitch, ['comfortable', 'compact'], current().density);
    },
  );

  const accentRow = h(
    'div.swatch-row',
    null,
    ...ACCENTS.map((accent) =>
      h('button', {
        class: `swatch${current().accent === accent.id ? ' is-active' : ''}`,
        type: 'button',
        title: accent.id,
        'aria-label': `${accent.id} accent`,
        style: { background: accent.color },
        'data-accent': accent.id,
        onclick: () => {
          updateSettings({ accent: /** @type {any} */ (accent.id) });
          for (const node of accentRow.children) {
            node.classList.toggle('is-active', node.getAttribute('data-accent') === accent.id);
          }
        },
      }),
    ),
  );

  const fontSizeInput = numberInput({
    value: String(current().fontSize),
    min: '11',
    max: '20',
    style: { width: '76px' },
    oninput: (event) => updateSettings({ fontSize: Number(/** @type {HTMLInputElement} */ (event.target).value) }),
  });

  const indentSelect = select(
    [
      { value: '2', label: '2 spaces' },
      { value: '4', label: '4 spaces' },
      { value: 'tab', label: 'Tab' },
    ],
    {
      value: String(current().jsonIndent),
      style: { width: 'auto' },
      onchange: (event) => {
        const value = /** @type {HTMLSelectElement} */ (event.target).value;
        updateSettings({ jsonIndent: value === 'tab' ? 'tab' : Number(value) });
      },
    },
  );

  const zoneSelect = select(
    timeZoneList().map((value) => ({ value, label: value })),
    {
      value: current().timeZone,
      style: { maxWidth: '240px' },
      onchange: (event) => updateSettings({ timeZone: /** @type {HTMLSelectElement} */ (event.target).value }),
    },
  );

  const proxyInput = textInput({
    value: current().proxyUrl,
    placeholder: 'http://127.0.0.1:8787/proxy',
    mono: true,
    style: { minWidth: '260px' },
    oninput: (event) => updateSettings({ proxyUrl: /** @type {HTMLInputElement} */ (event.target).value }),
  });

  const appearance = panel(
    { title: 'Appearance', icon: 'sun' },
    h(
      'div',
      null,
      row('Theme', 'System follows your operating system setting.', themeSwitch),
      row('Accent', 'Used for highlights, focus rings and the active tool.', accentRow),
      row('Density', 'Compact tightens padding so more fits on screen.', densitySwitch),
      row('Editor font size', 'Applies to every code and text area.', h('div', { class: 'row' }, fontSizeInput, h('span', { class: 'faint' }, 'px'))),
    ),
  );

  const defaults = panel(
    { title: 'Defaults', icon: 'settings' },
    h(
      'div',
      null,
      row('JSON indentation', 'The starting indent for the JSON tool.', indentSelect),
      row('Time zone', 'Used by the timestamp, JWT and UUID tools.', zoneSelect),
      row(
        'Live update',
        'Re-run tools as you type. Turn it off if you work with very large documents.',
        toggle({ label: '', checked: current().liveUpdate, onChange: (checked) => updateSettings({ liveUpdate: checked }) }),
      ),
      row(
        'Wrap long output',
        'Soft-wrap result panes instead of scrolling sideways.',
        toggle({ label: '', checked: current().wrapOutput, onChange: (checked) => updateSettings({ wrapOutput: checked }) }),
      ),
    ),
  );

  const privacy = panel(
    { title: 'Privacy and local data', icon: 'shield' },
    h(
      'div',
      null,
      callout(
        'DevBox has no backend. Settings and recent inputs are kept in this browser’s local storage and never leave the machine.',
        { tone: 'success', title: 'Nothing is uploaded' },
      ),
      row(
        'Remember recent inputs',
        'Keeps the last few inputs per tool so you can pick up where you left off. Tokens and credentials are never stored.',
        toggle({ label: '', checked: current().saveHistory, onChange: (checked) => updateSettings({ saveHistory: checked }) }),
      ),
      storageHost,
    ),
  );

  const proxy = panel(
    { title: 'HTTP proxy (optional)', icon: 'http' },
    h(
      'div',
      null,
      callout(
        h(
          'div',
          null,
          h('div', null, 'By default the HTTP tool sends requests straight from this page, so the browser’s CORS rules apply. For APIs that do not send CORS headers you can run the bundled proxy on your own machine:'),
          h('pre', { class: 'code-view', style: { marginTop: '8px', padding: '8px' } }, 'node server/proxy.mjs'),
          h('div', null, 'It refuses to reach private and loopback addresses, resolves DNS before connecting, and re-checks every redirect.'),
        ),
        { tone: 'info', title: 'When you need it' },
      ),
      row(
        'Route requests through the proxy',
        'Only affects the HTTP tool. Leave it off unless the proxy is running.',
        toggle({ label: '', checked: current().useProxy, onChange: (checked) => updateSettings({ useProxy: checked }) }),
      ),
      row('Proxy endpoint', 'Where the proxy is listening.', proxyInput),
      row(
        'Check it',
        'Ask the proxy whether it is alive.',
        button({
          label: 'Test connection',
          icon: 'play',
          size: 'sm',
          onClick: () => testProxy(),
        }),
      ),
    ),
  );

  const about = panel(
    { title: 'About', icon: 'info' },
    h(
      'div.stack-sm',
      null,
      h(
        'div',
        { class: 'row wrap', style: { gap: '6px' } },
        badge('DevBox 1.0.0', { tone: 'accent' }),
        badge(`${TOOLS.length} tools`),
        badge('zero dependencies'),
        badge('MIT licensed'),
      ),
      h(
        'p',
        { class: 'muted', style: { fontSize: 'var(--text-sm)', lineHeight: '1.55' } },
        'DevBox is plain HTML, CSS and ES modules. No build step, no framework, no package manager — open the folder, serve it, done.',
      ),
      h(
        'div',
        { class: 'row wrap' },
        button({
          label: 'Run the test suite',
          icon: 'check',
          size: 'sm',
          onClick: () => window.open('tests/index.html', '_blank', 'noopener'),
        }),
        button({
          label: 'Keyboard shortcuts',
          icon: 'keyboard',
          size: 'sm',
          variant: 'ghost',
          onClick: () => document.dispatchEvent(new CustomEvent('devbox:shortcuts')),
        }),
      ),
    ),
  );

  const el = h(
    'div.stack',
    null,
    h('div', { class: 'split split-2', style: { alignItems: 'start' } }, appearance.el, defaults.el),
    h('div', { class: 'split split-2', style: { alignItems: 'start' } }, privacy.el, proxy.el),
    about.el,
  );

  /**
   * @param {HTMLElement} root
   * @param {string[]} values
   * @param {string} active
   */
  function syncSegmented(root, values, active) {
    [...root.children].forEach((child, index) => child.classList.toggle('is-active', values[index] === active));
  }

  async function testProxy() {
    const url = current().proxyUrl.trim();
    if (!url) return toast('Set the proxy endpoint first', { type: 'error' });
    const base = url.replace(/\/proxy\/?$/, '');
    try {
      const response = await fetch(`${base}/health`, { method: 'GET' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const info = await response.json().catch(() => ({}));
      toast(`Proxy is up${info.version ? ` (v${info.version})` : ''}`, { type: 'success' });
    } catch (error) {
      toast(`No answer from ${base} — is it running?`, { type: 'error' });
    }
  }

  function renderStorage() {
    const count = storageKeys().length;
    replace(
      storageHost,
      h(
        'div.setting-row',
        null,
        h(
          'div.setting-info',
          null,
          h('div.setting-name', null, 'Stored data'),
          h(
            'div.setting-desc',
            null,
            isAvailable()
              ? count
                ? `${count} key${count === 1 ? '' : 's'} using about ${formatBytes(usedBytes())}.`
                : 'Nothing stored yet.'
              : 'Local storage is blocked in this context, so nothing is being saved.',
          ),
        ),
        h(
          'div.setting-control',
          null,
          button({
            label: 'Reset settings',
            icon: 'reset',
            size: 'sm',
            onClick: () =>
              confirmDialog({
                title: 'Reset settings?',
                message: 'Appearance and defaults go back to how they shipped. Recent inputs are kept.',
                confirmLabel: 'Reset',
                onConfirm: () => {
                  resetSettings();
                  toast('Settings reset');
                  context.navigate('settings');
                },
              }),
          }),
          button({
            label: 'Erase all local data',
            icon: 'trash',
            variant: 'danger',
            size: 'sm',
            onClick: () =>
              confirmDialog({
                title: 'Erase all DevBox data?',
                message: 'Settings and every tool’s recent inputs are deleted from this browser. This cannot be undone.',
                confirmLabel: 'Erase everything',
                onConfirm: () => {
                  const removed = clearStorage();
                  resetSettings();
                  toast(`Removed ${removed} key${removed === 1 ? '' : 's'}`, { type: 'success' });
                  renderStorage();
                },
              }),
          }),
        ),
      ),
    );
  }
  renderStorage();

  return {
    el,
    actions: [
      button({
        label: 'Back to dashboard',
        icon: 'dashboard',
        size: 'sm',
        onClick: () => context.navigate('dashboard'),
      }),
    ],
    shortcuts: [
      {
        combo: 'mod+shift+l',
        label: 'Toggle theme',
        allowInInput: true,
        hidden: true,
        run: () => {
          const dark = document.documentElement.dataset.theme === 'dark';
          updateSettings({ theme: dark ? 'light' : 'dark' });
          syncSegmented(themeSwitch, ['system', 'dark', 'light'], settings.get().theme);
        },
      },
    ],
  };
}
