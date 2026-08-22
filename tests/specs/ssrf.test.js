import { describe, it, expect } from '../harness.js';
import { blockedReason, parseIpv4, parseIpv6, checkTarget } from '../../server/ssrf.mjs';

/** A DNS stub so these tests never touch the network. */
const resolver = (map) => async (hostname) => {
  if (!(hostname in map)) throw new Error('ENOTFOUND');
  return map[hostname];
};

describe('ssrf/ip parsing', () => {
  it('parses ipv4', () => {
    expect(parseIpv4('127.0.0.1')).toEqual([127, 0, 0, 1]);
    expect(parseIpv4('255.255.255.255')).toEqual([255, 255, 255, 255]);
    expect(parseIpv4('256.0.0.1')).toBeNull();
    expect(parseIpv4('1.2.3')).toBeNull();
    expect(parseIpv4('example.com')).toBeNull();
  });

  it('parses ipv6, including compressed and ipv4-mapped forms', () => {
    expect(parseIpv6('::1')).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIpv6('[::1]')).toHaveLength(16);
    expect(parseIpv6('fe80::1')?.[0]).toBe(0xfe);
    expect(parseIpv6('2001:db8::1')?.[1]).toBe(0x01);
    expect(parseIpv6('::ffff:127.0.0.1')?.slice(12)).toEqual([127, 0, 0, 1]);
    expect(parseIpv6('fe80::1%eth0')).toHaveLength(16);
    expect(parseIpv6('not:an:address:at:all:zz::')).toBeNull();
    expect(parseIpv6('127.0.0.1')).toBeNull();
  });
});

describe('ssrf/blocked ranges', () => {
  it('blocks loopback, private and link-local ipv4', () => {
    expect(blockedReason('127.0.0.1')).toMatch('loopback');
    expect(blockedReason('127.255.255.254')).toMatch('loopback');
    expect(blockedReason('10.0.0.1')).toMatch('private');
    expect(blockedReason('172.16.0.1')).toMatch('private');
    expect(blockedReason('172.31.255.255')).toMatch('private');
    expect(blockedReason('192.168.1.1')).toMatch('private');
    expect(blockedReason('169.254.169.254')).toMatch('link-local');
    expect(blockedReason('100.64.0.1')).toMatch('NAT');
    expect(blockedReason('0.0.0.0')).toMatch('this host');
    expect(blockedReason('255.255.255.255')).toMatch('broadcast');
    expect(blockedReason('224.0.0.1')).toMatch('multicast');
  });

  it('allows ordinary public addresses', () => {
    expect(blockedReason('8.8.8.8')).toBeNull();
    expect(blockedReason('1.1.1.1')).toBeNull();
    expect(blockedReason('172.32.0.1')).toBeNull();
    expect(blockedReason('93.184.216.34')).toBeNull();
    expect(blockedReason('2606:4700:4700::1111')).toBeNull();
  });

  it('blocks the ipv6 equivalents and their tunnelled forms', () => {
    expect(blockedReason('::1')).toMatch('loopback');
    expect(blockedReason('::')).toMatch('unspecified');
    expect(blockedReason('fc00::1')).toMatch('unique local');
    expect(blockedReason('fd12:3456::1')).toMatch('unique local');
    expect(blockedReason('fe80::1')).toMatch('link-local');
    expect(blockedReason('ff02::1')).toMatch('multicast');
    expect(blockedReason('::ffff:127.0.0.1')).toMatch('loopback');
    expect(blockedReason('::ffff:169.254.169.254')).toMatch('link-local');
    expect(blockedReason('2002:7f00:0001::')).toMatch('loopback');
    expect(blockedReason('64:ff9b::a00:1')).toMatch('private');
  });
});

describe('ssrf/checkTarget', () => {
  const resolve = resolver({
    'example.com': ['93.184.216.34'],
    'evil.test': ['127.0.0.1'],
    'mixed.test': ['93.184.216.34', '10.0.0.5'],
    'metadata.test': ['169.254.169.254'],
    'empty.test': [],
  });

  it('allows a public host', async () => {
    const result = await checkTarget('https://example.com/api', { resolve });
    expect(result.ok).toBe(true);
    expect(/** @type {any} */ (result).addresses).toEqual(['93.184.216.34']);
  });

  it('rejects non-http schemes', async () => {
    const result = await checkTarget('file:///etc/passwd', { resolve });
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).status).toBe(400);
  });

  it('rejects garbage', async () => {
    expect((await checkTarget('not a url', { resolve })).ok).toBe(false);
  });

  it('blocks literal private addresses without any dns lookup', async () => {
    let called = false;
    const spy = async (host) => {
      called = true;
      return ['1.1.1.1'];
    };
    const result = await checkTarget('http://127.0.0.1:9000/', { resolve: spy });
    expect(result.ok).toBe(false);
    expect(called).toBe(false);
    expect(/** @type {any} */ (result).error).toMatch('loopback');
  });

  it('blocks local names even if dns would answer', async () => {
    expect((await checkTarget('http://localhost:3000', { resolve })).ok).toBe(false);
    expect((await checkTarget('http://printer.local', { resolve })).ok).toBe(false);
    expect((await checkTarget('http://metadata.google.internal', { resolve })).ok).toBe(false);
  });

  it('blocks dns rebinding to a private address', async () => {
    const result = await checkTarget('https://evil.test/', { resolve });
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error).toMatch('127.0.0.1');
  });

  it('blocks when any resolved address is private', async () => {
    const result = await checkTarget('https://mixed.test/', { resolve });
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error).toMatch('10.0.0.5');
  });

  it('blocks the cloud metadata endpoint by name and by address', async () => {
    const result = await checkTarget('http://metadata.test/latest/meta-data/', { resolve });
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error).toMatch('link-local');
  });

  it('reports resolution failures as a gateway error', async () => {
    const missing = await checkTarget('https://nope.test/', { resolve });
    expect(/** @type {any} */ (missing).status).toBe(502);
    const empty = await checkTarget('https://empty.test/', { resolve });
    expect(/** @type {any} */ (empty).status).toBe(502);
  });

  it('honours the host allowlist', async () => {
    const options = { resolve, allowedHosts: ['example.com'] };
    expect((await checkTarget('https://example.com/', options)).ok).toBe(true);
    const denied = await checkTarget('https://other.test/', options);
    expect(denied.ok).toBe(false);
    expect(/** @type {any} */ (denied).status).toBe(403);
  });

  it('honours the port allowlist', async () => {
    const options = { resolve, allowedPorts: [443] };
    expect((await checkTarget('https://example.com/', options)).ok).toBe(true);
    expect((await checkTarget('https://example.com:8443/', options)).ok).toBe(false);
  });

  it('can be opened up deliberately for local development', async () => {
    const result = await checkTarget('http://127.0.0.1:3000/', { resolve, allowPrivate: true });
    expect(result.ok).toBe(true);
  });
});
