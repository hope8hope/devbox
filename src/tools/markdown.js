/**
 * Markdown editor with a live preview.
 * @module tools/markdown
 */

import { h, clear, debounce } from '../core/dom.js';
import { toast } from '../core/toast.js';
import { downloadText } from '../core/clipboard.js';
import { pluralize, formatBytes, truncate } from '../core/format.js';
import { renderMarkdown } from '../lib/markdown.js';
import { panel } from '../ui/panel.js';
import { editor } from '../ui/field.js';
import { button, copyButton, segmented } from '../ui/button.js';
import { badge, callout } from '../ui/feedback.js';

export const meta = { id: 'markdown', name: 'Markdown', tagline: 'Write with a live preview' };

const SAMPLE = `# DevBox

A **local-first** toolbox for the small jobs that interrupt real work.

## Why

- No account, no upload, no telemetry
- Every tool is a separate module
- \`Ctrl\`/\`Cmd\` + \`K\` opens the command palette

> Decoding a JWT is not the same as verifying it.

## Checklist

- [x] JSON formatter
- [x] QR encoder written from scratch
- [ ] Your idea here

| Tool | Shortcut |
| :--- | -------: |
| JSON | Alt+2 |
| JWT  | Alt+3 |

\`\`\`js
const digest = await hashText('SHA-256', 'hello');
console.log(digest.hex);
\`\`\`

Read more at <https://example.com/devbox>.
`;

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  /** @type {'split'|'edit'|'preview'} */
  let view = 'split';

  const source = editor({
    placeholder: 'Write Markdown here…',
    'aria-label': 'Markdown source',
    class: 'editor is-wrapped',
    oninput: () => schedule(),
    onkeydown: handleKeys,
  });

  const preview = h('div', { class: 'markdown-preview' });
  const tocHost = h('div');

  const editorPanel = panel(
    {
      title: 'Editor',
      icon: 'markdown',
      flush: true,
      tools: [
        button({
          icon: 'file',
          size: 'sm',
          variant: 'ghost',
          title: 'Insert a sample document',
          onClick: () => {
            source.value = SAMPLE;
            render();
          },
        }),
        copyButton(() => source.value, { title: 'Copy the Markdown source' }),
        button({
          icon: 'download',
          size: 'sm',
          variant: 'ghost',
          title: 'Download as .md',
          onClick: () => {
            if (!source.value.trim()) return toast('Nothing to download', { type: 'error' });
            downloadText('document.md', source.value, 'text/markdown');
          },
        }),
        button({ icon: 'trash', size: 'sm', variant: 'ghost', title: 'Clear', onClick: () => clearAll() }),
      ],
      footer: [h('span', { class: 'muted' }, 'Empty')],
    },
    source,
  );

  const previewPanel = panel(
    {
      title: 'Preview',
      icon: 'eye',
      flush: true,
      tools: [
        button({
          icon: 'code',
          size: 'sm',
          variant: 'ghost',
          title: 'Copy the rendered HTML',
          onClick: async () => {
            const { html } = renderMarkdown(source.value);
            const { copyText } = await import('../core/clipboard.js');
            toast((await copyText(html)) ? 'HTML copied' : 'Could not copy', { type: 'success' });
          },
        }),
      ],
      footer: [h('span', { class: 'muted' }, 'Nothing to preview')],
    },
    preview,
  );

  const viewSwitch = segmented(
    [
      { value: 'edit', label: 'Edit' },
      { value: 'split', label: 'Split' },
      { value: 'preview', label: 'Preview' },
    ],
    view,
    (next) => setView(/** @type {any} */ (next)),
  );

  const splitHost = h(
    'div',
    { class: 'split split-2', style: { flex: '1 1 auto', minHeight: '0' } },
    editorPanel.el,
    previewPanel.el,
  );

  const el = h(
    'div.stack',
    { style: { height: '100%' } },
    h(
      'div',
      { class: 'row wrap', style: { gap: 'var(--space-3)' } },
      viewSwitch,
      h('span', { class: 'spacer' }),
      tocHost,
    ),
    splitHost,
    callout(
      'Raw HTML in the source is escaped rather than rendered, and only http, https, mailto and tel links are kept. That keeps the preview safe to point at somebody else’s README.',
      { tone: 'info', title: 'About this preview' },
    ),
  );

  const schedule = debounce(() => render({ silent: true }), 140);

  /** @param {'split'|'edit'|'preview'} next */
  function setView(next) {
    view = next;
    [...viewSwitch.children].forEach((child, index) =>
      child.classList.toggle('is-active', ['edit', 'split', 'preview'][index] === view),
    );
    editorPanel.el.style.display = view === 'preview' ? 'none' : '';
    previewPanel.el.style.display = view === 'edit' ? 'none' : '';
    splitHost.classList.toggle('split-2', view === 'split');
  }

  /** @param {{ silent?: boolean }} [options] */
  function render(options = {}) {
    const text = source.value;
    const result = renderMarkdown(text);

    // The renderer escapes every input, so this HTML is ours, not the user's.
    preview.innerHTML = result.html;

    if (!text.trim()) {
      editorPanel.setFooter(h('span', { class: 'muted' }, 'Empty — start typing, or insert the sample'));
      previewPanel.setFooter(h('span', { class: 'muted' }, 'Nothing to preview'));
      clear(tocHost);
      return;
    }

    editorPanel.setFooter(
      h(
        'span',
        { class: 'muted' },
        `${pluralize(result.stats.words, 'word')} · ${pluralize(result.stats.lines, 'line')} · ${formatBytes(result.stats.characters)}`,
      ),
    );
    previewPanel.setFooter(
      h('span', { class: 'muted' }, `${pluralize(result.headings.length, 'heading')}`),
      badge(`${result.stats.readingMinutes} min read`),
    );

    clear(tocHost);
    if (result.headings.length) {
      tocHost.appendChild(
        h(
          'div',
          { class: 'row wrap', style: { gap: '4px', justifyContent: 'flex-end' } },
          ...result.headings.slice(0, 8).map((heading) =>
            button({
              label: truncate(heading.text, 22),
              size: 'sm',
              variant: 'ghost',
              title: `Jump to "${heading.text}"`,
              onClick: () => {
                const target = preview.querySelector(`#${CSS.escape(heading.id)}`);
                if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            }),
          ),
        ),
      );
    }

    if (!options.silent) context.recent.add(text, { label: truncate(result.headings[0]?.text || text, 50) });
  }

  /** @param {Event} event */
  function handleKeys(event) {
    const keyEvent = /** @type {KeyboardEvent} */ (event);
    if (keyEvent.key !== 'Tab' || keyEvent.metaKey || keyEvent.ctrlKey || keyEvent.altKey) return;
    event.preventDefault();
    source.setRangeText('  ', source.selectionStart, source.selectionEnd, 'end');
    schedule();
  }

  /**
   * Wrap the selection (or place the caret between the markers).
   * @param {string} marker
   */
  function wrapSelection(marker) {
    if (document.activeElement !== source) source.focus();
    const start = source.selectionStart;
    const end = source.selectionEnd;
    const selected = source.value.slice(start, end);
    source.setRangeText(`${marker}${selected}${marker}`, start, end, 'end');
    if (start === end) source.setSelectionRange(start + marker.length, start + marker.length);
    else source.setSelectionRange(start + marker.length, end + marker.length);
    render({ silent: true });
  }

  function clearAll() {
    source.value = '';
    render();
    source.focus();
  }

  const initial = context.params.get('text');
  if (initial) source.value = initial;

  return {
    el,
    actions: [
      button({
        label: 'Copy HTML',
        icon: 'code',
        size: 'sm',
        onClick: async () => {
          const { html } = renderMarkdown(source.value);
          if (!html) return toast('Nothing to copy', { type: 'error' });
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(html)) ? 'HTML copied' : 'Could not copy', { type: 'success' });
        },
      }),
      button({
        label: 'Download .md',
        icon: 'download',
        size: 'sm',
        variant: 'primary',
        onClick: () => {
          if (!source.value.trim()) return toast('Nothing to download', { type: 'error' });
          downloadText('document.md', source.value, 'text/markdown');
        },
      }),
    ],
    shortcuts: [
      { combo: 'mod+b', label: 'Bold', allowInInput: true, run: () => wrapSelection('**') },
      { combo: 'mod+i', label: 'Italic', allowInInput: true, run: () => wrapSelection('_') },
      { combo: 'mod+e', label: 'Inline code', allowInInput: true, run: () => wrapSelection('`') },
      { combo: 'mod+enter', label: 'Refresh the preview', allowInInput: true, run: () => render() },
      { combo: 'mod+shift+p', label: 'Cycle edit / split / preview', allowInInput: true, run: () => setView(view === 'split' ? 'preview' : view === 'preview' ? 'edit' : 'split') },
      {
        combo: 'mod+shift+c',
        label: 'Copy rendered HTML',
        allowInInput: true,
        run: async () => {
          const { html } = renderMarkdown(source.value);
          if (!html) return toast('Nothing to copy', { type: 'error' });
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(html)) ? 'HTML copied' : 'Could not copy', { type: 'success' });
        },
      },
      { combo: 'mod+shift+backspace', label: 'Clear', allowInInput: true, run: () => clearAll() },
    ],
    onMount() {
      setView('split');
      render({ silent: true });
      source.focus();
    },
  };
}
