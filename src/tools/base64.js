/**
 * Base64 encoder / decoder for text and files.
 * @module tools/base64
 */

import { h, replace, debounce } from '../core/dom.js';
import { toast } from '../core/toast.js';
import { formatBytes, truncate } from '../core/format.js';
import { downloadBlob } from '../core/clipboard.js';
import { encodeText, decodeText, bytesToBase64, looksLikeBase64, hexDump, base64FromDataUrl } from '../lib/base64.js';
import { panel } from '../ui/panel.js';
import { editor, toggle } from '../ui/field.js';
import { button, copyButton, segmented } from '../ui/button.js';
import { callout, badge, errorBox, stat } from '../ui/feedback.js';
import { dropzone } from '../ui/dropzone.js';

export const meta = { id: 'base64', name: 'Base64', tagline: 'Encode and decode, text or files' };

/** Largest file accepted for encoding (Base64 grows by a third). */
const MAX_FILE = 8 * 1024 * 1024;

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  /** @type {'encode'|'decode'} */
  let mode = 'encode';
  let urlSafe = false;
  let padding = true;
  let wrap = false;
  /** @type {Uint8Array|null} */
  let decodedBytes = null;
  /** @type {{ name: string, type: string, size: number }|null} */
  let loadedFile = null;

  const source = editor({
    placeholder: 'Text to encode…',
    'aria-label': 'Source text',
    class: 'editor is-wrapped',
    oninput: () => {
      loadedFile = null;
      schedule();
    },
  });

  const output = editor({
    placeholder: 'Result appears here',
    'aria-label': 'Result',
    class: 'editor is-wrapped',
    readonly: true,
  });

  const detailHost = h('div.stack-sm');
  const errorHost = h('div');

  const modeSwitch = segmented(
    [
      { value: 'encode', label: 'Encode' },
      { value: 'decode', label: 'Decode' },
    ],
    mode,
    (next) => {
      mode = /** @type {'encode'|'decode'} */ (next);
      rebuildSwitch();
      source.placeholder = mode === 'encode' ? 'Text to encode…' : 'Base64 to decode…';
      run();
    },
    { accent: true },
  );

  function rebuildSwitch() {
    [...modeSwitch.children].forEach((child, index) => {
      const active = (index === 0) === (mode === 'encode');
      child.classList.toggle('is-active', active);
      child.setAttribute('aria-pressed', String(active));
    });
  }

  const urlSafeToggle = toggle({
    label: 'URL-safe',
    checked: urlSafe,
    onChange: (checked) => {
      urlSafe = checked;
      run();
    },
  });
  const paddingToggle = toggle({
    label: 'Padding',
    checked: padding,
    onChange: (checked) => {
      padding = checked;
      run();
    },
  });
  const wrapToggle = toggle({
    label: 'Wrap at 76',
    checked: wrap,
    onChange: (checked) => {
      wrap = checked;
      run();
    },
  });

  const files = dropzone({
    label: 'Drop a file to encode it',
    hint: `Up to ${formatBytes(MAX_FILE)} · the file never leaves your machine`,
    maxBytes: MAX_FILE,
    onError: (message) => toast(message, { type: 'error' }),
    onFiles: async ([file]) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      loadedFile = { name: file.name, type: file.type || 'application/octet-stream', size: file.size };
      mode = 'encode';
      rebuildSwitch();
      source.value = '';
      output.value = bytesToBase64(bytes, { urlSafe, padding, wrap: wrap ? 76 : 0 });
      renderFileDetails(bytes);
    },
  });

  const sourcePanel = panel(
    {
      title: 'Input',
      icon: 'code',
      flush: true,
      tools: [
        button({
          icon: 'swap',
          size: 'sm',
          variant: 'ghost',
          title: 'Move the result back into the input',
          onClick: () => swap(),
        }),
        button({ icon: 'trash', size: 'sm', variant: 'ghost', title: 'Clear', onClick: () => clearAll() }),
      ],
      footer: [h('span', { class: 'muted' }, 'Empty')],
    },
    source,
  );

  const outputPanel = panel(
    {
      title: 'Result',
      icon: 'base64',
      flush: true,
      tools: [
        copyButton(() => output.value, { title: 'Copy result', combo: 'mod+shift+c' }),
        button({
          icon: 'download',
          size: 'sm',
          variant: 'ghost',
          title: 'Download the decoded bytes',
          onClick: () => download(),
        }),
      ],
      footer: [h('span', { class: 'muted' }, 'Nothing yet')],
    },
    output,
  );

  const el = h(
    'div.stack',
    { style: { height: '100%' } },
    h(
      'div',
      { class: 'row wrap', style: { gap: 'var(--space-4)' } },
      modeSwitch,
      urlSafeToggle,
      paddingToggle,
      wrapToggle,
    ),
    errorHost,
    h(
      'div',
      { class: 'split split-2', style: { flex: '1 1 auto', minHeight: '0' } },
      sourcePanel.el,
      outputPanel.el,
    ),
    h('div', { class: 'split split-2' }, panel({ title: 'File', icon: 'upload' }, files.el).el, panel({ title: 'Details', icon: 'info' }, detailHost).el),
  );

  const schedule = debounce(() => run({ silent: true }), 140);

  /** @param {{ silent?: boolean }} [options] */
  function run(options = {}) {
    const text = source.value;
    replace(errorHost);
    decodedBytes = null;
    if (!text.trim()) {
      output.value = '';
      sourcePanel.setFooter(h('span', { class: 'muted' }, 'Empty — type, paste or drop a file'));
      outputPanel.setFooter(h('span', { class: 'muted' }, 'Nothing yet'));
      replace(detailHost, h('p', { class: 'faint', style: { fontSize: 'var(--text-sm)' } }, 'Details show up once there is something to work with.'));
      return;
    }

    if (mode === 'encode') {
      output.value = encodeText(text, { urlSafe, padding, wrap: wrap ? 76 : 0 });
      const inBytes = new TextEncoder().encode(text).length;
      sourcePanel.setFooter(h('span', { class: 'muted' }, `${formatBytes(inBytes)} of UTF-8 text`));
      outputPanel.setFooter(
        h('span', { class: 'muted' }, `${output.value.length} characters`),
        badge(`+${Math.round(((output.value.length - inBytes) / Math.max(1, inBytes)) * 100)}% size`),
      );
      replace(
        detailHost,
        h(
          'div.grid-stats',
          null,
          stat('Input bytes', inBytes),
          stat('Output chars', output.value.length),
          stat('Alphabet', urlSafe ? 'URL-safe' : 'Standard'),
          stat('Padding', padding ? 'Yes' : 'No'),
        ),
      );
      if (!options.silent) context.recent.add(text, { label: truncate(text, 60) });
      return;
    }

    const fromDataUrl = base64FromDataUrl(text);
    const result = decodeText(fromDataUrl || text);
    if (!result.ok) {
      output.value = '';
      replace(errorHost, errorBox({ message: result.error, hint: 'Check for stray characters, or switch to Encode.' }));
      sourcePanel.setError(true);
      outputPanel.setFooter(badge('Invalid Base64', { tone: 'danger' }));
      return;
    }
    sourcePanel.setError(false);
    decodedBytes = result.bytes;
    output.value = result.value;
    sourcePanel.setFooter(h('span', { class: 'muted' }, `${text.trim().length} characters in`));
    outputPanel.setFooter(
      h('span', { class: 'muted' }, `${formatBytes(result.bytes.length)} decoded`),
      result.binary ? badge('Binary data', { tone: 'warning' }) : badge('Valid UTF-8', { tone: 'success' }),
    );
    replace(
      detailHost,
      h(
        'div.stack-sm',
        null,
        h(
          'div.grid-stats',
          null,
          stat('Decoded bytes', result.bytes.length),
          stat('Encoding', result.binary ? 'Not text' : 'UTF-8'),
          stat('Sniffed type', sniffType(result.bytes)),
        ),
        result.binary
          ? h(
              'div',
              null,
              callout('This payload is not valid UTF-8 text, so it is shown as a hex dump. Use the download button to save it.', {
                tone: 'warning',
              }),
              h('pre', { class: 'code-view', style: { maxHeight: '220px' } }, hexDump(result.bytes, 1024)),
            )
          : null,
      ),
    );
    if (!options.silent) context.recent.add(text, { label: truncate(result.value, 60) });
  }

  /** @param {Uint8Array} bytes */
  function renderFileDetails(bytes) {
    if (!loadedFile) return;
    const dataUrl = `data:${loadedFile.type};base64,${bytesToBase64(bytes)}`;
    sourcePanel.setFooter(h('span', { class: 'muted' }, `${loadedFile.name} · ${formatBytes(loadedFile.size)}`));
    outputPanel.setFooter(h('span', { class: 'muted' }, `${output.value.length} characters`), badge('From file', { tone: 'accent' }));
    replace(
      detailHost,
      h(
        'div.stack-sm',
        null,
        h(
          'div.grid-stats',
          null,
          stat('File', truncate(loadedFile.name, 22)),
          stat('Size', formatBytes(loadedFile.size)),
          stat('Type', loadedFile.type || 'unknown'),
          stat('Sniffed', sniffType(bytes)),
        ),
        h(
          'div',
          { class: 'row' },
          button({
            label: 'Copy as data: URL',
            icon: 'copy',
            size: 'sm',
            onClick: async () => {
              const { copyText } = await import('../core/clipboard.js');
              toast((await copyText(dataUrl)) ? 'data: URL copied' : 'Could not copy', { type: 'success' });
            },
          }),
        ),
      ),
    );
  }

  function swap() {
    const value = output.value;
    if (!value) {
      toast('Nothing to swap yet', { type: 'error' });
      return;
    }
    source.value = value;
    mode = mode === 'encode' ? 'decode' : 'encode';
    rebuildSwitch();
    run();
  }

  function download() {
    if (mode === 'decode' && decodedBytes) {
      downloadBlob('devbox-decoded.bin', new Blob([decodedBytes]));
      return;
    }
    if (output.value) {
      downloadBlob('devbox-base64.txt', new Blob([output.value], { type: 'text/plain' }));
      return;
    }
    toast('Nothing to download yet', { type: 'error' });
  }

  function clearAll() {
    source.value = '';
    output.value = '';
    loadedFile = null;
    decodedBytes = null;
    sourcePanel.setError(false);
    run();
    source.focus();
  }

  const initial = context.params.get('input');
  if (initial) {
    source.value = initial;
    if (looksLikeBase64(initial)) mode = 'decode';
  }

  return {
    el,
    actions: [
      button({
        label: 'Auto-detect',
        icon: 'search',
        size: 'sm',
        title: 'Guess whether the input is encoded',
        onClick: () => {
          const next = looksLikeBase64(source.value) ? 'decode' : 'encode';
          if (next === mode) {
            toast(`Looks like ${mode === 'encode' ? 'plain text' : 'Base64'} already`);
            return;
          }
          mode = next;
          rebuildSwitch();
          run();
          toast(`Switched to ${mode}`);
        },
      }),
      button({ label: 'Run', icon: 'play', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => run() }),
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
      rebuildSwitch();
      run({ silent: true });
      source.focus();
    },
  };
}

/**
 * Identify a few common formats from their magic bytes.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
function sniffType(bytes) {
  const starts = (...signature) => signature.every((byte, index) => bytes[index] === byte);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'PNG';
  if (starts(0xff, 0xd8, 0xff)) return 'JPEG';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'GIF';
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'PDF';
  if (starts(0x50, 0x4b, 0x03, 0x04)) return 'ZIP';
  if (starts(0x1f, 0x8b)) return 'GZIP';
  if (starts(0x52, 0x49, 0x46, 0x46)) return 'RIFF';
  if (starts(0x00, 0x00, 0x01, 0x00)) return 'ICO';
  if (starts(0x3c, 0x3f, 0x78, 0x6d)) return 'XML';
  if (starts(0x7f, 0x45, 0x4c, 0x46)) return 'ELF';
  return 'unknown';
}
