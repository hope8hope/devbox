import { describe, it, expect } from '../harness.js';
import {
  uuidV4,
  uuidV7,
  generateUuids,
  parseUuid,
  formatUuid,
  UUID_PATTERN,
  NIL_UUID,
  MAX_UUID,
  randomBytes,
} from '../../src/lib/uuid.js';

describe('uuid/v4', () => {
  it('has the canonical shape', () => {
    const value = uuidV4();
    expect(UUID_PATTERN.test(value)).toBe(true);
    expect(value).toHaveLength(36);
  });

  it('sets the version and variant bits', () => {
    for (let i = 0; i < 50; i += 1) {
      const value = uuidV4();
      expect(value[14]).toBe('4');
      expect('89ab').toContain(value[19]);
    }
  });

  it('does not repeat', () => {
    const values = new Set(generateUuids(500));
    expect(values.size).toBe(500);
  });

  it('uses a real random source', () => {
    const a = randomBytes(32);
    const b = randomBytes(32);
    expect(a).toHaveLength(32);
    expect(Array.from(a).join()).not.toBe(Array.from(b).join());
  });
});

describe('uuid/v7', () => {
  it('encodes the timestamp in the leading bits', () => {
    const when = Date.UTC(2024, 5, 1, 12, 0, 0);
    const value = uuidV7(when);
    expect(value[14]).toBe('7');
    const parsed = /** @type {any} */ (parseUuid(value)).value;
    expect(parsed.version).toBe(7);
    expect(parsed.timestamp).toBe(when);
  });

  it('sorts lexicographically in time order', () => {
    const early = uuidV7(1700000000000);
    const later = uuidV7(1700000001000);
    expect(early < later).toBe(true);
  });
});

describe('uuid/parse', () => {
  it('accepts canonical, braced, urn and compact forms', () => {
    const value = uuidV4();
    expect(/** @type {any} */ (parseUuid(value)).value.normalized).toBe(value);
    expect(/** @type {any} */ (parseUuid(`{${value}}`)).value.normalized).toBe(value);
    expect(/** @type {any} */ (parseUuid(`urn:uuid:${value}`)).value.normalized).toBe(value);
    expect(/** @type {any} */ (parseUuid(value.replace(/-/g, ''))).value.normalized).toBe(value);
    expect(/** @type {any} */ (parseUuid(value.toUpperCase())).value.normalized).toBe(value);
  });

  it('describes version and variant', () => {
    const info = /** @type {any} */ (parseUuid('f81d4fae-7dec-11d0-a765-00a0c91e6bf6')).value;
    expect(info.version).toBe(1);
    expect(info.variant).toBe('RFC 4122 / RFC 9562');
    expect(info.timestamp).toBeGreaterThan(Date.UTC(1997, 0, 1));
    expect(info.timestamp).toBeLessThan(Date.UTC(1999, 0, 1));
  });

  it('recognises the nil and max uuids', () => {
    expect(/** @type {any} */ (parseUuid(NIL_UUID)).value.isNil).toBe(true);
    expect(/** @type {any} */ (parseUuid(MAX_UUID)).value.isMax).toBe(true);
  });

  it('rejects bad input with a useful message', () => {
    expect(/** @type {any} */ (parseUuid('nope')).error).toMatch('32 hex digits');
    expect(/** @type {any} */ (parseUuid('zzzzzzzz-7dec-11d0-a765-00a0c91e6bf6')).error).toMatch('hexadecimal');
    expect(parseUuid('').ok).toBe(false);
  });
});

describe('uuid/format', () => {
  it('applies display options', () => {
    const value = '0f1e2d3c-4b5a-4988-8776-a5b4c3d2e1f0';
    expect(formatUuid(value, { uppercase: true })).toBe(value.toUpperCase());
    expect(formatUuid(value, { hyphens: false })).toBe('0f1e2d3c4b5a49888776a5b4c3d2e1f0');
    expect(formatUuid(value, { braces: true })).toBe(`{${value}}`);
    expect(formatUuid(value, { urn: true })).toBe(`urn:uuid:${value}`);
  });

  it('generates batches of the requested version and format', () => {
    const batch = generateUuids(5, { version: 7, format: { uppercase: true } });
    expect(batch).toHaveLength(5);
    for (const value of batch) {
      expect(value).toBe(value.toUpperCase());
      expect(/** @type {any} */ (parseUuid(value)).value.version).toBe(7);
    }
  });

  it('clamps the batch size to something sane', () => {
    expect(generateUuids(0)).toHaveLength(1);
    expect(generateUuids(-5)).toHaveLength(1);
    expect(generateUuids(20000)).toHaveLength(10000);
  });
});
