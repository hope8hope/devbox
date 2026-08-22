/**
 * URL encoding, decoding and structural parsing.
 *
 * @module lib/url
 */

/**
 * Percent-encode a value for use inside a single URL component.
 * @param {string} text
 * @returns {string}
 */
export function encodeComponent(text) {
  return encodeURIComponent(text);
}

/**
 * Percent-encode following RFC 3986 exactly: `!`, `'`, `(`, `)` and `*` are
 * reserved sub-delimiters that `encodeURIComponent` leaves alone.
 * @param {string} text
 * @returns {string}
 */
export function encodeComponentStrict(text) {
  return encodeURIComponent(text).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Encode a whole URL, leaving reserved characters such as `:/?#` intact.
 * @param {string} text
 * @returns {string}
 */
export function encodeFull(text) {
  return encodeURI(text);
}

/**
 * `application/x-www-form-urlencoded` encoding (spaces become `+`).
 * @param {string} text
 * @returns {string}
 */
export function encodeForm(text) {
  return encodeComponentStrict(text).replace(/%20/g, '+');
}

/**
 * @typedef {{ ok: true, value: string }} UrlOk
 * @typedef {{ ok: false, error: string, position?: number }} UrlFail
 */

/**
 * Decode percent-encoded text with a precise error when a sequence is broken.
 * @param {string} text
 * @param {{ plusAsSpace?: boolean, full?: boolean }} [options]
 * @returns {UrlOk | UrlFail}
 */
export function decodeComponent(text, options = {}) {
  const prepared = options.plusAsSpace ? text.replace(/\+/g, ' ') : text;
  try {
    return { ok: true, value: options.full ? decodeURI(prepared) : decodeURIComponent(prepared) };
  } catch {
    const bad = /%(?![0-9a-fA-F]{2})/.exec(prepared);
    if (bad) {
      return {
        ok: false,
        error: `Malformed escape at index ${bad.index}: "%" must be followed by two hex digits`,
        position: bad.index,
      };
    }
    return {
      ok: false,
      error: 'Malformed percent-encoding: the bytes do not form valid UTF-8',
    };
  }
}

/**
 * @typedef {object} UrlParts
 * @property {string} href
 * @property {string} protocol
 * @property {string} username
 * @property {string} password
 * @property {string} hostname
 * @property {string} port
 * @property {string} origin
 * @property {string} pathname
 * @property {string} search
 * @property {string} hash
 * @property {string[]} segments
 * @property {{ key: string, value: string }[]} params
 * @property {boolean} isIp
 * @property {boolean} isLocal      Loopback / private / .local host.
 * @property {boolean} isPunycode
 * @property {string} unicodeHost
 */

/**
 * @typedef {{ ok: true, value: UrlParts }} UrlParseOk
 * @typedef {{ ok: false, error: string }} UrlParseFail
 */

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/**
 * Is this hostname an IP literal?
 * @param {string} hostname
 * @returns {boolean}
 */
export function isIpLiteral(hostname) {
  if (hostname.startsWith('[') && hostname.endsWith(']')) return true;
  return IPV4.test(hostname);
}

/**
 * Loopback, private range, link-local, or a `.local`/`.internal` name.
 * Used to warn (never to silently block) in the HTTP tool.
 * @param {string} hostname
 * @returns {boolean}
 */
export function isLocalHostname(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) return true;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1' || host === '::') return true;
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return true;
  const m = IPV4.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Split a URL into every component a developer might want to inspect.
 * @param {string} input
 * @param {string} [base] Optional base for relative URLs.
 * @returns {UrlParseOk | UrlParseFail}
 */
export function parseUrl(input, base) {
  const text = String(input || '').trim();
  if (!text) return { ok: false, error: 'Enter a URL to parse' };
  let url;
  try {
    url = base ? new URL(text, base) : new URL(text);
  } catch {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
      try {
        url = new URL(`https://${text}`);
      } catch {
        return { ok: false, error: 'Not a valid URL, and it could not be repaired by adding "https://"' };
      }
    } else {
      return { ok: false, error: 'Not a valid URL' };
    }
  }
  /** @type {{ key: string, value: string }[]} */
  const params = [];
  url.searchParams.forEach((value, key) => params.push({ key, value }));
  const hostname = url.hostname;
  let unicodeHost = hostname;
  if (hostname.includes('xn--')) {
    try {
      unicodeHost = new URL(url.href).hostname;
    } catch {
      /* keep punycode */
    }
  }
  return {
    ok: true,
    value: {
      href: url.href,
      protocol: url.protocol.replace(/:$/, ''),
      username: url.username,
      password: url.password,
      hostname,
      port: url.port,
      origin: url.origin,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      segments: url.pathname.split('/').filter(Boolean),
      params,
      isIp: isIpLiteral(hostname),
      isLocal: isLocalHostname(hostname),
      isPunycode: hostname.includes('xn--'),
      unicodeHost,
    },
  };
}

/**
 * Parse a bare query string (with or without the leading `?`).
 * @param {string} query
 * @returns {{ key: string, value: string }[]}
 */
export function parseQuery(query) {
  const text = String(query || '').replace(/^[?#]/, '');
  if (!text) return [];
  /** @type {{ key: string, value: string }[]} */
  const out = [];
  new URLSearchParams(text).forEach((value, key) => out.push({ key, value }));
  return out;
}

/**
 * Serialise key/value pairs into a query string.
 * @param {{ key: string, value: string, enabled?: boolean }[]} pairs
 * @returns {string}
 */
export function stringifyQuery(pairs) {
  const params = new URLSearchParams();
  for (const pair of pairs) {
    if (pair.enabled === false) continue;
    if (!pair.key) continue;
    params.append(pair.key, pair.value ?? '');
  }
  return params.toString();
}

/**
 * Merge extra query parameters into a URL string.
 * @param {string} url
 * @param {{ key: string, value: string, enabled?: boolean }[]} pairs
 * @returns {string}
 */
export function withQuery(url, pairs) {
  const query = stringifyQuery(pairs);
  if (!query) return url;
  const [head, hash = ''] = url.split('#');
  const joiner = head.includes('?') ? (head.endsWith('?') || head.endsWith('&') ? '' : '&') : '?';
  return `${head}${joiner}${query}${hash ? `#${hash}` : ''}`;
}
