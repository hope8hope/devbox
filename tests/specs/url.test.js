import { describe, it, expect } from '../harness.js';
import {
  encodeComponent,
  encodeComponentStrict,
  encodeFull,
  encodeForm,
  decodeComponent,
  parseUrl,
  parseQuery,
  stringifyQuery,
  withQuery,
  isIpLiteral,
  isLocalHostname,
} from '../../src/lib/url.js';

describe('url/encode', () => {
  it('percent-encodes a component', () => {
    expect(encodeComponent('a b&c=d')).toBe('a%20b%26c%3Dd');
    expect(encodeComponent('/path?x')).toBe('%2Fpath%3Fx');
    expect(encodeComponent('héllo')).toBe('h%C3%A9llo');
    expect(encodeComponent('🎉')).toBe('%F0%9F%8E%89');
  });

  it('escapes the RFC 3986 sub-delimiters in strict mode', () => {
    expect(encodeComponent("!'()*")).toBe("!'()*");
    expect(encodeComponentStrict("!'()*")).toBe('%21%27%28%29%2A');
  });

  it('leaves reserved characters alone when encoding a whole url', () => {
    expect(encodeFull('https://example.com/a b?x=1&y=2')).toBe('https://example.com/a%20b?x=1&y=2');
  });

  it('uses + for spaces in form encoding', () => {
    expect(encodeForm('a b c')).toBe('a+b+c');
    expect(encodeForm('a+b')).toBe('a%2Bb');
  });
});

describe('url/decode', () => {
  it('decodes percent escapes', () => {
    expect(/** @type {any} */ (decodeComponent('a%20b%26c')).value).toBe('a b&c');
    expect(/** @type {any} */ (decodeComponent('%F0%9F%8E%89')).value).toBe('🎉');
  });

  it('optionally treats + as a space', () => {
    expect(/** @type {any} */ (decodeComponent('a+b')).value).toBe('a+b');
    expect(/** @type {any} */ (decodeComponent('a+b', { plusAsSpace: true })).value).toBe('a b');
  });

  it('reports where a malformed escape is', () => {
    const result = decodeComponent('abc%zz');
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).position).toBe(3);
    expect(/** @type {any} */ (result).error).toMatch('two hex digits');
  });

  it('reports invalid utf-8 sequences', () => {
    const result = decodeComponent('%C3%28');
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error).toMatch('valid UTF-8');
  });

  it('round trips', () => {
    const original = 'ключ=значение & 🎉/?#';
    expect(/** @type {any} */ (decodeComponent(encodeComponent(original))).value).toBe(original);
  });
});

describe('url/parse', () => {
  it('splits a url into components', () => {
    const result = parseUrl('https://user:pw@api.example.com:8443/v1/items/42?q=hello%20world&tag=a&tag=b#frag');
    expect(result.ok).toBe(true);
    const value = /** @type {any} */ (result).value;
    expect(value.protocol).toBe('https');
    expect(value.username).toBe('user');
    expect(value.password).toBe('pw');
    expect(value.hostname).toBe('api.example.com');
    expect(value.port).toBe('8443');
    expect(value.origin).toBe('https://api.example.com:8443');
    expect(value.pathname).toBe('/v1/items/42');
    expect(value.segments).toEqual(['v1', 'items', '42']);
    expect(value.hash).toBe('#frag');
    expect(value.params).toEqual([
      { key: 'q', value: 'hello world' },
      { key: 'tag', value: 'a' },
      { key: 'tag', value: 'b' },
    ]);
  });

  it('repairs a scheme-less url', () => {
    const value = /** @type {any} */ (parseUrl('example.com/path')).value;
    expect(value.protocol).toBe('https');
    expect(value.hostname).toBe('example.com');
  });

  it('fails on nonsense', () => {
    expect(parseUrl('').ok).toBe(false);
    expect(parseUrl('http://').ok).toBe(false);
  });

  it('recognises ip literals and local hosts', () => {
    expect(isIpLiteral('127.0.0.1')).toBe(true);
    expect(isIpLiteral('[::1]')).toBe(true);
    expect(isIpLiteral('example.com')).toBe(false);
    expect(isLocalHostname('localhost')).toBe(true);
    expect(isLocalHostname('10.1.2.3')).toBe(true);
    expect(isLocalHostname('172.16.0.1')).toBe(true);
    expect(isLocalHostname('172.32.0.1')).toBe(false);
    expect(isLocalHostname('192.168.1.1')).toBe(true);
    expect(isLocalHostname('169.254.169.254')).toBe(true);
    expect(isLocalHostname('printer.local')).toBe(true);
    expect(isLocalHostname('example.com')).toBe(false);
    expect(isLocalHostname('8.8.8.8')).toBe(false);
  });

  it('flags punycode hosts', () => {
    const value = /** @type {any} */ (parseUrl('https://xn--bcher-kva.example')).value;
    expect(value.isPunycode).toBe(true);
  });
});

describe('url/query', () => {
  it('parses a query string with or without the leading ?', () => {
    expect(parseQuery('?a=1&b=two')).toEqual([
      { key: 'a', value: '1' },
      { key: 'b', value: 'two' },
    ]);
    expect(parseQuery('a=1')).toEqual([{ key: 'a', value: '1' }]);
    expect(parseQuery('')).toEqual([]);
  });

  it('serialises pairs, skipping disabled and empty keys', () => {
    expect(
      stringifyQuery([
        { key: 'a', value: '1' },
        { key: 'skip', value: 'x', enabled: false },
        { key: '', value: 'y' },
        { key: 'q', value: 'a b' },
      ]),
    ).toBe('a=1&q=a+b');
  });

  it('appends parameters to a url that may already have some', () => {
    expect(withQuery('https://x.dev/p', [{ key: 'a', value: '1' }])).toBe('https://x.dev/p?a=1');
    expect(withQuery('https://x.dev/p?z=0', [{ key: 'a', value: '1' }])).toBe('https://x.dev/p?z=0&a=1');
    expect(withQuery('https://x.dev/p#h', [{ key: 'a', value: '1' }])).toBe('https://x.dev/p?a=1#h');
    expect(withQuery('https://x.dev/p', [])).toBe('https://x.dev/p');
  });
});
