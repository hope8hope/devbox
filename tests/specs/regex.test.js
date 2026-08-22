import { describe, it, expect } from '../harness.js';
import {
  compileRegex,
  runRegex,
  buildSegments,
  replaceWith,
  countGroups,
  groupNames,
  groupNumberNames,
  escapeLiteral,
  looksCatastrophic,
} from '../../src/lib/regex.js';

describe('regex/compile', () => {
  it('compiles a valid pattern and normalises flags', () => {
    const result = compileRegex('\\d+', 'gg');
    expect(result.ok).toBe(true);
    expect(/** @type {any} */ (result).regex.source).toBe('\\d+');
  });

  it('requires a pattern', () => {
    expect(/** @type {any} */ (compileRegex('', 'g')).error).toMatch('Enter a pattern');
  });

  it('explains common syntax mistakes', () => {
    const unclosed = compileRegex('(abc', '');
    expect(unclosed.ok).toBe(false);
    expect(/** @type {any} */ (unclosed).hint).toMatch('never closed');

    const nothingToRepeat = compileRegex('*abc', '');
    expect(nothingToRepeat.ok).toBe(false);
    expect(/** @type {any} */ (nothingToRepeat).hint).toMatch('nothing before it');

    const badClass = compileRegex('[a-', '');
    expect(badClass.ok).toBe(false);
    expect(/** @type {any} */ (badClass).hint).toMatch('never closed');
  });

  it('flags patterns that look like they can backtrack forever', () => {
    expect(looksCatastrophic('(a+)+$')).toBe(true);
    expect(looksCatastrophic('(a|a)*$')).toBe(true);
    expect(looksCatastrophic('^\\d{3}-\\d{4}$')).toBe(false);
  });
});

describe('regex/run', () => {
  it('finds every match with the global flag', () => {
    const result = runRegex('\\d+', 'g', 'a1 b22 c333');
    expect(result.ok).toBe(true);
    const matches = /** @type {any} */ (result).matches;
    expect(matches).toHaveLength(3);
    expect(matches.map((m) => m.value)).toEqual(['1', '22', '333']);
    expect(matches[1].index).toBe(4);
    expect(matches[1].end).toBe(6);
  });

  it('returns only the first match without the global flag', () => {
    const result = runRegex('\\d+', '', 'a1 b22');
    expect(/** @type {any} */ (result).matches).toHaveLength(1);
    expect(/** @type {any} */ (result).global).toBe(false);
  });

  it('reports numbered capture groups with positions', () => {
    const result = runRegex('(\\w+)@(\\w+)\\.com', 'g', 'mail ada@example.com here');
    const match = /** @type {any} */ (result).matches[0];
    expect(match.groups).toHaveLength(2);
    expect(match.groups[0].value).toBe('ada');
    expect(match.groups[0].start).toBe(5);
    expect(match.groups[1].value).toBe('example');
  });

  it('reports named capture groups by name', () => {
    const result = runRegex('(?<year>\\d{4})-(?<month>\\d{2})', 'g', '2024-03 and 1999-12');
    const matches = /** @type {any} */ (result).matches;
    expect(matches).toHaveLength(2);
    expect(matches[0].named).toEqual({ year: '2024', month: '03' });
    expect(matches[0].groups[0].name).toBe('year');
    expect(matches[1].groups[1].value).toBe('12');
  });

  it('maps group numbers to names even when values repeat', () => {
    expect(groupNumberNames('(?<a>x)(x)(?<b>x)')).toEqual([null, 'a', null, 'b']);
    expect(groupNumberNames('(?:x)(y)')).toEqual([null, null]);
    expect(groupNumberNames('(?<=x)(y)')).toEqual([null, null]);
    expect(groupNumberNames('[(](y)')).toEqual([null, null]);
    expect(groupNumberNames('\\((y)')).toEqual([null, null]);
  });

  it('handles groups that did not participate', () => {
    const result = runRegex('(a)|(b)', 'g', 'b');
    const match = /** @type {any} */ (result).matches[0];
    expect(match.groups[0].value).toBeUndefined();
    expect(match.groups[1].value).toBe('b');
  });

  it('does not loop forever on zero-length matches', () => {
    const result = runRegex('a*', 'g', 'bbb');
    expect(result.ok).toBe(true);
    expect(/** @type {any} */ (result).matches.length).toBeLessThan(10);
  });

  it('respects the ignore-case and multiline flags', () => {
    expect(/** @type {any} */ (runRegex('abc', 'gi', 'ABC abc')).matches).toHaveLength(2);
    expect(/** @type {any} */ (runRegex('^b', 'gm', 'a\nb\nb')).matches).toHaveLength(2);
    expect(/** @type {any} */ (runRegex('^b', 'g', 'a\nb\nb')).matches).toHaveLength(0);
  });

  it('stops at the match limit instead of hanging', () => {
    const result = runRegex('.', 'g', 'x'.repeat(500), { limit: 100 });
    expect(/** @type {any} */ (result).truncated).toBe(true);
    expect(/** @type {any} */ (result).matches).toHaveLength(100);
  });

  it('passes compile errors through', () => {
    expect(runRegex('(', 'g', 'x').ok).toBe(false);
  });
});

describe('regex/segments', () => {
  it('splits the subject into matched and unmatched runs', () => {
    const result = runRegex('\\d+', 'g', 'a1b22c');
    const segments = buildSegments('a1b22c', /** @type {any} */ (result).matches);
    expect(segments).toEqual([
      { text: 'a', matchIndex: -1 },
      { text: '1', matchIndex: 0 },
      { text: 'b', matchIndex: -1 },
      { text: '22', matchIndex: 1 },
      { text: 'c', matchIndex: -1 },
    ]);
  });

  it('reassembles into the original string', () => {
    const input = 'the year 2024 and 1999 too';
    const result = runRegex('\\d{4}', 'g', input);
    const segments = buildSegments(input, /** @type {any} */ (result).matches);
    expect(segments.map((s) => s.text).join('')).toBe(input);
  });

  it('skips zero-width matches', () => {
    const result = runRegex('(?=b)', 'g', 'abc');
    const segments = buildSegments('abc', /** @type {any} */ (result).matches);
    expect(segments.map((s) => s.text).join('')).toBe('abc');
  });
});

describe('regex/replace and helpers', () => {
  it('replaces with numbered and named references', () => {
    expect(/** @type {any} */ (replaceWith('(\\w+) (\\w+)', 'g', 'john doe', '$2, $1')).value).toBe('doe, john');
    expect(
      /** @type {any} */ (replaceWith('(?<a>\\d+)', 'g', 'n=42', '[$<a>]')).value,
    ).toBe('n=[42]');
  });

  it('counts capture groups correctly', () => {
    expect(countGroups('(a)(b)')).toBe(2);
    expect(countGroups('(?:a)(b)')).toBe(1);
    expect(countGroups('\\(a\\)')).toBe(0);
    expect(countGroups('[(]')).toBe(0);
    expect(groupNames('(?<x>a)(b)(?<y>c)')).toEqual(['x', 'y']);
  });

  it('escapes literals for safe embedding', () => {
    const escaped = escapeLiteral('a.b*c?');
    expect(escaped).toBe('a\\.b\\*c\\?');
    expect(/** @type {any} */ (runRegex(escaped, 'g', 'xa.b*c?y')).matches).toHaveLength(1);
  });
});
