import { describe, it, expect } from '../harness.js';
import {
  buildRequest,
  parseHeaderLines,
  redactHeaders,
  isSensitiveHeader,
  statusClass,
  bodyKind,
  toCurl,
  destinationWarning,
  METHODS,
} from '../../src/lib/http.js';

describe('http/build', () => {
  it('normalises the method and url', () => {
    const result = buildRequest({ method: 'get', url: 'example.com/api' });
    expect(result.ok).toBe(true);
    expect(/** @type {any} */ (result).value.method).toBe('GET');
    expect(/** @type {any} */ (result).value.url).toBe('https://example.com/api');
  });

  it('merges query parameters, skipping disabled ones', () => {
    const result = buildRequest({
      method: 'GET',
      url: 'https://example.com/search?existing=1',
      params: [
        { key: 'q', value: 'a b' },
        { key: 'off', value: 'x', enabled: false },
      ],
    });
    expect(/** @type {any} */ (result).value.url).toBe('https://example.com/search?existing=1&q=a+b');
  });

  it('requires a url and a sane scheme', () => {
    expect(/** @type {any} */ (buildRequest({ method: 'GET', url: '' })).error).toMatch('Enter a URL');
    expect(/** @type {any} */ (buildRequest({ method: 'GET', url: 'ftp://x.dev' })).error).toMatch('http://');
    expect(
      /** @type {any} */ (buildRequest({ method: 'GET', url: 'file:///etc/passwd' })).error,
    ).toMatch('Only http');
  });

  it('rejects invalid header names', () => {
    const result = buildRequest({
      method: 'GET',
      url: 'https://x.dev',
      headers: [{ key: 'bad header', value: '1' }],
    });
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error).toMatch('not a valid header name');
  });

  it('adds a content type for the chosen body preset', () => {
    const result = buildRequest({
      method: 'POST',
      url: 'https://x.dev',
      body: '{"a":1}',
      bodyType: 'json',
    });
    expect(/** @type {any} */ (result).value.headers).toContain(['Content-Type', 'application/json']);
    expect(/** @type {any} */ (result).value.body).toBe('{"a":1}');
  });

  it('does not override an explicit content type', () => {
    const result = buildRequest({
      method: 'POST',
      url: 'https://x.dev',
      body: 'a=1',
      bodyType: 'json',
      headers: [{ key: 'content-type', value: 'text/plain' }],
    });
    const types = /** @type {any} */ (result).value.headers.filter(([k]) => k.toLowerCase() === 'content-type');
    expect(types).toHaveLength(1);
  });

  it('drops the body on GET and HEAD and says so', () => {
    const result = buildRequest({ method: 'GET', url: 'https://x.dev', body: 'x', bodyType: 'text' });
    expect(/** @type {any} */ (result).value.body).toBeUndefined();
    expect(/** @type {any} */ (result).value.warnings.join(' ')).toMatch('cannot carry a body');
  });

  it('warns about plaintext http, local hosts and credentials', () => {
    const insecure = /** @type {any} */ (buildRequest({ method: 'GET', url: 'http://example.com' }));
    expect(insecure.value.warnings.join(' ')).toMatch('unencrypted');

    const local = /** @type {any} */ (buildRequest({ method: 'GET', url: 'http://127.0.0.1:8080/x' }));
    expect(local.value.warnings.join(' ')).toMatch('private or loopback');

    const auth = /** @type {any} */ (
      buildRequest({
        method: 'GET',
        url: 'https://x.dev',
        headers: [{ key: 'Authorization', value: 'Bearer secret' }],
      })
    );
    expect(auth.value.warnings.join(' ')).toMatch('credentials');
  });

  it('offers the usual methods', () => {
    expect(METHODS).toContain('GET');
    expect(METHODS).toContain('PATCH');
    expect(METHODS).toContain('OPTIONS');
  });
});

describe('http/headers', () => {
  it('parses pasted header blocks', () => {
    expect(parseHeaderLines('Accept: application/json\nX-Trace:  abc \n\nnot-a-header')).toEqual([
      { key: 'Accept', value: 'application/json', enabled: true },
      { key: 'X-Trace', value: 'abc', enabled: true },
      { key: 'not-a-header', value: '', enabled: true },
    ]);
  });

  it('knows which headers are secrets', () => {
    expect(isSensitiveHeader('Authorization')).toBe(true);
    expect(isSensitiveHeader('cookie')).toBe(true);
    expect(isSensitiveHeader('X-API-Key')).toBe(true);
    expect(isSensitiveHeader('Accept')).toBe(false);
  });

  it('redacts secrets before anything is persisted', () => {
    const redacted = redactHeaders([
      { key: 'Authorization', value: 'Bearer supersecret' },
      { key: 'Accept', value: 'application/json' },
    ]);
    expect(redacted[0].value).toBe('');
    expect(redacted[1].value).toBe('application/json');
  });
});

describe('http/response helpers', () => {
  it('classifies status codes', () => {
    expect(statusClass(200)).toBe('success');
    expect(statusClass(301)).toBe('redirect');
    expect(statusClass(404)).toBe('client');
    expect(statusClass(503)).toBe('server');
    expect(statusClass(100)).toBe('info');
  });

  it('guesses how to render a body', () => {
    expect(bodyKind('application/json; charset=utf-8')).toBe('json');
    expect(bodyKind('application/problem+json')).toBe('json');
    expect(bodyKind('text/html')).toBe('html');
    expect(bodyKind('application/xml')).toBe('xml');
    expect(bodyKind('text/plain')).toBe('text');
    expect(bodyKind('image/png')).toBe('binary');
    expect(bodyKind('')).toBe('text');
  });
});

describe('http/export', () => {
  it('builds a curl command with quoting that survives a shell', () => {
    const request = /** @type {any} */ (
      buildRequest({
        method: 'POST',
        url: 'https://x.dev/a b',
        headers: [{ key: 'X-Note', value: "it's here" }],
        body: '{"a":1}',
        bodyType: 'json',
      })
    ).value;
    const curl = toCurl(request);
    expect(curl).toMatch("curl -i -X POST 'https://x.dev/a%20b'");
    expect(curl).toMatch("-H 'X-Note: it'\\''s here'");
    expect(curl).toMatch(`--data-raw '{"a":1}'`);
  });

  it('names the destination in the warning', () => {
    expect(destinationWarning('https://api.github.com/users')).toMatch('https://api.github.com');
    expect(destinationWarning('http://localhost:3000')).toMatch('your own machine');
    expect(destinationWarning('nonsense')).toMatch('https://nonsense');
  });
});
