/**
 * SSRF guards for the optional DevBox proxy.
 *
 * The proxy exists so the HTTP tool can reach APIs that do not send CORS
 * headers. That makes it, by definition, a server that fetches URLs on behalf
 * of whoever can reach it — the classic SSRF shape. These checks keep it from
 * becoming a way into the machine's own network:
 *
 *   1. only http/https,
 *   2. the hostname is resolved first, and *every* returned address is checked
 *      against the private/loopback/link-local/reserved ranges,
 *   3. redirects are followed manually and re-checked at every hop,
 *   4. optional host and port allowlists narrow it further.
 *
 * This module has no Node dependencies (the DNS resolver is injected) so it can
 * be unit tested in any runtime.
 *
 * @module server/ssrf
 */

/**
 * @typedef {object} BlockedRange
 * @property {string} cidr
 * @property {string} reason
 */

/** IPv4 ranges the proxy refuses, as [network, prefix length, reason]. */
const BLOCKED_V4 = [
  ['0.0.0.0', 8, 'this host ("this network")'],
  ['10.0.0.0', 8, 'private network (RFC 1918)'],
  ['100.64.0.0', 10, 'carrier-grade NAT (RFC 6598)'],
  ['127.0.0.0', 8, 'loopback'],
  ['169.254.0.0', 16, 'link-local, including cloud metadata endpoints'],
  ['172.16.0.0', 12, 'private network (RFC 1918)'],
  ['192.0.0.0', 24, 'IETF protocol assignments'],
  ['192.0.2.0', 24, 'documentation range'],
  ['192.88.99.0', 24, 'deprecated 6to4 relay anycast'],
  ['192.168.0.0', 16, 'private network (RFC 1918)'],
  ['198.18.0.0', 15, 'benchmarking range'],
  ['198.51.100.0', 24, 'documentation range'],
  ['203.0.113.0', 24, 'documentation range'],
  ['224.0.0.0', 4, 'multicast'],
  ['240.0.0.0', 4, 'reserved'],
];

/**
 * Parse a dotted-quad IPv4 address into 4 bytes.
 * @param {string} value
 * @returns {number[]|null}
 */
export function parseIpv4(value) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
  if (!match) return null;
  const bytes = match.slice(1).map(Number);
  return bytes.every((byte) => byte >= 0 && byte <= 255) ? bytes : null;
}

/**
 * Parse an IPv6 address (with `::` compression and optional IPv4 tail) into
 * 16 bytes.
 * @param {string} value
 * @returns {number[]|null}
 */
export function parseIpv6(value) {
  let text = value.trim().replace(/^\[|\]$/g, '');
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);
  if (!text.includes(':')) return null;

  // Rewrite a trailing dotted-quad (::ffff:127.0.0.1) into two hex groups.
  const lastColon = text.lastIndexOf(':');
  const maybeV4 = text.slice(lastColon + 1);
  if (maybeV4.includes('.')) {
    const v4 = parseIpv4(maybeV4);
    if (!v4) return null;
    const high = ((v4[0] << 8) | v4[1]).toString(16);
    const low = ((v4[2] << 8) | v4[3]).toString(16);
    text = `${text.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part) =>
    part === '' ? [] : part.split(':').map((group) => {
      if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return NaN;
      return parseInt(group, 16);
    });
  const head = toGroups(halves[0]);
  const rest = halves.length === 2 ? toGroups(halves[1]) : [];
  if ([...head, ...rest].some(Number.isNaN)) return null;

  let groups;
  if (halves.length === 2) {
    const fill = 8 - head.length - rest.length;
    if (fill < 0) return null;
    groups = [...head, ...new Array(fill).fill(0), ...rest];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;

  /** @type {number[]} */
  const bytes = [];
  for (const group of groups) bytes.push((group >> 8) & 0xff, group & 0xff);
  return bytes;
}

/**
 * @param {number[]} bytes
 * @param {string} network
 * @param {number} prefix
 * @returns {boolean}
 */
function inV4Range(bytes, network, prefix) {
  const net = /** @type {number[]} */ (parseIpv4(network));
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const toInt = (parts) => ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
  return (toInt(bytes) & mask) === (toInt(net) & mask);
}

/**
 * Why an address is not allowed, or `null` when it is fine.
 * @param {string} address
 * @returns {string|null}
 */
export function blockedReason(address) {
  const v4 = parseIpv4(address);
  if (v4) {
    if (v4[0] === 255 && v4[1] === 255 && v4[2] === 255 && v4[3] === 255) return 'broadcast address';
    for (const [network, prefix, reason] of BLOCKED_V4) {
      if (inV4Range(v4, /** @type {string} */ (network), /** @type {number} */ (prefix))) {
        return /** @type {string} */ (reason);
      }
    }
    return null;
  }

  const v6 = parseIpv6(address);
  if (v6) {
    const isZero = v6.every((byte) => byte === 0);
    if (isZero) return 'unspecified address (::)';
    if (v6.slice(0, 15).every((byte) => byte === 0) && v6[15] === 1) return 'loopback (::1)';
    if ((v6[0] & 0xfe) === 0xfc) return 'unique local address (fc00::/7)';
    if (v6[0] === 0xfe && (v6[1] & 0xc0) === 0x80) return 'link-local (fe80::/10)';
    if (v6[0] === 0xff) return 'multicast (ff00::/8)';
    if (v6[0] === 0x01 && v6.slice(1, 8).every((byte) => byte === 0)) return 'discard prefix (100::/64)';
    // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible ::a.b.c.d
    const mapped = v6.slice(0, 10).every((byte) => byte === 0);
    if (mapped && ((v6[10] === 0xff && v6[11] === 0xff) || (v6[10] === 0 && v6[11] === 0))) {
      return blockedReason(v6.slice(12).join('.'));
    }
    // 6to4 (2002::/16) embeds an IPv4 address in bytes 2..5
    if (v6[0] === 0x20 && v6[1] === 0x02) return blockedReason(v6.slice(2, 6).join('.'));
    // NAT64 (64:ff9b::/96) embeds an IPv4 address in the last 4 bytes
    if (v6[0] === 0x00 && v6[1] === 0x64 && v6[2] === 0xff && v6[3] === 0x9b) {
      return blockedReason(v6.slice(12).join('.'));
    }
    return null;
  }

  return null;
}

/** Hostnames that must never be resolved, regardless of what DNS says. */
const BLOCKED_NAMES = [
  /^localhost$/i,
  /\.localhost$/i,
  /^ip6-\w+$/i,
  /\.local$/i,
  /\.internal$/i,
  /\.home\.arpa$/i,
  /^metadata\.google\.internal$/i,
];

/**
 * @typedef {object} GuardOptions
 * @property {(hostname: string) => Promise<string[]>} resolve  DNS lookup returning IPs.
 * @property {boolean} [allowPrivate]     Escape hatch, off by default.
 * @property {string[]} [allowedHosts]    Exact hostnames; when set nothing else is allowed.
 * @property {number[]} [allowedPorts]    Defaults to any port.
 * @property {string[]} [allowedMethods]
 */

/**
 * @typedef {{ ok: true, url: URL, addresses: string[] }} GuardOk
 * @typedef {{ ok: false, status: number, error: string }} GuardFail
 */

/**
 * Validate a target URL, including DNS resolution of the hostname.
 * @param {string} rawUrl
 * @param {GuardOptions} options
 * @returns {Promise<GuardOk | GuardFail>}
 */
export async function checkTarget(rawUrl, options) {
  let url;
  try {
    url = new URL(String(rawUrl));
  } catch {
    return { ok: false, status: 400, error: 'Target is not a valid URL' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, status: 400, error: `Protocol "${url.protocol}" is not allowed, use http or https` };
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (!hostname) return { ok: false, status: 400, error: 'Target has no host' };

  if (options.allowedHosts && options.allowedHosts.length) {
    const allowed = options.allowedHosts.some(
      (entry) => entry.toLowerCase() === hostname.toLowerCase(),
    );
    if (!allowed) {
      return { ok: false, status: 403, error: `Host "${hostname}" is not in the proxy allowlist` };
    }
  }

  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  if (options.allowedPorts && options.allowedPorts.length && !options.allowedPorts.includes(port)) {
    return { ok: false, status: 403, error: `Port ${port} is not in the proxy allowlist` };
  }

  if (options.allowPrivate) {
    return { ok: true, url, addresses: [] };
  }

  if (BLOCKED_NAMES.some((pattern) => pattern.test(hostname))) {
    return { ok: false, status: 403, error: `Refusing to proxy to "${hostname}" (local name)` };
  }

  const literal = blockedReason(hostname);
  if (literal) {
    return { ok: false, status: 403, error: `Refusing to proxy to ${hostname}: ${literal}` };
  }

  let addresses;
  try {
    addresses = await options.resolve(hostname);
  } catch (error) {
    return {
      ok: false,
      status: 502,
      error: `Could not resolve "${hostname}": ${error instanceof Error ? error.message : error}`,
    };
  }
  if (!addresses || !addresses.length) {
    return { ok: false, status: 502, error: `"${hostname}" did not resolve to any address` };
  }
  for (const address of addresses) {
    const reason = blockedReason(address);
    if (reason) {
      return {
        ok: false,
        status: 403,
        error: `Refusing to proxy to "${hostname}": it resolves to ${address} (${reason})`,
      };
    }
  }
  return { ok: true, url, addresses };
}
