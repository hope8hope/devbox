/**
 * A minimal HTTP request builder.
 *
 * Requests are made straight from the page with `fetch`, which means:
 *   - the request really is sent to the host you typed, and nowhere else;
 *   - the browser's CORS rules apply, exactly as they would to your own app;
 *   - DevBox never sees your traffic, because there is no DevBox server.
 *
 * An optional local proxy (`server/proxy.mjs`) exists for the CORS case. It is
 * opt-in, off by default, and refuses to talk to private networks.
 *
 * @module lib/http
 */

import { isLocalHostname, parseUrl, withQuery } from './url.js';

/** Methods offered in the UI. */
export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

/** Methods that must not carry a body. */
export const BODYLESS_METHODS = new Set(['GET', 'HEAD']);

/** Header names whose values are secrets and must never be persisted. */
const SENSITIVE_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-amz-security-token',
  'api-key',
]);

/** Frequently used headers, offered as autocomplete suggestions. */
export const COMMON_HEADERS = [
  'Accept',
  'Accept-Language',
  'Authorization',
  'Cache-Control',
  'Content-Type',
  'If-None-Match',
  'Origin',
  'Referer',
  'User-Agent',
  'X-Api-Key',
  'X-Request-Id',
];

/** Body presets and the Content-Type they imply. */
export const BODY_TYPES = [
  { id: 'none', label: 'None', contentType: '' },
  { id: 'json', label: 'JSON', contentType: 'application/json' },
  { id: 'text', label: 'Text', contentType: 'text/plain;charset=UTF-8' },
  { id: 'form', label: 'Form', contentType: 'application/x-www-form-urlencoded;charset=UTF-8' },
  { id: 'xml', label: 'XML', contentType: 'application/xml' },
];

/**
 * @param {string} name
 * @returns {boolean}
 */
export function isSensitiveHeader(name) {
  return SENSITIVE_HEADERS.has(String(name || '').trim().toLowerCase());
}

/**
 * Redact secret header values so a request can be saved to history safely.
 * @param {{ key: string, value: string, enabled?: boolean }[]} headers
 * @returns {{ key: string, value: string, enabled?: boolean }[]}
 */
export function redactHeaders(headers) {
  return headers.map((header) =>
    isSensitiveHeader(header.key) && header.value ? { ...header, value: '' } : { ...header },
  );
}

/**
 * Parse pasted raw headers (`Name: value` per line).
 * @param {string} text
 * @returns {{ key: string, value: string, enabled: boolean }[]}
 */
export function parseHeaderLines(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const index = line.indexOf(':');
      if (index === -1) return { key: line, value: '', enabled: true };
      return { key: line.slice(0, index).trim(), value: line.slice(index + 1).trim(), enabled: true };
    });
}

/**
 * @typedef {object} RequestSpec
 * @property {string} method
 * @property {string} url
 * @property {{ key: string, value: string, enabled?: boolean }[]} [params]
 * @property {{ key: string, value: string, enabled?: boolean }[]} [headers]
 * @property {string} [body]
 * @property {string} [bodyType]
 */

/**
 * @typedef {object} PreparedRequest
 * @property {string} method
 * @property {string} url
 * @property {[string, string][]} headers
 * @property {string|undefined} body
 * @property {string[]} warnings
 */

/**
 * Validate and normalise a request before sending it.
 * @param {RequestSpec} spec
 * @returns {{ ok: true, value: PreparedRequest } | { ok: false, error: string }}
 */
export function buildRequest(spec) {
  const method = String(spec.method || 'GET').toUpperCase();
  if (!/^[A-Z]+$/.test(method)) return { ok: false, error: 'Method must be a word like GET or POST' };
  const rawUrl = String(spec.url || '').trim();
  if (!rawUrl) return { ok: false, error: 'Enter a URL' };

  const withParams = withQuery(rawUrl, spec.params || []);
  const parsed = parseUrl(withParams);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (parsed.value.protocol !== 'http' && parsed.value.protocol !== 'https') {
    return { ok: false, error: `Only http:// and https:// can be requested, not "${parsed.value.protocol}:"` };
  }

  /** @type {[string, string][]} */
  const headers = [];
  for (const header of spec.headers || []) {
    if (header.enabled === false) continue;
    const key = String(header.key || '').trim();
    if (!key) continue;
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(key)) {
      return { ok: false, error: `"${key}" is not a valid header name` };
    }
    headers.push([key, String(header.value ?? '').trim()]);
  }

  let body;
  const bodyType = spec.bodyType || 'none';
  if (!BODYLESS_METHODS.has(method) && bodyType !== 'none' && spec.body) {
    body = spec.body;
    const preset = BODY_TYPES.find((entry) => entry.id === bodyType);
    const hasContentType = headers.some(([key]) => key.toLowerCase() === 'content-type');
    if (preset && preset.contentType && !hasContentType) headers.push(['Content-Type', preset.contentType]);
  }

  /** @type {string[]} */
  const warnings = [];
  if (parsed.value.protocol === 'http') {
    warnings.push('This request is unencrypted (http://). Anything you send can be read in transit.');
  }
  if (parsed.value.isLocal) {
    warnings.push(`"${parsed.value.hostname}" is a private or loopback address on your own network.`);
  }
  if (BODYLESS_METHODS.has(method) && spec.body && bodyType !== 'none') {
    warnings.push(`${method} requests cannot carry a body, so it was not sent.`);
  }
  if (headers.some(([key]) => isSensitiveHeader(key))) {
    warnings.push('This request includes credentials. They are sent only to the host above.');
  }

  return { ok: true, value: { method, url: parsed.value.href, headers, body, warnings } };
}

/**
 * @typedef {object} HttpResponse
 * @property {number} status
 * @property {string} statusText
 * @property {string} url
 * @property {boolean} redirected
 * @property {[string, string][]} headers
 * @property {string} body
 * @property {number} durationMs
 * @property {number} size
 * @property {string} contentType
 * @property {boolean} truncated
 * @property {'direct'|'proxy'} via
 */

/** Response bodies larger than this are truncated for display. */
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * Send a prepared request.
 *
 * @param {PreparedRequest} request
 * @param {{ timeoutMs?: number, proxyUrl?: string, signal?: AbortSignal }} [options]
 * @returns {Promise<{ ok: true, value: HttpResponse } | { ok: false, error: string, hint?: string, durationMs: number }>}
 */
export async function sendRequest(request, options = {}) {
  const timeoutMs = options.timeoutMs || 30000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('Timeout', 'TimeoutError')), timeoutMs);
  if (options.signal) {
    options.signal.addEventListener('abort', () => controller.abort(options.signal?.reason), { once: true });
  }
  const started = performance.now();
  const via = options.proxyUrl ? 'proxy' : 'direct';

  try {
    let response;
    if (options.proxyUrl) {
      response = await fetch(options.proxyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: request.method,
          url: request.url,
          headers: Object.fromEntries(request.headers),
          body: request.body,
        }),
        signal: controller.signal,
      });
    } else {
      response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        redirect: 'follow',
        signal: controller.signal,
      });
    }

    const buffer = await response.arrayBuffer();
    const durationMs = performance.now() - started;
    const truncated = buffer.byteLength > MAX_BODY_BYTES;
    const bytes = new Uint8Array(truncated ? buffer.slice(0, MAX_BODY_BYTES) : buffer);
    /** @type {[string, string][]} */
    const headers = [];
    response.headers.forEach((value, key) => headers.push([key, value]));

    return {
      ok: true,
      value: {
        status: response.status,
        statusText: response.statusText,
        url: response.url || request.url,
        redirected: response.redirected,
        headers,
        body: new TextDecoder('utf-8').decode(bytes),
        durationMs,
        size: buffer.byteLength,
        contentType: response.headers.get('content-type') || '',
        truncated,
        via,
      },
    };
  } catch (error) {
    const durationMs = performance.now() - started;
    const name = error instanceof Error ? error.name : '';
    if (name === 'TimeoutError') {
      return { ok: false, error: `No response within ${Math.round(timeoutMs / 1000)}s`, durationMs };
    }
    if (name === 'AbortError') {
      return { ok: false, error: 'Request cancelled', durationMs };
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      hint:
        via === 'direct'
          ? 'The browser blocks cross-origin responses unless the server sends CORS headers. ' +
            'Check the Network tab, or start the optional local proxy (see Settings).'
          : 'The proxy refused or could not reach that host. Check the proxy console output.',
      durationMs,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Classify a status code for display.
 * @param {number} status
 * @returns {'success'|'redirect'|'client'|'server'|'info'}
 */
export function statusClass(status) {
  if (status >= 500) return 'server';
  if (status >= 400) return 'client';
  if (status >= 300) return 'redirect';
  if (status >= 200) return 'success';
  return 'info';
}

/** Short descriptions for the status codes developers actually hit. */
export const STATUS_TEXT = {
  200: 'OK', 201: 'Created', 202: 'Accepted', 204: 'No Content', 206: 'Partial Content',
  301: 'Moved Permanently', 302: 'Found', 303: 'See Other', 304: 'Not Modified', 307: 'Temporary Redirect', 308: 'Permanent Redirect',
  400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 405: 'Method Not Allowed',
  409: 'Conflict', 410: 'Gone', 415: 'Unsupported Media Type', 418: "I'm a teapot", 422: 'Unprocessable Entity', 429: 'Too Many Requests',
  500: 'Internal Server Error', 501: 'Not Implemented', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout',
};

/**
 * Guess how a response body should be displayed.
 * @param {string} contentType
 * @returns {'json'|'html'|'xml'|'text'|'binary'}
 */
export function bodyKind(contentType) {
  const type = String(contentType || '').toLowerCase();
  if (type.includes('json') || type.includes('+json')) return 'json';
  if (type.includes('html')) return 'html';
  if (type.includes('xml')) return 'xml';
  if (!type || type.startsWith('text/')) return 'text';
  if (type.startsWith('image/') || type.startsWith('audio/') || type.startsWith('video/')) return 'binary';
  if (type.includes('octet-stream')) return 'binary';
  return 'text';
}

/**
 * Render a request as a copy-pasteable curl command.
 * @param {PreparedRequest} request
 * @returns {string}
 */
export function toCurl(request) {
  const quote = (value) => `'${String(value).replace(/'/g, `'\\''`)}'`;
  const parts = [`curl -i -X ${request.method} ${quote(request.url)}`];
  for (const [key, value] of request.headers) parts.push(`  -H ${quote(`${key}: ${value}`)}`);
  if (request.body) parts.push(`  --data-raw ${quote(request.body)}`);
  return parts.join(' \\\n');
}

/**
 * Warn about a destination before the request leaves the machine.
 * @param {string} url
 * @returns {string|null}
 */
export function destinationWarning(url) {
  const parsed = parseUrl(url);
  if (!parsed.ok) return null;
  if (isLocalHostname(parsed.value.hostname)) {
    return `Requests go to ${parsed.value.origin}, a host on your own machine or local network.`;
  }
  return `Requests go to ${parsed.value.origin} — a third party that will see your headers and body.`;
}
