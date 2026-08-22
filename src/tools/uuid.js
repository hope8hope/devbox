/**
 * UUID generator and inspector.
 * @module tools/uuid
 */

import { h, replace, clear } from '../core/dom.js';
import { toast } from '../core/toast.js';
import { copyText, downloadText } from '../core/clipboard.js';
import { pluralize } from '../core/format.js';
import { settings } from '../core/settings.js';
import { generateUuids, parseUuid, NIL_UUID, MAX_UUID } from '../lib/uuid.js';
import { formatInZone, relativeTime } from '../lib/timestamp.js';
import { panel } from '../ui/panel.js';
import { input as textInput, numberInput, toggle } from '../ui/field.js';
import { button, copyButton, segmented } from '../ui/button.js';
import { badge, callout, emptyState } from '../ui/feedback.js';

export const meta = { id: 'uuid', name: 'UUID', tagline: 'Generate and inspect identifiers' };

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  /** @type {4|7} */
  let version = 4;
  /** @type {string[]} */
  let generated = [];
  const format = { uppercase: false, braces: false, hyphens: true, urn: false };

  const listHost = h('div.uuid-list');
  const inspectHost = h('div');

  const countInput = numberInput({
    value: '10',
    min: '1',
    max: '10000',
    style: { width: '92px' },
    'aria-label': 'How many to generate',
    onkeydown: (event) => {
      if (/** @type {KeyboardEvent} */ (event).key === 'Enter') generate();
    },
  });

  const versionSwitch = segmented(
    [
      { value: 4, label: 'v4 random', title: 'Random, the usual choice' },
      { value: 7, label: 'v7 time-ordered', title: 'Sorts by creation time — good for database keys' },
    ],
    version,
    (next) => {
      version = /** @type {4|7} */ (next);
      [...versionSwitch.children].forEach((child, index) =>
        child.classList.toggle('is-active', (index === 0) === (version === 4)),
      );
      generate();
    },
    { accent: true },
  );

  const formatToggles = h(
    'div',
    { class: 'row wrap', style: { gap: 'var(--space-4)' } },
    toggle({ label: 'Uppercase', checked: false, onChange: (checked) => { format.uppercase = checked; renderList(); } }),
    toggle({ label: 'Hyphens', checked: true, onChange: (checked) => { format.hyphens = checked; renderList(); } }),
    toggle({ label: 'Braces', checked: false, onChange: (checked) => { format.braces = checked; renderList(); } }),
    toggle({ label: 'URN prefix', checked: false, onChange: (checked) => { format.urn = checked; renderList(); } }),
  );

  const inspectInput = textInput({
    placeholder: 'Paste a UUID to inspect it…',
    mono: true,
    'aria-label': 'UUID to inspect',
    oninput: () => inspect(),
  });

  const generatePanel = panel(
    {
      title: 'Generated',
      icon: 'uuid',
      flush: true,
      tools: [
        copyButton(() => formatted().join('\n'), { title: 'Copy all', combo: 'mod+shift+c' }),
        button({
          icon: 'download',
          size: 'sm',
          variant: 'ghost',
          title: 'Download as .txt',
          onClick: () => {
            if (!generated.length) return toast('Generate some first', { type: 'error' });
            downloadText('uuids.txt', formatted().join('\n'));
          },
        }),
        button({
          icon: 'reset',
          size: 'sm',
          variant: 'ghost',
          title: 'Generate again',
          combo: 'mod+enter',
          onClick: () => generate(),
        }),
      ],
      footer: [h('span', { class: 'muted' }, 'Nothing generated yet')],
    },
    listHost,
  );

  const inspectPanel = panel(
    { title: 'Inspect', icon: 'search' },
    h('div.stack-sm', null, inspectInput, inspectHost),
  );

  const el = h(
    'div.stack',
    { style: { height: '100%' } },
    h(
      'div',
      { class: 'row wrap', style: { gap: 'var(--space-3)' } },
      versionSwitch,
      h('div', { class: 'row', style: { gap: '6px' } }, h('span', { class: 'muted' }, 'Count'), countInput),
      button({ label: 'Generate', icon: 'play', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => generate() }),
      h('span', { class: 'spacer' }),
      formatToggles,
    ),
    h(
      'div',
      { class: 'split split-sidebar', style: { flex: '1 1 auto', minHeight: '0' } },
      generatePanel.el,
      h('div.stack', { style: { minHeight: '0' } }, inspectPanel.el, versionNotes()),
    ),
  );

  function formatted() {
    return generated.map((value) => {
      let out = value;
      if (!format.hyphens) out = out.replace(/-/g, '');
      if (format.uppercase) out = out.toUpperCase();
      if (format.urn) out = `urn:uuid:${out}`;
      else if (format.braces) out = `{${out}}`;
      return out;
    });
  }

  function generate() {
    const count = Math.max(1, Math.min(10000, Number(countInput.value) || 1));
    countInput.value = String(count);
    try {
      generated = generateUuids(count, { version });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not generate', { type: 'error' });
      return;
    }
    renderList();
    if (generated[0]) context.recent.add(generated[0], { label: `v${version} × ${count}` });
  }

  function renderList() {
    const values = formatted();
    clear(listHost);
    if (!values.length) {
      listHost.appendChild(
        emptyState({ icon: 'uuid', title: 'Nothing generated yet', hint: 'Press Generate, or Ctrl/Cmd + Enter.' }),
      );
      generatePanel.setFooter(h('span', { class: 'muted' }, 'Nothing generated yet'));
      return;
    }
    const frag = document.createDocumentFragment();
    values.slice(0, 1000).forEach((value, index) => {
      frag.appendChild(
        h(
          'div.uuid-row',
          null,
          h('span.uuid-index', null, String(index + 1)),
          h('span.uuid-value', null, value),
          copyButton(() => value),
          button({
            icon: 'search',
            size: 'sm',
            variant: 'ghost',
            title: 'Inspect this one',
            onClick: () => {
              inspectInput.value = value;
              inspect();
            },
          }),
        ),
      );
    });
    if (values.length > 1000) {
      frag.appendChild(h('div', { class: 'uuid-row faint' }, `… ${values.length - 1000} more (copy or download to get them all)`));
    }
    listHost.appendChild(frag);
    generatePanel.setFooter(
      badge(`v${version}`, { tone: 'accent' }),
      h('span', { class: 'muted' }, pluralize(values.length, 'identifier')),
      h('span', { class: 'faint' }, version === 4 ? '122 random bits' : '48-bit timestamp + 74 random bits'),
    );
  }

  function inspect() {
    const value = inspectInput.value.trim();
    if (!value) {
      replace(inspectHost, h('p', { class: 'faint', style: { fontSize: 'var(--text-sm)' } }, 'Paste any UUID above to see its version, variant and — for v1/v7 — the time it encodes.'));
      inspectInput.classList.remove('is-invalid');
      return;
    }
    const parsed = parseUuid(value);
    if (!parsed.ok) {
      inspectInput.classList.add('is-invalid');
      replace(inspectHost, callout(parsed.error, { tone: 'danger', title: 'Not a UUID' }));
      return;
    }
    inspectInput.classList.remove('is-invalid');
    const info = parsed.value;
    const zone = settings.get().timeZone;
    replace(
      inspectHost,
      h(
        'div.stack-sm',
        null,
        h(
          'div',
          { class: 'row wrap', style: { gap: '6px' } },
          badge(`Version ${info.version}`, { tone: info.version === 4 || info.version === 7 ? 'success' : 'default' }),
          badge(info.variant),
          info.isNil ? badge('Nil UUID', { tone: 'warning' }) : null,
          info.isMax ? badge('Max UUID', { tone: 'warning' }) : null,
        ),
        h(
          'dl.kv',
          null,
          h('dt', null, 'Canonical'),
          h('dd', null, info.normalized),
          ...(info.timestamp !== null
            ? [
                h('dt', null, 'Created'),
                h('dd', null, `${formatInZone(new Date(info.timestamp), zone)} (${relativeTime(info.timestamp)})`),
              ]
            : []),
          h('dt', null, 'Kind'),
          h('dd', null, describeVersion(info.version)),
        ),
        h('div', { class: 'row' }, copyButton(() => info.normalized, { label: 'Copy canonical', size: 'sm' })),
      ),
    );
  }

  function versionNotes() {
    return panel(
      { title: 'Which version?', icon: 'info' },
      h(
        'div.stack-sm',
        null,
        h('p', { class: 'muted', style: { fontSize: 'var(--text-sm)', lineHeight: '1.55' } },
          h('strong', { style: { color: 'var(--text)' } }, 'v4'),
          ' is 122 random bits. Use it when you just need a unique value and order does not matter.'),
        h('p', { class: 'muted', style: { fontSize: 'var(--text-sm)', lineHeight: '1.55' } },
          h('strong', { style: { color: 'var(--text)' } }, 'v7'),
          ' puts a millisecond timestamp in the leading bits, so identifiers sort by creation time. That keeps database indexes tidy — the usual reason to prefer it for primary keys.'),
        h(
          'div',
          { class: 'row wrap', style: { gap: '6px' } },
          button({ label: 'Nil UUID', size: 'sm', variant: 'ghost', onClick: () => { inspectInput.value = NIL_UUID; inspect(); } }),
          button({ label: 'Max UUID', size: 'sm', variant: 'ghost', onClick: () => { inspectInput.value = MAX_UUID; inspect(); } }),
        ),
      ),
    ).el;
  }

  return {
    el,
    actions: [
      button({
        label: 'Copy first',
        icon: 'copy',
        size: 'sm',
        onClick: async () => {
          const [first] = formatted();
          if (!first) return toast('Generate some first', { type: 'error' });
          toast((await copyText(first)) ? 'Copied' : 'Could not copy', { type: 'success' });
        },
      }),
      button({ label: 'Generate', icon: 'reset', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => generate() }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Generate', allowInInput: true, run: () => generate() },
      {
        combo: 'mod+shift+c',
        label: 'Copy all',
        allowInInput: true,
        run: async () => {
          const values = formatted();
          if (!values.length) return toast('Nothing to copy', { type: 'error' });
          toast((await copyText(values.join('\n'))) ? `${values.length} copied` : 'Could not copy', { type: 'success' });
        },
      },
      {
        combo: 'mod+shift+backspace',
        label: 'Clear',
        allowInInput: true,
        run: () => {
          generated = [];
          inspectInput.value = '';
          renderList();
          inspect();
        },
      },
    ],
    onMount() {
      generate();
      inspect();
    },
  };
}

/**
 * @param {number} version
 * @returns {string}
 */
function describeVersion(version) {
  return (
    {
      1: 'Time based (MAC address + timestamp)',
      2: 'DCE security (rare)',
      3: 'Name based, MD5',
      4: 'Random',
      5: 'Name based, SHA-1',
      6: 'Reordered time based (RFC 9562)',
      7: 'Unix time ordered (RFC 9562)',
      8: 'Custom / vendor specific',
    }[version] || 'Unknown version'
  );
}
