/**
 * Unix timestamp <-> human readable date conversion, with real timezone
 * support built on `Intl.DateTimeFormat` (no timezone database shipped).
 *
 * @module lib/timestamp
 */

/** @typedef {'s'|'ms'|'us'|'ns'} TimeUnit */

export const UNIT_LABELS = {
  s: 'seconds',
  ms: 'milliseconds',
  us: 'microseconds',
  ns: 'nanoseconds',
};

const UNIT_DIVISOR = { s: 1e-3, ms: 1, us: 1e3, ns: 1e6 };

/**
 * Guess the unit of a raw numeric timestamp by magnitude.
 *
 * Boundaries are chosen so that any plausible "now" (1973..2286 in seconds)
 * lands in the right bucket.
 *
 * @param {number} value
 * @returns {TimeUnit}
 */
export function detectUnit(value) {
  const abs = Math.abs(value);
  if (abs >= 1e16) return 'ns';
  if (abs >= 1e13) return 'us';
  if (abs >= 1e11) return 'ms';
  return 's';
}

/**
 * @typedef {object} TimestampValue
 * @property {number} ms      Milliseconds since the Unix epoch.
 * @property {Date} date
 * @property {TimeUnit} unit  Unit the input was interpreted as.
 * @property {number} input   The numeric value that was parsed.
 */

/**
 * @typedef {{ ok: true, value: TimestampValue }} TimestampOk
 * @typedef {{ ok: false, error: string }} TimestampFail
 */

/** Latest instant a JS Date can represent. */
const MAX_TIME = 8.64e15;

/**
 * Parse a numeric timestamp.
 * @param {string|number} input
 * @param {TimeUnit|'auto'} [unit]
 * @returns {TimestampOk | TimestampFail}
 */
export function parseTimestamp(input, unit = 'auto') {
  const text = String(input ?? '').trim().replace(/[_,\s]/g, '');
  if (!text) return { ok: false, error: 'Enter a timestamp' };
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) {
    return { ok: false, error: 'Not a number — use the date field for human readable input' };
  }
  const numeric = Number(text);
  if (!Number.isFinite(numeric)) return { ok: false, error: 'Number is out of range' };
  const resolved = unit === 'auto' ? detectUnit(numeric) : unit;
  const ms = numeric / UNIT_DIVISOR[resolved];
  if (!Number.isFinite(ms) || Math.abs(ms) > MAX_TIME) {
    return { ok: false, error: 'Outside the range JavaScript dates can represent (±275760 years)' };
  }
  return { ok: true, value: { ms, date: new Date(ms), unit: resolved, input: numeric } };
}

/**
 * Convert milliseconds into the requested unit.
 * @param {number} ms
 * @param {TimeUnit} unit
 * @returns {number}
 */
export function msToUnit(ms, unit) {
  const value = ms * UNIT_DIVISOR[unit];
  return unit === 's' ? Math.floor(value) : Math.round(value);
}

/**
 * The offset of a timezone at a given instant, in minutes east of UTC.
 * @param {Date} date
 * @param {string} timeZone IANA name, e.g. `Europe/Berlin`.
 * @returns {number}
 */
export function timeZoneOffset(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  /** @type {Record<string, number>} */
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(
    map.year,
    map.month - 1,
    map.day,
    map.hour === 24 ? 0 : map.hour,
    map.minute,
    map.second,
  );
  return Math.round((asUtc - date.getTime()) / 60000);
}

/**
 * Format an offset in minutes as `+02:00`.
 * @param {number} minutes
 * @returns {string}
 */
export function formatOffset(minutes) {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/**
 * Convert wall-clock components in a timezone into an epoch value.
 * @param {{ year: number, month: number, day: number, hour?: number, minute?: number, second?: number, ms?: number }} parts
 * @param {string} timeZone
 * @returns {number} milliseconds since epoch
 */
export function zonedPartsToMs(parts, timeZone) {
  const naive = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour || 0,
    parts.minute || 0,
    parts.second || 0,
    parts.ms || 0,
  );
  const firstGuess = naive - timeZoneOffset(new Date(naive), timeZone) * 60000;
  const secondOffset = timeZoneOffset(new Date(firstGuess), timeZone);
  return naive - secondOffset * 60000;
}

/**
 * Format an instant in a timezone.
 * @param {Date} date
 * @param {string} timeZone
 * @param {Intl.DateTimeFormatOptions} [options]
 * @returns {string}
 */
export function formatInZone(date, timeZone, options = {}) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    ...options,
  }).format(date);
}

/**
 * ISO 8601 string with the offset of the given timezone, e.g.
 * `2024-03-10T09:30:00.000+01:00`.
 * @param {Date} date
 * @param {string} timeZone
 * @returns {string}
 */
export function isoInZone(date, timeZone) {
  const offset = timeZoneOffset(date, timeZone);
  const shifted = new Date(date.getTime() + offset * 60000);
  const base = shifted.toISOString().replace('Z', '');
  return `${base}${offset === 0 ? 'Z' : formatOffset(offset)}`;
}

/**
 * Human friendly relative time ("in 5 minutes", "3 days ago").
 * @param {number} ms   Target instant.
 * @param {number} [now]
 * @returns {string}
 */
export function relativeTime(ms, now = Date.now()) {
  const diff = ms - now;
  const abs = Math.abs(diff);
  /** @type {[Intl.RelativeTimeFormatUnit, number][]} */
  const steps = [
    ['year', 31536000000],
    ['month', 2592000000],
    ['week', 604800000],
    ['day', 86400000],
    ['hour', 3600000],
    ['minute', 60000],
    ['second', 1000],
  ];
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of steps) {
    if (abs >= size || unit === 'second') {
      return rtf.format(Math.round(diff / size), unit);
    }
  }
  return 'now';
}

/**
 * Break a duration in seconds into `1d 2h 3m 4s`.
 * @param {number} seconds
 * @returns {string}
 */
export function formatDuration(seconds) {
  const abs = Math.abs(Math.round(seconds));
  if (abs < 1) return '0s';
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const minutes = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  if (secs && parts.length < 3) parts.push(`${secs}s`);
  return parts.join(' ');
}

/**
 * Parse a human readable date. Accepts ISO 8601, `YYYY-MM-DD HH:mm:ss`,
 * RFC 2822 and anything else the engine understands. When the text has no
 * explicit offset it is interpreted in `timeZone`.
 *
 * @param {string} input
 * @param {string} timeZone
 * @returns {TimestampOk | TimestampFail}
 */
export function parseDateInput(input, timeZone) {
  const text = String(input || '').trim();
  if (!text) return { ok: false, error: 'Enter a date' };
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) || /\b(?:GMT|UTC)\b/i.test(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/.exec(text);
  if (iso && !hasZone) {
    const ms = zonedPartsToMs(
      {
        year: Number(iso[1]),
        month: Number(iso[2]),
        day: Number(iso[3]),
        hour: Number(iso[4] || 0),
        minute: Number(iso[5] || 0),
        second: Number(iso[6] || 0),
        ms: Number((iso[7] || '0').padEnd(3, '0')),
      },
      timeZone,
    );
    return { ok: true, value: { ms, date: new Date(ms), unit: 'ms', input: ms } };
  }
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) {
    return { ok: false, error: 'Could not understand that date. Try 2024-03-10 09:30 or an ISO 8601 string.' };
  }
  return { ok: true, value: { ms: parsed, date: new Date(parsed), unit: 'ms', input: parsed } };
}

/**
 * The timezone the browser is configured for.
 * @returns {string}
 */
export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** A short, curated fallback list for engines without `supportedValuesOf`. */
const COMMON_ZONES = [
  'UTC',
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'Europe/Moscow',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'Asia/Dubai',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Bangkok',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Sydney',
  'Pacific/Auckland',
];

/**
 * Every timezone the runtime knows about, local zone first.
 * @returns {string[]}
 */
export function timeZoneList() {
  /** @type {string[]} */
  let zones = [];
  try {
    // @ts-ignore - not in every lib.dom yet
    if (typeof Intl.supportedValuesOf === 'function') {
      // @ts-ignore
      zones = Intl.supportedValuesOf('timeZone');
    }
  } catch {
    zones = [];
  }
  if (!zones.length) zones = COMMON_ZONES.slice();
  const local = localTimeZone();
  const unique = new Set(['UTC', local, ...zones]);
  return [...unique];
}

/**
 * Validate a timezone identifier.
 * @param {string} timeZone
 * @returns {boolean}
 */
export function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}
