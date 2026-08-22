import { describe, it, expect } from '../harness.js';
import {
  detectUnit,
  parseTimestamp,
  msToUnit,
  timeZoneOffset,
  formatOffset,
  zonedPartsToMs,
  isoInZone,
  relativeTime,
  formatDuration,
  parseDateInput,
  isValidTimeZone,
  timeZoneList,
  localTimeZone,
} from '../../src/lib/timestamp.js';

describe('timestamp/units', () => {
  it('guesses the unit from magnitude', () => {
    expect(detectUnit(1700000000)).toBe('s');
    expect(detectUnit(1700000000000)).toBe('ms');
    expect(detectUnit(1700000000000000)).toBe('us');
    expect(detectUnit(1700000000000000000)).toBe('ns');
    expect(detectUnit(0)).toBe('s');
    expect(detectUnit(-1700000000)).toBe('s');
  });

  it('converts seconds to a date', () => {
    const result = parseTimestamp('1700000000');
    expect(result.ok).toBe(true);
    const value = /** @type {any} */ (result).value;
    expect(value.unit).toBe('s');
    expect(value.ms).toBe(1700000000000);
    expect(value.date.toISOString()).toBe('2023-11-14T22:13:20.000Z');
  });

  it('honours an explicit unit', () => {
    expect(/** @type {any} */ (parseTimestamp('1700000000', 'ms')).value.ms).toBe(1700000000);
    expect(/** @type {any} */ (parseTimestamp('1700000000000000', 'us')).value.ms).toBe(1700000000000);
    expect(/** @type {any} */ (parseTimestamp('1700000000000000000', 'ns')).value.ms).toBe(1700000000000);
  });

  it('tolerates separators and whitespace', () => {
    expect(/** @type {any} */ (parseTimestamp(' 1_700_000_000 ')).value.ms).toBe(1700000000000);
  });

  it('rejects text and out of range values', () => {
    expect(parseTimestamp('').ok).toBe(false);
    expect(/** @type {any} */ (parseTimestamp('yesterday')).error).toMatch('Not a number');
    expect(/** @type {any} */ (parseTimestamp('999999999999999999999999', 'ms')).error).toMatch('range');
  });

  it('converts back out of milliseconds', () => {
    expect(msToUnit(1700000000123, 's')).toBe(1700000000);
    expect(msToUnit(1700000000123, 'ms')).toBe(1700000000123);
    expect(msToUnit(1700000000123, 'us')).toBe(1700000000123000);
  });

  it('round trips through every unit', () => {
    const ms = 1700000000000;
    for (const unit of /** @type {const} */ (['s', 'ms', 'us', 'ns'])) {
      const value = msToUnit(ms, unit);
      expect(/** @type {any} */ (parseTimestamp(String(value), unit)).value.ms).toBe(ms);
    }
  });
});

describe('timestamp/timezones', () => {
  it('knows standard and daylight offsets', () => {
    const winter = new Date('2024-01-15T12:00:00Z');
    const summer = new Date('2024-07-15T12:00:00Z');
    expect(timeZoneOffset(winter, 'UTC')).toBe(0);
    expect(timeZoneOffset(winter, 'America/New_York')).toBe(-300);
    expect(timeZoneOffset(summer, 'America/New_York')).toBe(-240);
    expect(timeZoneOffset(winter, 'Europe/Berlin')).toBe(60);
    expect(timeZoneOffset(summer, 'Europe/Berlin')).toBe(120);
    expect(timeZoneOffset(winter, 'Asia/Kolkata')).toBe(330);
    expect(timeZoneOffset(winter, 'Pacific/Auckland')).toBe(780);
  });

  it('formats offsets', () => {
    expect(formatOffset(0)).toBe('+00:00');
    expect(formatOffset(330)).toBe('+05:30');
    expect(formatOffset(-300)).toBe('-05:00');
  });

  it('converts wall clock time in a zone to an instant', () => {
    expect(zonedPartsToMs({ year: 2024, month: 3, day: 10, hour: 12 }, 'UTC')).toBe(Date.UTC(2024, 2, 10, 12));
    expect(zonedPartsToMs({ year: 2024, month: 1, day: 15, hour: 7 }, 'America/New_York')).toBe(
      Date.UTC(2024, 0, 15, 12),
    );
    expect(zonedPartsToMs({ year: 2024, month: 7, day: 15, hour: 8 }, 'America/New_York')).toBe(
      Date.UTC(2024, 6, 15, 12),
    );
  });

  it('renders iso strings with the zone offset', () => {
    const date = new Date('2024-01-15T12:00:00Z');
    expect(isoInZone(date, 'UTC')).toBe('2024-01-15T12:00:00.000Z');
    expect(isoInZone(date, 'America/New_York')).toBe('2024-01-15T07:00:00.000-05:00');
    expect(isoInZone(date, 'Asia/Kolkata')).toBe('2024-01-15T17:30:00.000+05:30');
  });

  it('round trips an instant through a zone', () => {
    const ms = Date.UTC(2024, 6, 4, 9, 30, 15);
    const zone = 'Europe/Berlin';
    const offset = timeZoneOffset(new Date(ms), zone);
    const local = new Date(ms + offset * 60000);
    const back = zonedPartsToMs(
      {
        year: local.getUTCFullYear(),
        month: local.getUTCMonth() + 1,
        day: local.getUTCDate(),
        hour: local.getUTCHours(),
        minute: local.getUTCMinutes(),
        second: local.getUTCSeconds(),
      },
      zone,
    );
    expect(back).toBe(ms);
  });

  it('validates zone names and always offers a list', () => {
    expect(isValidTimeZone('Europe/Paris')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(timeZoneList().length).toBeGreaterThan(5);
    expect(timeZoneList()).toContain('UTC');
    expect(isValidTimeZone(localTimeZone())).toBe(true);
  });
});

describe('timestamp/humanise', () => {
  it('parses human readable dates in a zone', () => {
    expect(/** @type {any} */ (parseDateInput('2024-01-15 07:00', 'America/New_York')).value.ms).toBe(
      Date.UTC(2024, 0, 15, 12),
    );
    expect(/** @type {any} */ (parseDateInput('2024-01-15', 'UTC')).value.ms).toBe(Date.UTC(2024, 0, 15));
    expect(/** @type {any} */ (parseDateInput('2024-01-15T12:00:00Z', 'America/New_York')).value.ms).toBe(
      Date.UTC(2024, 0, 15, 12),
    );
  });

  it('rejects unparseable dates', () => {
    expect(parseDateInput('', 'UTC').ok).toBe(false);
    expect(/** @type {any} */ (parseDateInput('the third of never', 'UTC')).error).toMatch('Could not understand');
  });

  it('describes relative time', () => {
    const now = Date.UTC(2024, 0, 15, 12, 0, 0);
    expect(relativeTime(now + 5000, now)).toMatch('5 seconds');
    expect(relativeTime(now - 5000, now)).toMatch('5 seconds ago');
    expect(relativeTime(now + 3600000 * 3, now)).toMatch('3 hours');
    expect(relativeTime(now - 86400000 * 2, now)).toMatch('2 days ago');
  });

  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(3661)).toBe('1h 1m 1s');
    expect(formatDuration(90061)).toBe('1d 1h 1m');
    expect(formatDuration(-45)).toBe('45s');
  });
});
