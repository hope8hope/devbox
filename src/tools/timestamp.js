/**
 * Unix timestamp and human date conversion.
 * @module tools/timestamp
 */

import { h, replace, clear, debounce } from '../core/dom.js';
import { toast } from '../core/toast.js';
import { settings, updateSettings } from '../core/settings.js';
import {
  parseTimestamp,
  parseDateInput,
  msToUnit,
  formatInZone,
  isoInZone,
  timeZoneOffset,
  formatOffset,
  relativeTime,
  formatDuration,
  timeZoneList,
  localTimeZone,
  UNIT_LABELS,
} from '../lib/timestamp.js';
import { panel } from '../ui/panel.js';
import { input as textInput, select, field } from '../ui/field.js';
import { button, copyButton, segmented } from '../ui/button.js';
import { badge, errorBox } from '../ui/feedback.js';

export const meta = { id: 'timestamp', name: 'Timestamp', tagline: 'Unix time and human dates' };

const WORLD_ZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/New_York',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Australia/Sydney',
];

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  let zone = settings.get().timeZone || localTimeZone();
  /** @type {'auto'|'s'|'ms'|'us'|'ns'} */
  let unit = settings.get().timestampUnit || 'auto';
  /** @type {Date} */
  let current = new Date();
  let live = true;

  const nowValue = h('div.clock');
  const nowRelative = h('div', { class: 'faint', style: { fontSize: 'var(--text-sm)' } });

  const timestampInput = textInput({
    placeholder: '1700000000',
    mono: true,
    'aria-label': 'Unix timestamp',
    oninput: () => {
      live = false;
      scheduleTimestamp();
    },
  });

  const dateInput = textInput({
    placeholder: '2024-03-10 09:30:00',
    mono: true,
    'aria-label': 'Human readable date',
    oninput: () => {
      live = false;
      scheduleDate();
    },
  });

  const unitSwitch = segmented(
    [
      { value: 'auto', label: 'Auto' },
      { value: 's', label: 'sec' },
      { value: 'ms', label: 'ms' },
      { value: 'us', label: 'µs' },
      { value: 'ns', label: 'ns' },
    ],
    unit,
    (next) => {
      unit = /** @type {any} */ (next);
      [...unitSwitch.children].forEach((child, index) =>
        child.classList.toggle('is-active', ['auto', 's', 'ms', 'us', 'ns'][index] === unit),
      );
      updateSettings({ timestampUnit: unit });
      if (timestampInput.value) applyTimestamp();
      else render();
    },
  );

  const zoneSelect = select(
    timeZoneList().map((value) => ({ value, label: value })),
    {
      value: zone,
      style: { maxWidth: '260px' },
      'aria-label': 'Time zone',
      onchange: (event) => {
        zone = /** @type {HTMLSelectElement} */ (event.target).value;
        updateSettings({ timeZone: zone });
        render();
      },
    },
  );

  const errorHost = h('div');
  const resultHost = h('div');
  const worldHost = h('div');

  const convertPanel = panel(
    { title: 'Convert', icon: 'swap' },
    h(
      'div.stack-sm',
      null,
      h(
        'div',
        { class: 'row wrap', style: { gap: 'var(--space-2)' } },
        h('span', { class: 'muted', style: { width: '92px' } }, 'Unit'),
        unitSwitch,
      ),
      field({
        label: 'Unix timestamp',
        control: timestampInput,
        hint: 'Seconds, milliseconds, microseconds or nanoseconds — Auto guesses from the magnitude.',
      }),
      h(
        'div',
        { class: 'row', style: { justifyContent: 'center', color: 'var(--text-faint)' } },
        button({ icon: 'swap', size: 'sm', variant: 'ghost', title: 'Both fields stay in sync', disabled: true }),
      ),
      field({
        label: 'Human readable date',
        control: dateInput,
        hint: 'ISO 8601, "YYYY-MM-DD HH:mm:ss", or anything the browser understands. Without an offset it is read in the zone below.',
      }),
      field({ label: 'Time zone', control: zoneSelect }),
      errorHost,
    ),
  );

  const resultPanel = panel(
    {
      title: 'Result',
      icon: 'clock',
      tools: [copyButton(() => isoInZone(current, 'UTC'), { title: 'Copy ISO 8601 (UTC)', combo: 'mod+shift+c' })],
    },
    resultHost,
  );

  const nowPanel = panel(
    {
      title: 'Now',
      icon: 'timestamp',
      tools: [
        button({
          label: 'Use now',
          icon: 'reset',
          size: 'sm',
          variant: 'ghost',
          combo: 'mod+enter',
          onClick: () => useNow(),
        }),
      ],
    },
    h(
      'div.stack-sm',
      null,
      nowValue,
      nowRelative,
      h(
        'div',
        { class: 'row wrap', style: { gap: '6px', marginTop: '4px' } },
        ...[
          { label: '-1 h', delta: -3600e3 },
          { label: '-1 d', delta: -86400e3 },
          { label: 'Now', delta: 0 },
          { label: '+1 d', delta: 86400e3 },
          { label: '+7 d', delta: 7 * 86400e3 },
        ].map((preset) =>
          button({
            label: preset.label,
            size: 'sm',
            variant: 'ghost',
            onClick: () => {
              live = false;
              setDate(new Date(Date.now() + preset.delta));
            },
          }),
        ),
      ),
    ),
  );

  const worldPanel = panel({ title: 'Around the world', icon: 'http' }, worldHost);

  const el = h(
    'div',
    { class: 'split split-2', style: { height: '100%', alignItems: 'start' } },
    h('div.stack', null, convertPanel.el, nowPanel.el),
    h('div.stack', null, resultPanel.el, worldPanel.el),
  );

  const scheduleTimestamp = debounce(() => applyTimestamp(), 140);
  const scheduleDate = debounce(() => applyDate(), 220);

  function applyTimestamp() {
    replace(errorHost);
    timestampInput.classList.remove('is-invalid');
    if (!timestampInput.value.trim()) {
      render();
      return;
    }
    const parsed = parseTimestamp(timestampInput.value, unit);
    if (!parsed.ok) {
      timestampInput.classList.add('is-invalid');
      replace(errorHost, errorBox({ message: parsed.error }));
      return;
    }
    current = parsed.value.date;
    dateInput.value = isoInZone(current, zone).slice(0, 19).replace('T', ' ');
    render(parsed.value.unit);
    context.recent.add(timestampInput.value.trim(), { label: formatInZone(current, zone) });
  }

  function applyDate() {
    replace(errorHost);
    dateInput.classList.remove('is-invalid');
    if (!dateInput.value.trim()) {
      render();
      return;
    }
    const parsed = parseDateInput(dateInput.value, zone);
    if (!parsed.ok) {
      dateInput.classList.add('is-invalid');
      replace(errorHost, errorBox({ message: parsed.error }));
      return;
    }
    current = parsed.value.date;
    timestampInput.value = String(msToUnit(current.getTime(), unit === 'auto' ? 's' : unit));
    render();
  }

  /** @param {Date} date */
  function setDate(date) {
    current = date;
    timestampInput.value = String(msToUnit(date.getTime(), unit === 'auto' ? 's' : unit));
    dateInput.value = isoInZone(date, zone).slice(0, 19).replace('T', ' ');
    replace(errorHost);
    render();
  }

  function useNow() {
    live = true;
    setDate(new Date());
    toast('Set to now');
  }

  /** @param {string} [detectedUnit] */
  function render(detectedUnit) {
    const ms = current.getTime();
    const offset = timeZoneOffset(current, zone);
    const rows = [
      ['ISO 8601 (UTC)', current.toISOString()],
      [`ISO 8601 (${zone})`, isoInZone(current, zone)],
      ['RFC 7231 / HTTP', current.toUTCString()],
      ['Local (browser)', formatInZone(current, localTimeZone())],
      ['Unix seconds', String(Math.floor(ms / 1000))],
      ['Unix milliseconds', String(ms)],
      ['Unix microseconds', String(msToUnit(ms, 'us'))],
      ['Relative', relativeTime(ms)],
      ['Day of week', new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: zone }).format(current)],
      ['Day of year', String(dayOfYear(current, zone))],
      ['Week (ISO)', String(isoWeek(current))],
      ['Zone offset', `${formatOffset(offset)} (${zone})`],
    ];

    replace(
      resultHost,
      h(
        'div.stack-sm',
        null,
        h(
          'div',
          { class: 'row wrap', style: { gap: '6px' } },
          detectedUnit && unit === 'auto' ? badge(`read as ${UNIT_LABELS[detectedUnit]}`, { tone: 'accent' }) : null,
          badge(relativeTime(ms), { tone: ms > Date.now() ? 'info' : 'default' }),
          Math.abs(ms - Date.now()) > 86400e3
            ? badge(`${formatDuration(Math.abs(ms - Date.now()) / 1000)} from now`)
            : null,
        ),
        h(
          'table.table',
          null,
          h(
            'tbody',
            null,
            ...rows.map(([label, value]) =>
              h(
                'tr',
                null,
                h('td', { style: { color: 'var(--text-muted)', whiteSpace: 'nowrap' } }, label),
                h('td', { class: 'cell-mono' }, value),
                h('td', { style: { textAlign: 'right', width: '32px' } }, copyButton(() => value)),
              ),
            ),
          ),
        ),
      ),
    );

    clear(worldHost);
    const zones = [...new Set([zone, localTimeZone(), ...WORLD_ZONES])].slice(0, 10);
    for (const name of zones) {
      worldHost.appendChild(
        h(
          'div.zone-row',
          null,
          h(
            'span.zone-name',
            { title: name },
            name === zone ? h('strong', { style: { color: 'var(--accent)' } }, name) : name,
            ' ',
            h('span', { class: 'faint' }, formatOffset(timeZoneOffset(current, name))),
          ),
          h('span.zone-time', null, formatInZone(current, name)),
        ),
      );
    }
  }

  function tick() {
    const now = new Date();
    nowValue.textContent = String(Math.floor(now.getTime() / 1000));
    nowRelative.textContent = `${now.toISOString()} · ${formatInZone(now, zone)}`;
    if (live) {
      current = now;
      render();
    }
  }

  const timer = window.setInterval(tick, 1000);

  const initial = context.params.get('t');
  if (initial) {
    timestampInput.value = initial;
    live = false;
  }

  return {
    el,
    actions: [
      button({ label: 'Now', icon: 'clock', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => useNow() }),
      button({
        label: 'Clear',
        icon: 'trash',
        size: 'sm',
        onClick: () => {
          timestampInput.value = '';
          dateInput.value = '';
          live = true;
          replace(errorHost);
          render();
        },
      }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Set to now', allowInInput: true, run: () => useNow() },
      {
        combo: 'mod+shift+c',
        label: 'Copy ISO 8601 (UTC)',
        allowInInput: true,
        run: async () => {
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(current.toISOString())) ? 'ISO 8601 copied' : 'Could not copy', { type: 'success' });
        },
      },
    ],
    onMount() {
      tick();
      if (timestampInput.value) applyTimestamp();
      else render();
    },
    destroy() {
      window.clearInterval(timer);
    },
  };
}

/**
 * @param {Date} date
 * @param {string} zone
 * @returns {number}
 */
function dayOfYear(date, zone) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(date)
    .split('-')
    .map(Number);
  const start = Date.UTC(parts[0], 0, 1);
  const day = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.round((day - start) / 86400000) + 1;
}

/**
 * ISO 8601 week number.
 * @param {Date} date
 * @returns {number}
 */
function isoWeek(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNumber = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNumber + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNumber = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNumber + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86400000));
}
