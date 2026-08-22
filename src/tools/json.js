/**
 * JSON formatter, minifier, validator and tree viewer.
 * @module tools/json
 */

import { h, clear, debounce, replace } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { formatBytes, pluralize, countLines, truncate } from '../core/format.js';
import { toast } from '../core/toast.js';
import { settings } from '../core/settings.js';
import { parseJson, formatJson, minifyJson, jsonStats, sortKeysDeep } from '../lib/json.js';
import { panel } from '../ui/panel.js';
import { editor, select, toggle } from '../ui/field.js';
import { button, copyButton } from '../ui/button.js';
import { codeView } from '../ui/code.js';
import { jsonTree } from '../ui/tree.js';
import { emptyState, errorBox, badge, stat } from '../ui/feedback.js';
import { tabs } from '../ui/tabs.js';

export const meta = {
  id: 'json',
  name: 'JSON',
  tagline: 'Format, validate, explore',
};

const SAMPLE = `{
  "service": "devbox",
  "version": "1.0.0",
  "local": true,
  "tools": ["json", "jwt", "base64", "regex"],
  "limits": { "maxUploadBytes": 5242880, "timeoutMs": 30000 },
  "maintainer": { "name": "you", "email": null }
}`;

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  const state = {
    /** @type {unknown} */
    value: undefined,
    /** @type {import('../lib/json.js').JsonError|null} */
    error: null,
    output: '',
    duplicates: /** @type {string[]} */ ([]),
    mode: /** @type {'format'|'minify'} */ ('format'),
  };

  const input = editor({
    placeholder: 'Paste JSON here…\n\nCtrl/Cmd + Enter formats it.',
    'aria-label': 'JSON input',
    oninput: () => scheduleValidate(),
    onkeydown: handleTabKey,
  });

  const indentSelect = select(
    [
      { value: '2', label: '2 spaces' },
      { value: '4', label: '4 spaces' },
      { value: 'tab', label: 'Tab' },
      { value: '0', label: 'None' },
    ],
    {
      value: String(settings.get().jsonIndent),
      class: 'select btn-sm',
      style: { height: '26px', padding: '0 24px 0 8px', fontSize: 'var(--text-sm)', width: 'auto' },
      title: 'Indentation',
      onchange: () => run(state.mode),
    },
  );

  let sortKeys = false;
  const sortToggle = toggle({
    label: 'Sort keys',
    checked: false,
    onChange: (checked) => {
      sortKeys = checked;
      run(state.mode);
    },
  });

  const output = codeView({ language: 'json', wrapped: settings.get().wrapOutput });
  const treeHost = h('div', { style: { height: '100%', overflow: 'auto' } });
  const statsHost = h('div.stack', { style: { padding: 'var(--space-3)' } });

  const inputPanel = panel(
    {
      title: 'Input',
      icon: 'code',
      flush: true,
      tools: [
        button({
          icon: 'file',
          size: 'sm',
          variant: 'ghost',
          title: 'Insert a sample document',
          onClick: () => {
            input.value = SAMPLE;
            run('format');
          },
        }),
        button({
          icon: 'trash',
          size: 'sm',
          variant: 'ghost',
          title: 'Clear',
          combo: 'mod+shift+backspace',
          onClick: () => clearAll(),
        }),
      ],
      footer: [h('span', { class: 'muted' }, 'Empty')],
    },
    input,
  );

  const outputTabs = tabs(
    [
      { id: 'formatted', label: 'Formatted', render: () => output.el },
      { id: 'tree', label: 'Tree', render: () => treeHost },
      { id: 'stats', label: 'Stats', render: () => statsHost },
    ],
    { onChange: () => renderOutput() },
  );

  const outputPanel = panel(
    {
      title: 'Result',
      icon: 'json',
      flush: true,
      tools: [
        copyButton(() => state.output, { title: 'Copy result', combo: 'mod+shift+c' }),
        button({
          icon: 'download',
          size: 'sm',
          variant: 'ghost',
          title: 'Download as .json',
          onClick: () => downloadResult(),
        }),
      ],
      footer: [h('span', { class: 'muted' }, 'Nothing to show yet')],
    },
    outputTabs.el,
  );

  const el = h('div', { class: 'split split-2', style: { height: '100%' } }, inputPanel.el, outputPanel.el);

  /* -------------------------------------------------------------- */

  const scheduleValidate = debounce(() => {
    if (settings.get().liveUpdate) run(state.mode, { silent: true });
    else updateInputFooter();
  }, 160);

  /**
   * @param {'format'|'minify'} mode
   * @param {{ silent?: boolean }} [options]
   */
  function run(mode, options = {}) {
    state.mode = mode;
    const text = input.value;
    if (!text.trim()) {
      state.value = undefined;
      state.error = null;
      state.output = '';
      state.duplicates = [];
      renderOutput();
      updateInputFooter();
      return;
    }
    const indent = indentSelect.value === 'tab' ? 'tab' : Number(indentSelect.value);
    const result = mode === 'minify' ? minifyJson(text, { sortKeys }) : formatJson(text, { indent, sortKeys });
    if (!result.ok) {
      state.error = result.error;
      state.value = undefined;
      state.output = '';
      state.duplicates = [];
    } else {
      state.error = null;
      state.output = result.value;
      state.duplicates = result.duplicateKeys;
      const parsed = parseJson(text);
      state.value = parsed.ok ? parsed.value : undefined;
      if (!options.silent) context.recent.add(text, { label: truncate(text, 60) });
    }
    inputPanel.setError(Boolean(state.error));
    renderOutput();
    updateInputFooter();
  }

  function renderOutput() {
    const active = outputTabs.active();
    if (state.error) {
      output.set('');
      clear(treeHost);
      clear(statsHost);
      outputPanel.setFooter(
        h('span', { class: 'badge badge-danger' }, 'Invalid JSON'),
        h('span', { class: 'muted' }, `line ${state.error.line}, column ${state.error.column}`),
      );
      return;
    }
    if (!state.output) {
      output.set('');
      clear(treeHost);
      clear(statsHost);
      outputPanel.setFooter(h('span', { class: 'muted' }, 'Nothing to show yet'));
      if (active === 'tree') {
        replace(treeHost, emptyState({ icon: 'tree', title: 'No document', hint: 'Paste JSON on the left to explore it as a tree.' }));
      }
      return;
    }

    output.setWrapped(settings.get().wrapOutput);
    if (active === 'formatted') output.set(state.output, 'json');
    if (active === 'tree') replace(treeHost, jsonTree(state.value, { expandDepth: 2 }));
    if (active === 'stats') renderStats();

    const stats = jsonStats(state.value);
    outputPanel.setFooter(
      h('span', { class: 'badge badge-success' }, icon('check', { size: 11 }), 'Valid'),
      h('span', { class: 'muted' }, `${pluralize(countLines(state.output), 'line')} · ${formatBytes(byteLength(state.output))}`),
      state.duplicates.length
        ? badge(`${pluralize(state.duplicates.length, 'duplicate key')}`, {
            tone: 'warning',
            title: state.duplicates.join('\n'),
          })
        : null,
    );
  }

  function renderStats() {
    const stats = jsonStats(state.value);
    const original = byteLength(input.value);
    const minified = byteLength(JSON.stringify(sortKeys ? sortKeysDeep(state.value) : state.value));
    const saved = original > 0 ? Math.max(0, Math.round((1 - minified / original) * 100)) : 0;
    replace(
      statsHost,
      h(
        'div.grid-stats',
        null,
        stat('Objects', stats.objects),
        stat('Arrays', stats.arrays),
        stat('Keys', stats.keys),
        stat('Strings', stats.strings),
        stat('Numbers', stats.numbers),
        stat('Booleans', stats.booleans),
        stat('Nulls', stats.nulls),
        stat('Max depth', stats.depth),
      ),
      h(
        'div.grid-stats',
        null,
        stat('Input size', formatBytes(original)),
        stat('Minified', formatBytes(minified)),
        stat('Saved', `${saved}%`),
        stat('Nodes', stats.nodes),
      ),
      state.duplicates.length
        ? h(
            'div',
            null,
            h('div.field-label', null, 'Duplicate keys'),
            h(
              'ul',
              { class: 'mono', style: { fontSize: 'var(--text-xs)', color: 'var(--warning)' } },
              ...state.duplicates.map((path) => h('li', null, path)),
            ),
            h('p', { class: 'faint', style: { fontSize: 'var(--text-xs)' } }, 'Later values win, earlier ones are lost.'),
          )
        : null,
    );
  }

  function updateInputFooter() {
    const text = input.value;
    if (!text.trim()) {
      inputPanel.setFooter(h('span', { class: 'muted' }, 'Empty — paste or drop a .json file'));
      return;
    }
    const info = h(
      'span',
      { class: 'muted' },
      `${pluralize(countLines(text), 'line')} · ${formatBytes(byteLength(text))}`,
    );
    if (state.error) {
      inputPanel.setFooter(
        h(
          'div',
          { style: { width: '100%' } },
          errorBox(state.error),
          h(
            'div',
            { class: 'row', style: { marginTop: '6px' } },
            button({
              label: 'Jump to error',
              size: 'sm',
              variant: 'ghost',
              icon: 'arrowRight',
              onClick: () => jumpToError(),
            }),
            info,
          ),
        ),
      );
    } else {
      inputPanel.setFooter(info, h('span', { class: 'badge badge-success' }, 'Valid JSON'));
    }
  }

  function jumpToError() {
    if (!state.error) return;
    input.focus();
    input.setSelectionRange(state.error.position, Math.min(state.error.position + 1, input.value.length));
    // Scroll the caret into view: textareas do this on focus + selection change.
    const before = input.value.slice(0, state.error.position).split('\n').length;
    const lineHeight = parseFloat(getComputedStyle(input).lineHeight) || 20;
    input.scrollTop = Math.max(0, (before - 4) * lineHeight);
  }

  function clearAll() {
    input.value = '';
    state.value = undefined;
    state.error = null;
    state.output = '';
    state.duplicates = [];
    inputPanel.setError(false);
    renderOutput();
    updateInputFooter();
    input.focus();
  }

  function downloadResult() {
    if (!state.output) {
      toast('Format something first', { type: 'error' });
      return;
    }
    import('../core/clipboard.js').then(({ downloadText }) =>
      downloadText('devbox.json', state.output, 'application/json'),
    );
  }

  /** @param {Event} event */
  function handleTabKey(event) {
    const keyEvent = /** @type {KeyboardEvent} */ (event);
    if (keyEvent.key !== 'Tab' || keyEvent.ctrlKey || keyEvent.metaKey || keyEvent.altKey) return;
    event.preventDefault();
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const indent = indentSelect.value === 'tab' ? '\t' : ' '.repeat(Number(indentSelect.value) || 2);
    input.setRangeText(indent, start, end, 'end');
    scheduleValidate();
  }

  // Drag and drop a .json file onto the editor.
  input.addEventListener('dragover', (event) => event.preventDefault());
  input.addEventListener('drop', async (event) => {
    const file = event.dataTransfer && event.dataTransfer.files[0];
    if (!file) return;
    event.preventDefault();
    if (file.size > 20 * 1024 * 1024) {
      toast('That file is larger than 20 MB', { type: 'error' });
      return;
    }
    input.value = await file.text();
    run('format');
  });

  const initial = context.params.get('input');
  if (initial) input.value = initial;

  return {
    el,
    actions: [
      h('div', { class: 'row' }, indentSelect, sortToggle),
      button({ label: 'Minify', icon: 'minus', size: 'sm', onClick: () => run('minify') }),
      button({
        label: 'Format',
        icon: 'json',
        variant: 'primary',
        size: 'sm',
        combo: 'mod+enter',
        onClick: () => run('format'),
      }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Format', allowInInput: true, run: () => run('format') },
      { combo: 'mod+shift+m', label: 'Minify', allowInInput: true, run: () => run('minify') },
      {
        combo: 'mod+shift+c',
        label: 'Copy result',
        allowInInput: true,
        run: async () => {
          if (!state.output) {
            toast('Nothing to copy yet', { type: 'error' });
            return;
          }
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(state.output)) ? 'Result copied' : 'Could not copy', {
            type: 'success',
          });
        },
      },
      { combo: 'mod+shift+backspace', label: 'Clear', allowInInput: true, run: () => clearAll() },
    ],
    onMount() {
      if (input.value) run('format');
      else updateInputFooter();
      input.focus();
    },
  };
}

/**
 * UTF-8 byte length of a string.
 * @param {string} text
 * @returns {number}
 */
function byteLength(text) {
  return new TextEncoder().encode(text || '').length;
}
