/**
 * URL encoder, decoder and parser.
 * @module tools/url
 */

import { h, replace, debounce } from '../core/dom.js';
import { toast } from '../core/toast.js';
import { truncate } from '../core/format.js';
import {
  encodeComponent,
  encodeComponentStrict,
  encodeFull,
  encodeForm,
  decodeComponent,
  parseUrl,
  stringifyQuery,
} from '../lib/url.js';
import { panel } from '../ui/panel.js';
import { editor, select } from '../ui/field.js';
import { button, copyButton, segmented } from '../ui/button.js';
import { callout, badge, errorBox, emptyState } from '../ui/feedback.js';

export const meta = { id: 'url', name: 'URL', tagline: 'Encode, decode, take apart' };

const MODES = [
  { value: 'component', label: 'Component', hint: 'encodeURIComponent — for one value inside a URL' },
  { value: 'strict', label: 'RFC 3986', hint: "also escapes ! ' ( ) *" },
  { value: 'full', label: 'Full URL', hint: 'encodeURI — keeps :/?#[]@ intact' },
  { value: 'form', label: 'Form', hint: 'application/x-www-form-urlencoded, spaces become +' },
];

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  /** @type {'encode'|'decode'} */
  let direction = 'encode';
  let mode = 'component';

  const input = editor({
    placeholder: 'Text or URL…',
    'aria-label': 'Input',
    class: 'editor is-wrapped',
    oninput: () => schedule(),
  });

  const output = editor({ readonly: true, class: 'editor is-wrapped', 'aria-label': 'Result' });
  const partsHost = h('div');
  const errorHost = h('div');

  const directionSwitch = segmented(
    [
      { value: 'encode', label: 'Encode' },
      { value: 'decode', label: 'Decode' },
    ],
    direction,
    (next) => {
      direction = /** @type {'encode'|'decode'} */ (next);
      syncSwitch();
      run();
    },
    { accent: true },
  );

  function syncSwitch() {
    [...directionSwitch.children].forEach((child, index) => {
      const active = (index === 0) === (direction === 'encode');
      child.classList.toggle('is-active', active);
    });
  }

  const modeSelect = select(
    MODES.map((entry) => ({ value: entry.value, label: entry.label })),
    {
      value: mode,
      style: { width: 'auto', height: '30px' },
      onchange: (event) => {
        mode = /** @type {HTMLSelectElement} */ (event.target).value;
        modeHint.textContent = MODES.find((entry) => entry.value === mode)?.hint || '';
        run();
      },
    },
  );
  const modeHint = h('span', { class: 'faint', style: { fontSize: 'var(--text-xs)' } }, MODES[0].hint);

  const inputPanel = panel(
    {
      title: 'Input',
      icon: 'code',
      flush: true,
      tools: [
        button({ icon: 'swap', size: 'sm', variant: 'ghost', title: 'Use the result as input', onClick: () => swap() }),
        button({ icon: 'trash', size: 'sm', variant: 'ghost', title: 'Clear', onClick: () => clearAll() }),
      ],
      footer: [h('span', { class: 'muted' }, 'Empty')],
    },
    input,
  );

  const outputPanel = panel(
    {
      title: 'Result',
      icon: 'url',
      flush: true,
      tools: [copyButton(() => output.value, { title: 'Copy result', combo: 'mod+shift+c' })],
      footer: [h('span', { class: 'muted' }, 'Nothing yet')],
    },
    output,
  );

  const partsPanel = panel({ title: 'URL structure', icon: 'tree', class: 'panel-fixed' }, partsHost);

  const el = h(
    'div.stack',
    // minHeight rather than height: the structure panel grows with the URL and
    // the tool body scrolls, instead of the panel clipping its own content.
    { style: { minHeight: '100%' } },
    h('div', { class: 'row wrap', style: { gap: 'var(--space-3)' } }, directionSwitch, modeSelect, modeHint),
    errorHost,
    h('div', { class: 'split split-2', style: { flex: '1 1 auto', minHeight: '0' } }, inputPanel.el, outputPanel.el),
    partsPanel.el,
  );

  const schedule = debounce(() => run({ silent: true }), 140);

  /** @param {{ silent?: boolean }} [options] */
  function run(options = {}) {
    const text = input.value;
    replace(errorHost);
    inputPanel.setError(false);
    if (!text.trim()) {
      output.value = '';
      inputPanel.setFooter(h('span', { class: 'muted' }, 'Empty'));
      outputPanel.setFooter(h('span', { class: 'muted' }, 'Nothing yet'));
      replace(partsHost, emptyState({ icon: 'url', title: 'No URL yet', hint: 'Paste a URL to split it into scheme, host, path, query and fragment.' }));
      return;
    }

    if (direction === 'encode') {
      output.value =
        mode === 'strict' ? encodeComponentStrict(text) : mode === 'full' ? encodeFull(text) : mode === 'form' ? encodeForm(text) : encodeComponent(text);
    } else {
      const result = decodeComponent(text, { plusAsSpace: mode === 'form', full: mode === 'full' });
      if (!result.ok) {
        output.value = '';
        inputPanel.setError(true);
        replace(errorHost, errorBox({ message: result.error }));
        outputPanel.setFooter(badge('Cannot decode', { tone: 'danger' }));
        renderParts(text);
        return;
      }
      output.value = result.value;
    }

    const delta = output.value.length - text.length;
    inputPanel.setFooter(h('span', { class: 'muted' }, `${text.length} characters`));
    outputPanel.setFooter(
      h('span', { class: 'muted' }, `${output.value.length} characters`),
      delta !== 0 ? badge(`${delta > 0 ? '+' : ''}${delta}`) : null,
    );
    renderParts(direction === 'decode' ? output.value : text);
    if (!options.silent) context.recent.add(text, { label: truncate(text, 60) });
  }

  /** @param {string} candidate */
  function renderParts(candidate) {
    const parsed = parseUrl(candidate);
    if (!parsed.ok) {
      replace(
        partsHost,
        emptyState({
          icon: 'url',
          title: 'Not a URL',
          hint: 'This looks like a value rather than a full URL, so there is nothing to break apart.',
        }),
      );
      return;
    }
    const value = parsed.value;
    const rows = [
      ['Scheme', value.protocol],
      ['Username', value.username],
      ['Password', value.password ? '••••••••' : ''],
      ['Host', value.hostname],
      ['Port', value.port || (value.protocol === 'https' ? '443 (default)' : value.protocol === 'http' ? '80 (default)' : '')],
      ['Origin', value.origin],
      ['Path', value.pathname],
      ['Query', value.search],
      ['Fragment', value.hash],
    ].filter(([, cell]) => cell !== '');

    const paramsTable = value.params.length
      ? h(
          'table.table',
          null,
          h('thead', null, h('tr', null, h('th', null, 'Parameter'), h('th', null, 'Value'), h('th', null, ''))),
          h(
            'tbody',
            null,
            ...value.params.map((param) =>
              h(
                'tr',
                null,
                h('td', { class: 'cell-key' }, param.key),
                h('td', { class: 'cell-mono' }, param.value || h('span', { class: 'faint' }, '(empty)')),
                h('td', { style: { textAlign: 'right' } }, copyButton(() => param.value)),
              ),
            ),
          ),
        )
      : h('p', { class: 'faint', style: { fontSize: 'var(--text-sm)' } }, 'No query parameters.');

    replace(
      partsHost,
      h(
        'div.stack-sm',
        null,
        value.isLocal
          ? callout(`"${value.hostname}" is on your own machine or private network.`, { tone: 'info' })
          : null,
        value.isPunycode
          ? callout('This host uses punycode (xn--). Check it carefully — lookalike domains use this.', { tone: 'warning' })
          : null,
        value.password ? callout('Credentials in a URL are sent in plain text and often logged.', { tone: 'warning' }) : null,
        h(
          'dl.kv',
          null,
          ...rows.flatMap(([label, cell]) => [h('dt', null, label), h('dd', null, String(cell))]),
        ),
        value.segments.length
          ? h(
              'div',
              null,
              h('div.field-label', { style: { marginTop: '10px' } }, 'Path segments'),
              h(
                'div',
                { class: 'row wrap' },
                ...value.segments.map((segment, index) => badge(`${index}: ${segment}`)),
              ),
            )
          : null,
        h('div.field-label', { style: { marginTop: '10px' } }, `Query parameters (${value.params.length})`),
        paramsTable,
        value.params.length
          ? h(
              'div',
              { class: 'row', style: { marginTop: '8px' } },
              button({
                label: 'Copy query string',
                icon: 'copy',
                size: 'sm',
                variant: 'ghost',
                onClick: async () => {
                  const { copyText } = await import('../core/clipboard.js');
                  const query = stringifyQuery(value.params.map((param) => ({ ...param, enabled: true })));
                  toast((await copyText(query)) ? 'Query string copied' : 'Could not copy', { type: 'success' });
                },
              }),
            )
          : null,
      ),
    );
  }

  function swap() {
    if (!output.value) {
      toast('Nothing to swap yet', { type: 'error' });
      return;
    }
    input.value = output.value;
    direction = direction === 'encode' ? 'decode' : 'encode';
    syncSwitch();
    run();
  }

  function clearAll() {
    input.value = '';
    output.value = '';
    run();
    input.focus();
  }

  const initial = context.params.get('url') || context.params.get('input');
  if (initial) input.value = initial;

  return {
    el,
    actions: [
      button({ label: 'Run', icon: 'play', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => run() }),
      button({ label: 'Swap', icon: 'swap', size: 'sm', combo: 'mod+shift+s', onClick: () => swap() }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Run', allowInInput: true, run: () => run() },
      { combo: 'mod+shift+s', label: 'Swap input and result', allowInInput: true, run: () => swap() },
      {
        combo: 'mod+shift+c',
        label: 'Copy result',
        allowInInput: true,
        run: async () => {
          if (!output.value) {
            toast('Nothing to copy yet', { type: 'error' });
            return;
          }
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(output.value)) ? 'Result copied' : 'Could not copy', { type: 'success' });
        },
      },
      { combo: 'mod+shift+backspace', label: 'Clear', allowInInput: true, run: () => clearAll() },
    ],
    onMount() {
      syncSwitch();
      run({ silent: true });
      input.focus();
    },
  };
}
