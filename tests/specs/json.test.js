import { describe, it, expect } from '../harness.js';
import {
  parseJson,
  formatJson,
  minifyJson,
  jsonStats,
  sortKeysDeep,
  pathToString,
  valueKind,
  locate,
} from '../../src/lib/json.js';

describe('json/parse', () => {
  it('parses the primitive types', () => {
    expect(parseJson('null').ok).toBe(true);
    expect(/** @type {any} */ (parseJson('null')).value).toBeNull();
    expect(/** @type {any} */ (parseJson('true')).value).toBe(true);
    expect(/** @type {any} */ (parseJson('-12.5e3')).value).toBe(-12500);
    expect(/** @type {any} */ (parseJson('"hi"')).value).toBe('hi');
  });

  it('parses nested structures preserving key order', () => {
    const result = parseJson('{"b":[1,{"c":null}],"a":"x"}');
    expect(result.ok).toBe(true);
    expect(Object.keys(/** @type {any} */ (result).value)).toEqual(['b', 'a']);
    expect(/** @type {any} */ (result).value.b[1].c).toBeNull();
  });

  it('decodes escape sequences', () => {
    const result = parseJson('"\\u0041\\n\\t\\\\\\"\\/"');
    expect(/** @type {any} */ (result).value).toBe('A\n\t\\"/');
  });

  it('rejects an empty document', () => {
    const result = parseJson('   ');
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error.message).toMatch('empty');
  });

  it('reports trailing commas with a precise position', () => {
    const result = parseJson('{"a": 1,}');
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error.message).toMatch('Trailing comma');
    expect(/** @type {any} */ (result).error.line).toBe(1);
    expect(/** @type {any} */ (result).error.column).toBe(9);
  });

  it('reports the line and column of an error on a later line', () => {
    const result = parseJson('{\n  "a": 1,\n  "b": ,\n  "c": 3\n}');
    expect(result.ok).toBe(false);
    const error = /** @type {any} */ (result).error;
    expect(error.line).toBe(3);
    expect(error.column).toBe(8);
    expect(error.snippet).toBe('  "b": ,');
  });

  it('explains single quotes, comments and unquoted keys', () => {
    expect(/** @type {any} */ (parseJson("{'a': 1}")).error.message).toMatch('double quotes');
    expect(/** @type {any} */ (parseJson('{"a": 1} // done')).error.message).toMatch('Comments');
    expect(/** @type {any} */ (parseJson('{"a": 1} {')).error.message).toMatch('Unexpected trailing');
    expect(/** @type {any} */ (parseJson('{a: 1}')).error.message).toMatch('double quotes');
    expect(/** @type {any} */ (parseJson('[1, /* c */ 2]')).error.message).toMatch('Comments');
  });

  it('rejects malformed numbers', () => {
    expect(/** @type {any} */ (parseJson('01')).error.message).toMatch('leading zeros');
    expect(/** @type {any} */ (parseJson('1.')).error.message).toMatch('decimal point');
    expect(/** @type {any} */ (parseJson('1e')).error.message).toMatch('exponent');
    expect(/** @type {any} */ (parseJson('-')).error.message).toMatch('digit after');
  });

  it('rejects broken strings', () => {
    expect(/** @type {any} */ (parseJson('"abc')).error.message).toMatch('never closed');
    expect(/** @type {any} */ (parseJson('"a\nb"')).error.message).toMatch('control character');
    expect(/** @type {any} */ (parseJson('"\\q"')).error.message).toMatch('Invalid escape');
    expect(/** @type {any} */ (parseJson('"\\u12"')).error.message).toMatch('4 hexadecimal');
  });

  it('reports unclosed containers at the opening bracket', () => {
    const result = parseJson('{"a": [1, 2');
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error.message).toMatch('never closed');
  });

  it('flags duplicate keys without failing', () => {
    const result = parseJson('{"a": 1, "b": {"c": 1, "c": 2}, "a": 3}');
    expect(result.ok).toBe(true);
    expect(/** @type {any} */ (result).duplicateKeys).toEqual(['$.b.c', '$.a']);
    expect(/** @type {any} */ (result).value.a).toBe(3);
  });

  it('refuses pathological nesting instead of blowing the stack', () => {
    const deep = '['.repeat(2000) + ']'.repeat(2000);
    const result = parseJson(deep);
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error.message).toMatch('nesting depth');
  });

  it('accepts a large document', () => {
    const big = JSON.stringify({ items: Array.from({ length: 2000 }, (_, i) => ({ i, name: `n${i}` })) });
    const result = parseJson(big);
    expect(result.ok).toBe(true);
    expect(/** @type {any} */ (result).value.items).toHaveLength(2000);
  });
});

describe('json/format', () => {
  it('pretty prints with the requested indent', () => {
    const result = formatJson('{"a":[1,2]}', { indent: 2 });
    expect(/** @type {any} */ (result).value).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
  });

  it('supports four spaces and tabs', () => {
    expect(/** @type {any} */ (formatJson('{"a":1}', { indent: 4 })).value).toBe('{\n    "a": 1\n}');
    expect(/** @type {any} */ (formatJson('{"a":1}', { indent: 'tab' })).value).toBe('{\n\t"a": 1\n}');
  });

  it('defaults to two spaces', () => {
    expect(/** @type {any} */ (formatJson('{"a":1}')).value).toBe('{\n  "a": 1\n}');
  });

  it('minifies', () => {
    const result = minifyJson('{\n  "a": [ 1, 2 ],\n  "b": "x y"\n}');
    expect(/** @type {any} */ (result).value).toBe('{"a":[1,2],"b":"x y"}');
  });

  it('is idempotent', () => {
    const once = /** @type {any} */ (formatJson('{"b":2,"a":1}')).value;
    const twice = /** @type {any} */ (formatJson(once)).value;
    expect(twice).toBe(once);
  });

  it('sorts keys deeply when asked', () => {
    const result = formatJson('{"b":{"d":1,"c":2},"a":[{"z":1,"y":2}]}', { indent: 0, sortKeys: true });
    expect(/** @type {any} */ (result).value.replace(/\s+/g, '')).toBe('{"a":[{"y":2,"z":1}],"b":{"c":2,"d":1}}');
  });

  it('passes the parse error through unchanged', () => {
    const result = formatJson('{');
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error.line).toBe(1);
  });

  it('round trips unicode and emoji', () => {
    const source = '{"emoji":"🎉","cyrillic":"Привет"}';
    const formatted = /** @type {any} */ (formatJson(source)).value;
    expect(/** @type {any} */ (parseJson(formatted)).value.emoji).toBe('🎉');
    expect(/** @type {any} */ (parseJson(formatted)).value.cyrillic).toBe('Привет');
  });
});

describe('json/inspect', () => {
  it('counts every node type', () => {
    const value = /** @type {any} */ (parseJson('{"a":[1,"x",true,null],"b":{"c":1.5}}')).value;
    const stats = jsonStats(value);
    expect(stats.objects).toBe(2);
    expect(stats.arrays).toBe(1);
    expect(stats.strings).toBe(1);
    expect(stats.numbers).toBe(2);
    expect(stats.booleans).toBe(1);
    expect(stats.nulls).toBe(1);
    expect(stats.keys).toBe(3);
    expect(stats.depth).toBe(3);
  });

  it('sorts keys without touching array order', () => {
    expect(sortKeysDeep({ b: 1, a: [3, 2, 1] })).toEqual({ a: [3, 2, 1], b: 1 });
    expect(Object.keys(sortKeysDeep({ b: 1, a: 2 }))).toEqual(['a', 'b']);
  });

  it('builds accessor paths', () => {
    expect(pathToString(['users', 0, 'name'])).toBe('$.users[0].name');
    expect(pathToString(['odd key'])).toBe('$["odd key"]');
  });

  it('labels values', () => {
    expect(valueKind(null)).toBe('null');
    expect(valueKind([])).toBe('array');
    expect(valueKind({})).toBe('object');
    expect(valueKind(1)).toBe('number');
  });

  it('locates offsets', () => {
    expect(locate('ab\ncd', 4)).toEqual({ line: 2, column: 2, snippet: 'cd' });
  });
});
