/**
 * Regular expression tester.
 * @module tools/regex
 */

import { h, replace, clear, debounce } from '../core/dom.js';
import { toast } from '../core/toast.js';
import { pluralize, formatMs, truncate } from '../core/format.js';
import { REGEX_FLAGS, runRegex, buildSegments, replaceWith, countGroups, looksCatastrophic } from '../lib/regex.js';
import { panel } from '../ui/panel.js';
import { editor, input as textInput, select } from '../ui/field.js';
import { button, copyButton } from '../ui/button.js';
import { highlightedText } from '../ui/code.js';
import { badge, callout, emptyState, errorBox } from '../ui/feedback.js';
import { tabs } from '../ui/tabs.js';

export const meta = { id: 'regex', name: 'Regex', tagline: 'Test patterns against real text' };

const PRESETS = [
  { value: '', label: 'Common patterns…' },
  { value: '[\\w.+-]+@[\\w-]+\\.[\\w.-]+', label: 'Email address' },
  { value: 'https?://[^\\s"\'<>]+', label: 'URL' },
  { value: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', label: 'IPv4 address' },
  { value: '\\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\b', label: 'UUID' },
  { value: '#(?:[0-9a-fA-F]{3}){1,2}\\b', label: 'Hex colour' },
  { value: '\\d{4}-\\d{2}-\\d{2}', label: 'ISO date' },
  { value: '(?<major>\\d+)\\.(?<minor>\\d+)\\.(?<patch>\\d+)', label: 'Semantic version (named groups)' },
  { value: '^\\s*$', label: 'Blank line' },
  { value: '(\\w+)\\s+\\1', label: 'Repeated word (backreference)' },
];

const SAMPLE_TEXT = `Ada Lovelace <ada@example.com> signed in from 192.168.1.24 at 2024-03-10.
Grace Hopper <grace@navy.mil> signed in from 10.0.0.7 at 2024-03-11.
Failed login for root from 203.0.113.9 — see https://status.example.com/incidents/42
Build v1.4.2 finished in 3m12s. Next release v2.0.0-rc.1.`;

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  let flags = 'gm';
  /** @type {ReturnType<typeof runRegex>|null} */
  let result = null;

  const patternInput = textInput({
    placeholder: '\\d{4}-\\d{2}-\\d{2}',
    'aria-label': 'Regular expression',
    mono: true,
    style: { borderRadius: '0' },
    oninput: () => schedule(),
  });

  const flagsLabel = h('span', null, flags);
  const subject = editor({
    placeholder: 'Text to test against…',
    'aria-label': 'Test string',
    class: 'editor is-wrapped',
    oninput: () => schedule(),
  });

  const highlightHost = h('pre', { class: 'code-view is-wrapped', style: { minHeight: '100%' } });
  const matchesHost = h('div');
  const replaceResult = h('pre', { class: 'code-view is-wrapped' });
  const replacementInput = textInput({
    placeholder: '$1 or $<name>',
    mono: true,
    oninput: () => renderReplace(),
  });
  const errorHost = h('div');
  const statsRow = h('div', { class: 'row wrap', style: { gap: '6px' } });

  const flagList = h(
    'div.flag-list',
    null,
    ...REGEX_FLAGS.filter((flag) => flag.flag !== 'd').map((flag) =>
      h(
        'button',
        {
          class: `flag-toggle${flags.includes(flag.flag) ? ' is-on' : ''}`,
          type: 'button',
          title: flag.description,
          'data-flag': flag.flag,
          onclick: () => toggleFlag(flag.flag),
        },
        h('b', null, flag.flag),
        flag.name,
      ),
    ),
  );

  const presetSelect = select(PRESETS, {
    style: { width: 'auto' },
    onchange: (event) => {
      const target = /** @type {HTMLSelectElement} */ (event.target);
      if (!target.value) return;
      patternInput.value = target.value;
      target.value = '';
      run();
      patternInput.focus();
    },
  });

  const patternPanel = panel(
    {
      title: 'Pattern',
      icon: 'regex',
      class: 'panel-fixed',
      tools: [presetSelect, copyButton(() => `/${patternInput.value}/${flags}`, { title: 'Copy as a literal' })],
    },
    h(
      'div.stack-sm',
      null,
      h(
        'div.regex-input-row',
        null,
        h('span.regex-delim', null, '/'),
        patternInput,
        h('span.regex-delim', null, flagsLabel),
      ),
      flagList,
      errorHost,
      statsRow,
    ),
  );

  const subjectTabs = tabs([
    { id: 'edit', label: 'Test string', render: () => subject },
    { id: 'highlight', label: 'Highlighted', render: () => highlightHost },
  ], { onChange: () => render() });

  const subjectPanel = panel(
    {
      title: 'Subject',
      icon: 'file',
      flush: true,
      tools: [
        button({
          icon: 'file',
          size: 'sm',
          variant: 'ghost',
          title: 'Insert sample text',
          onClick: () => {
            subject.value = SAMPLE_TEXT;
            if (!patternInput.value) patternInput.value = '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b';
            run();
          },
        }),
        button({ icon: 'trash', size: 'sm', variant: 'ghost', title: 'Clear', onClick: () => clearAll() }),
      ],
    },
    subjectTabs.el,
  );

  const resultTabs = tabs([
    { id: 'matches', label: 'Matches', render: () => matchesHost },
    {
      id: 'replace',
      label: 'Replace',
      render: () =>
        h(
          'div.stack-sm',
          { style: { padding: 'var(--space-3)' } },
          h('div.field-label', null, 'Replacement'),
          replacementInput,
          h('span.field-hint', null, 'Use $1, $2 for numbered groups, $<name> for named ones, $& for the whole match.'),
          replaceResult,
        ),
    },
  ], { onChange: () => render() });

  const resultPanel = panel(
    {
      title: 'Result',
      icon: 'search',
      flush: true,
      tools: [copyButton(() => matchesAsText(), { title: 'Copy matches' })],
      footer: [h('span', { class: 'muted' }, 'No matches yet')],
    },
    resultTabs.el,
  );

  const el = h(
    'div.stack',
    { style: { height: '100%' } },
    patternPanel.el,
    h('div', { class: 'split split-2', style: { flex: '1 1 auto', minHeight: '0' } }, subjectPanel.el, resultPanel.el),
  );

  const schedule = debounce(() => run({ silent: true }), 160);

  /** @param {string} flag */
  function toggleFlag(flag) {
    flags = flags.includes(flag) ? flags.replace(flag, '') : flags + flag;
    flagsLabel.textContent = flags || '—';
    for (const node of flagList.querySelectorAll('.flag-toggle')) {
      node.classList.toggle('is-on', flags.includes(node.getAttribute('data-flag') || ''));
    }
    run();
  }

  /** @param {{ silent?: boolean }} [options] */
  function run(options = {}) {
    const pattern = patternInput.value;
    replace(errorHost);
    clear(statsRow);
    patternInput.classList.remove('is-invalid');

    if (!pattern) {
      result = null;
      render();
      return;
    }
    if (looksCatastrophic(pattern)) {
      replace(
        errorHost,
        callout(
          'Nested quantifiers like (a+)+ can take exponential time on some inputs. Test with a short string first.',
          { tone: 'warning', title: 'Possible catastrophic backtracking' },
        ),
      );
    }
    result = runRegex(pattern, flags, subject.value, { limit: 5000 });
    if (!result.ok) {
      patternInput.classList.add('is-invalid');
      replace(errorHost, errorBox({ message: result.error, hint: result.hint }));
    } else if (!options.silent && subject.value.trim()) {
      context.recent.add(pattern, { label: `/${truncate(pattern, 40)}/${flags}` });
    }
    render();
  }

  function render() {
    if (!result || !result.ok) {
      replace(highlightHost);
      highlightHost.textContent = subject.value;
      replace(
        matchesHost,
        emptyState({
          icon: 'regex',
          title: result && !result.ok ? 'Fix the pattern' : 'No pattern yet',
          hint:
            result && !result.ok
              ? 'The expression could not be compiled — see the message above.'
              : 'Type a regular expression to see matches highlighted here.',
        }),
      );
      resultPanel.setFooter(h('span', { class: 'muted' }, 'No matches yet'));
      return;
    }

    const matches = result.matches;
    clear(statsRow);
    // Element.append() stringifies null, so drop the empty slots first.
    replace(
      statsRow,
      badge(pluralize(matches.length, 'match', 'matches'), { tone: matches.length ? 'success' : 'default' }),
      badge(pluralize(countGroups(patternInput.value), 'group')),
      badge(formatMs(result.elapsedMs)),
      result.truncated ? badge('Limit reached', { tone: 'warning', title: 'Stopped after 5000 matches' }) : null,
      !result.global && matches.length ? badge('Add /g for all matches', { tone: 'info' }) : null,
    );

    // Highlighted view
    clear(highlightHost);
    if (subject.value) {
      highlightHost.appendChild(highlightedText(subject.value, buildSegments(subject.value, matches)));
    }

    // Matches list
    if (!matches.length) {
      replace(
        matchesHost,
        emptyState({
          icon: 'search',
          title: 'No matches',
          hint: subject.value.trim() ? 'The pattern is valid, it just does not match this text.' : 'Add some text to test against.',
        }),
      );
    } else {
      replace(
        matchesHost,
        h(
          'div',
          null,
          ...matches.slice(0, 500).map((match, index) =>
            h(
              'div.match-list-item',
              null,
              h(
                'div',
                { class: 'row', style: { gap: '8px' } },
                h('span.match-index', null, `#${index + 1}`),
                h('span', { style: { color: 'var(--accent)', wordBreak: 'break-all' } }, match.value || '(empty match)'),
                h('span', { class: 'spacer' }),
                h('span', { class: 'faint' }, `${match.index}–${match.end}`),
                copyButton(() => match.value),
              ),
              match.groups.length
                ? h(
                    'div',
                    { style: { marginTop: '4px', marginLeft: '24px' } },
                    ...match.groups.map((group) =>
                      h(
                        'span.group-chip',
                        { title: group.start >= 0 ? `offset ${group.start}–${group.end}` : undefined },
                        h('b', null, group.name ? `${group.number}:${group.name}` : String(group.number)),
                        group.value === undefined ? h('span', { class: 'faint' }, 'undefined') : group.value || '(empty)',
                      ),
                    ),
                  )
                : null,
            ),
          ),
          matches.length > 500
            ? h('div', { class: 'match-list-item faint' }, `… and ${matches.length - 500} more`)
            : null,
        ),
      );
    }

    resultPanel.setFooter(
      h('span', { class: 'muted' }, `${pluralize(matches.length, 'match', 'matches')} in ${formatMs(result.elapsedMs)}`),
    );
    renderReplace();
  }

  function renderReplace() {
    if (!result || !result.ok) {
      replaceResult.textContent = '';
      return;
    }
    const replaced = replaceWith(patternInput.value, flags, subject.value, replacementInput.value);
    replaceResult.textContent = replaced.ok ? replaced.value : replaced.error;
  }

  function matchesAsText() {
    if (!result || !result.ok) return '';
    return result.matches.map((match) => match.value).join('\n');
  }

  function clearAll() {
    patternInput.value = '';
    subject.value = '';
    replacementInput.value = '';
    run();
    patternInput.focus();
  }

  const initialPattern = context.params.get('pattern');
  if (initialPattern) patternInput.value = initialPattern;

  return {
    el,
    actions: [
      button({ label: 'Run', icon: 'play', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => run() }),
      button({ label: 'Clear', icon: 'trash', size: 'sm', onClick: () => clearAll() }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Run', allowInInput: true, run: () => run() },
      { combo: 'mod+shift+g', label: 'Toggle global flag', allowInInput: true, run: () => toggleFlag('g') },
      { combo: 'mod+shift+i', label: 'Toggle ignore case', allowInInput: true, run: () => toggleFlag('i') },
      {
        combo: 'mod+shift+c',
        label: 'Copy matches',
        allowInInput: true,
        run: async () => {
          const text = matchesAsText();
          if (!text) {
            toast('No matches to copy', { type: 'error' });
            return;
          }
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(text)) ? 'Matches copied' : 'Could not copy', { type: 'success' });
        },
      },
      { combo: 'mod+shift+backspace', label: 'Clear', allowInInput: true, run: () => clearAll() },
    ],
    onMount() {
      flagsLabel.textContent = flags;
      run({ silent: true });
      patternInput.focus();
    },
  };
}
