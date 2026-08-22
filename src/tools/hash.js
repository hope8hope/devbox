/**
 * Hashing for text and files.
 * @module tools/hash
 */

import { h, replace, clear, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/toast.js';
import { formatBytes, formatMs, truncate } from '../core/format.js';
import { ALGORITHMS, hashText, hashFile, digestsMatch, findAlgorithm } from '../lib/hash.js';
import { panel } from '../ui/panel.js';
import { editor, input as textInput, select } from '../ui/field.js';
import { button, copyButton, segmented } from '../ui/button.js';
import { badge, callout, emptyState, progressBar } from '../ui/feedback.js';
import { dropzone } from '../ui/dropzone.js';
import { tabs } from '../ui/tabs.js';

export const meta = { id: 'hash', name: 'Hash', tagline: 'Digest text and files' };

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  /** @type {'hex'|'HEX'|'base64'} */
  let outputFormat = 'hex';
  /** @type {Record<string, string>} */
  let textDigests = {};
  /** @type {{ name: string, size: number, digests: Record<string, string>, ms: number }|null} */
  let fileResult = null;
  /** @type {AbortController|null} */
  let running = null;

  const source = editor({
    placeholder: 'Text to hash…',
    'aria-label': 'Text to hash',
    class: 'editor is-wrapped',
    oninput: () => schedule(),
  });

  const textDigestHost = h('div');
  const fileDigestHost = h('div');
  const progress = progressBar();
  const progressWrap = h('div', { style: { display: 'none', padding: '0 var(--space-3) var(--space-3)' } }, progress.el);

  const compareInput = textInput({
    placeholder: 'Paste an expected digest to compare…',
    mono: true,
    'aria-label': 'Expected digest',
    oninput: () => renderCompare(),
  });
  const compareResult = h('div');

  const formatSwitch = segmented(
    [
      { value: 'hex', label: 'hex' },
      { value: 'HEX', label: 'HEX' },
      { value: 'base64', label: 'base64' },
    ],
    outputFormat,
    (next) => {
      outputFormat = /** @type {any} */ (next);
      [...formatSwitch.children].forEach((child, index) =>
        child.classList.toggle('is-active', ['hex', 'HEX', 'base64'][index] === outputFormat),
      );
      renderText();
      renderFile();
      renderCompare();
    },
  );

  const fileAlgorithm = select(
    [{ value: 'all', label: 'Every algorithm' }, ...ALGORITHMS.map((a) => ({ value: a.id, label: a.label }))],
    { value: 'SHA-256', style: { width: 'auto' } },
  );

  const files = dropzone({
    label: 'Drop a file to hash it',
    hint: 'Read locally with the File API — nothing is uploaded',
    onFiles: ([file]) => hashTheFile(file),
    onError: (message) => toast(message, { type: 'error' }),
  });

  const textPanel = panel(
    {
      title: 'Text',
      icon: 'code',
      flush: true,
      tools: [
        button({ icon: 'trash', size: 'sm', variant: 'ghost', title: 'Clear', onClick: () => clearAll() }),
      ],
      footer: [h('span', { class: 'muted' }, 'Empty')],
    },
    source,
  );

  const digestPanel = panel(
    {
      title: 'Digests',
      icon: 'hash',
      tools: [formatSwitch],
    },
    h(
      'div',
      null,
      tabs([
        { id: 'text', label: 'From text', render: () => textDigestHost },
        {
          id: 'file',
          label: 'From file',
          render: () =>
            h(
              'div.stack-sm',
              null,
              h('div', { class: 'row wrap', style: { gap: 'var(--space-2)' } }, h('span', { class: 'muted' }, 'Algorithm'), fileAlgorithm),
              files.el,
              progressWrap,
              fileDigestHost,
            ),
        },
      ]).el,
    ),
  );

  const comparePanel = panel(
    { title: 'Verify', icon: 'shield' },
    h(
      'div.stack-sm',
      null,
      h('p', { class: 'muted', style: { fontSize: 'var(--text-sm)' } }, 'Paste the checksum a download page published and DevBox will tell you whether it matches.'),
      compareInput,
      compareResult,
    ),
  );

  const el = h(
    'div.stack',
    { style: { height: '100%' } },
    h(
      'div',
      { class: 'split split-2', style: { flex: '1 1 auto', minHeight: '0' } },
      textPanel.el,
      digestPanel.el,
    ),
    comparePanel.el,
  );

  const schedule = debounce(() => computeText({ silent: true }), 220);

  /** @param {{ silent?: boolean }} [options] */
  async function computeText(options = {}) {
    const text = source.value;
    if (!text) {
      textDigests = {};
      renderText();
      textPanel.setFooter(h('span', { class: 'muted' }, 'Empty'));
      renderCompare();
      return;
    }
    const started = performance.now();
    try {
      const digests = await Promise.all(ALGORITHMS.map((algorithm) => hashText(algorithm.id, text)));
      textDigests = {};
      for (const digest of digests) {
        textDigests[digest.algorithm] = pick(digest);
      }
    } catch (error) {
      replace(textDigestHost, callout(error instanceof Error ? error.message : String(error), { tone: 'danger' }));
      return;
    }
    textPanel.setFooter(
      h('span', { class: 'muted' }, `${formatBytes(new TextEncoder().encode(text).length)} of UTF-8 · ${formatMs(performance.now() - started)}`),
    );
    renderText();
    renderCompare();
    if (!options.silent) context.recent.add(text, { label: truncate(text, 50) });
  }

  /** @param {import('../lib/hash.js').Digest} digest */
  function pick(digest) {
    return outputFormat === 'base64' ? digest.base64 : outputFormat === 'HEX' ? digest.hexUpper : digest.hex;
  }

  function renderText() {
    if (!Object.keys(textDigests).length) {
      replace(
        textDigestHost,
        emptyState({ icon: 'hash', title: 'No text yet', hint: 'Type on the left and every digest appears here as you go.' }),
      );
      return;
    }
    replace(
      textDigestHost,
      h(
        'div',
        null,
        ...ALGORITHMS.map((algorithm) => digestRow(algorithm, textDigests[algorithm.id])),
      ),
    );
  }

  /**
   * @param {import('../lib/hash.js').Algorithm} algorithm
   * @param {string} value
   */
  function digestRow(algorithm, value) {
    return h(
      'div.digest-row',
      null,
      h(
        'div.digest-name',
        null,
        algorithm.label,
        algorithm.status === 'broken'
          ? badge('broken', { tone: 'danger', title: algorithm.note })
          : algorithm.status === 'legacy'
            ? badge('legacy', { tone: 'warning', title: algorithm.note })
            : null,
      ),
      h('div.digest-value', { title: algorithm.note }, value || '—'),
      copyButton(() => value, { title: `Copy ${algorithm.label}` }),
    );
  }

  /** @param {File} file */
  async function hashTheFile(file) {
    if (running) running.abort();
    running = new AbortController();
    progressWrap.style.display = '';
    progress.set(0);
    clear(fileDigestHost);
    const chosen = fileAlgorithm.value === 'all' ? ALGORITHMS.map((a) => a.id) : [fileAlgorithm.value];
    const started = performance.now();
    /** @type {Record<string, string>} */
    const digests = {};
    try {
      for (const [index, algorithmId] of chosen.entries()) {
        const digest = await hashFile(
          algorithmId,
          file,
          (loaded, total) => progress.set((index + loaded / Math.max(1, total)) / chosen.length),
          running.signal,
        );
        digests[algorithmId] = pick(digest);
      }
      fileResult = { name: file.name, size: file.size, digests, ms: performance.now() - started };
      renderFile();
      renderCompare();
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      replace(fileDigestHost, callout(error instanceof Error ? error.message : String(error), { tone: 'danger' }));
    } finally {
      progressWrap.style.display = 'none';
      running = null;
    }
  }

  function renderFile() {
    if (!fileResult) return;
    replace(
      fileDigestHost,
      h(
        'div',
        null,
        h(
          'div',
          { class: 'row wrap', style: { gap: '8px', marginBottom: '8px' } },
          icon('file', { size: 15 }),
          h('strong', null, truncate(fileResult.name, 40)),
          badge(formatBytes(fileResult.size)),
          badge(formatMs(fileResult.ms)),
        ),
        ...ALGORITHMS.filter((algorithm) => fileResult && fileResult.digests[algorithm.id]).map((algorithm) =>
          digestRow(algorithm, /** @type {any} */ (fileResult).digests[algorithm.id]),
        ),
      ),
    );
  }

  function renderCompare() {
    const expected = compareInput.value.trim();
    if (!expected) {
      replace(compareResult);
      compareInput.classList.remove('is-invalid');
      return;
    }
    const candidates = { ...textDigests, ...(fileResult ? fileResult.digests : {}) };
    const hit = Object.entries(candidates).find(([, value]) => digestsMatch(value, expected));
    if (hit) {
      compareInput.classList.remove('is-invalid');
      replace(
        compareResult,
        callout(`The expected value matches the ${findAlgorithm(hit[0])?.label || hit[0]} digest above.`, {
          tone: 'success',
          title: 'Match',
        }),
      );
    } else {
      compareInput.classList.add('is-invalid');
      replace(
        compareResult,
        callout('No digest above matches this value. Check you picked the right algorithm and the right file.', {
          tone: 'danger',
          title: 'No match',
        }),
      );
    }
  }

  function clearAll() {
    source.value = '';
    textDigests = {};
    fileResult = null;
    compareInput.value = '';
    clear(fileDigestHost);
    renderText();
    renderCompare();
    textPanel.setFooter(h('span', { class: 'muted' }, 'Empty'));
    source.focus();
  }

  return {
    el,
    actions: [
      button({ label: 'Hash', icon: 'play', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => computeText() }),
      button({ label: 'Clear', icon: 'trash', size: 'sm', onClick: () => clearAll() }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Hash the text', allowInInput: true, run: () => computeText() },
      {
        combo: 'mod+shift+c',
        label: 'Copy SHA-256',
        allowInInput: true,
        run: async () => {
          const value = textDigests['SHA-256'] || (fileResult && fileResult.digests['SHA-256']);
          if (!value) return toast('Nothing hashed yet', { type: 'error' });
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(value)) ? 'SHA-256 copied' : 'Could not copy', { type: 'success' });
        },
      },
      { combo: 'mod+shift+backspace', label: 'Clear', allowInInput: true, run: () => clearAll() },
    ],
    onMount() {
      renderText();
      source.focus();
    },
    destroy() {
      if (running) running.abort();
    },
  };
}
