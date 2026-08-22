import { describe, it, expect } from '../harness.js';
import { decodeJwt, normalizeToken, algInfo, claimInfo } from '../../src/lib/jwt.js';
import { encodeText } from '../../src/lib/base64.js';

/** Build a token from plain objects (signature is fake — decoding never checks it). */
function makeToken(header, payload, signature = 'not-a-real-signature') {
  const part = (value) => encodeText(JSON.stringify(value), { urlSafe: true, padding: false });
  return `${part(header)}.${part(payload)}.${signature}`;
}

/** The canonical HS256 example token. */
const SAMPLE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9' +
  '.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ' +
  '.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';

describe('jwt/decode', () => {
  it('decodes the header and payload of a real token', () => {
    const result = decodeJwt(SAMPLE);
    expect(result.ok).toBe(true);
    const value = /** @type {any} */ (result).value;
    expect(value.header.value).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(value.payload.value).toEqual({ sub: '1234567890', name: 'John Doe', iat: 1516239022 });
    expect(value.alg).toBe('HS256');
    expect(value.typ).toBe('JWT');
    expect(value.signature.raw).toBe('SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c');
  });

  it('never claims a token is verified', () => {
    const value = /** @type {any} */ (decodeJwt(SAMPLE)).value;
    expect(value.verified).toBe(false);
  });

  it('strips a Bearer prefix, quotes and stray whitespace', () => {
    expect(normalizeToken(`  Bearer ${SAMPLE} `)).toBe(SAMPLE);
    expect(normalizeToken(`Authorization: Bearer ${SAMPLE}`)).toBe(SAMPLE);
    expect(normalizeToken(`"${SAMPLE}"`)).toBe(SAMPLE);
    expect(decodeJwt(`bearer ${SAMPLE}`).ok).toBe(true);
  });

  it('handles unicode payloads', () => {
    const token = makeToken({ alg: 'HS256', typ: 'JWT' }, { name: 'Ünïcødé 🎉' });
    const value = /** @type {any} */ (decodeJwt(token)).value;
    expect(value.payload.value.name).toBe('Ünïcødé 🎉');
  });

  it('rejects input that is not a JWT', () => {
    expect(decodeJwt('').ok).toBe(false);
    expect(decodeJwt('nope').ok).toBe(false);
    expect(/** @type {any} */ (decodeJwt('a.b')).error).toMatch('3 dot-separated segments');
    expect(/** @type {any} */ (decodeJwt('a.b.c.d.e')).error).toMatch('JWE');
  });

  it('explains a header that is not valid base64 or json', () => {
    expect(/** @type {any} */ (decodeJwt('!!!.eyJhIjoxfQ.sig')).error).toMatch('not valid Base64url');
    const notJson = `${encodeText('hello', { urlSafe: true, padding: false })}.eyJhIjoxfQ.sig`;
    expect(/** @type {any} */ (decodeJwt(notJson)).error).toMatch('not valid JSON');
  });

  it('keeps the header when only the payload is broken', () => {
    const token = `${encodeText(JSON.stringify({ alg: 'HS256' }), { urlSafe: true, padding: false })}.###.sig`;
    const result = decodeJwt(token);
    expect(result.ok).toBe(true);
    const value = /** @type {any} */ (result).value;
    expect(value.header.value.alg).toBe('HS256');
    expect(value.payload.error).toMatch('payload');
    expect(value.warnings.join(' ')).toMatch('payload');
  });
});

describe('jwt/timing', () => {
  const now = Date.UTC(2024, 0, 15, 12, 0, 0);

  it('reports expiry, issue time and lifetime', () => {
    const token = makeToken(
      { alg: 'RS256', typ: 'JWT', kid: 'key-1' },
      { iat: now / 1000 - 3600, exp: now / 1000 + 1800, nbf: now / 1000 - 3600 },
    );
    const value = /** @type {any} */ (decodeJwt(token, { now })).value;
    expect(value.kid).toBe('key-1');
    expect(value.timing.expired).toBe(false);
    expect(value.timing.notYetValid).toBe(false);
    expect(value.timing.secondsUntilExpiry).toBe(1800);
    expect(value.timing.secondsSinceIssued).toBe(3600);
    expect(value.timing.lifetimeSeconds).toBe(5400);
  });

  it('detects an expired token', () => {
    const token = makeToken({ alg: 'HS256' }, { exp: now / 1000 - 60 });
    const value = /** @type {any} */ (decodeJwt(token, { now })).value;
    expect(value.timing.expired).toBe(true);
    expect(value.timing.secondsUntilExpiry).toBe(-60);
    expect(value.warnings.join(' ')).toMatch('expired');
  });

  it('detects a token that is not valid yet', () => {
    const token = makeToken({ alg: 'HS256' }, { nbf: now / 1000 + 60, exp: now / 1000 + 600 });
    const value = /** @type {any} */ (decodeJwt(token, { now })).value;
    expect(value.timing.notYetValid).toBe(true);
    expect(value.warnings.join(' ')).toMatch('not valid yet');
  });

  it('ignores non numeric date claims', () => {
    const token = makeToken({ alg: 'HS256' }, { exp: 'tomorrow' });
    const value = /** @type {any} */ (decodeJwt(token, { now })).value;
    expect(value.timing.exp).toBeNull();
    expect(value.warnings.join(' ')).toMatch('never expires');
  });
});

describe('jwt/security warnings', () => {
  it('warns loudly about alg none', () => {
    const token = `${encodeText(JSON.stringify({ alg: 'none' }), { urlSafe: true, padding: false })}.${encodeText(
      JSON.stringify({ sub: '1' }),
      { urlSafe: true, padding: false },
    )}.`;
    const value = /** @type {any} */ (decodeJwt(token)).value;
    expect(value.warnings.join(' ')).toMatch('unsigned');
    expect(value.warnings.join(' ')).toMatch('signature segment is empty');
  });

  it('warns about very long lifetimes', () => {
    const now = Date.now();
    const token = makeToken({ alg: 'HS256' }, { iat: now / 1000, exp: now / 1000 + 86400 * 400 });
    const value = /** @type {any} */ (decodeJwt(token, { now })).value;
    expect(value.warnings.join(' ')).toMatch('long lifetime');
  });

  it('describes algorithms and claims', () => {
    expect(algInfo('HS256').kind).toBe('symmetric');
    expect(algInfo('ES256').kind).toBe('asymmetric');
    expect(algInfo('none').kind).toBe('none');
    expect(algInfo('XX999').name).toMatch('Unknown');
    expect(/** @type {any} */ (claimInfo('exp')).label).toBe('Expires at');
    expect(claimInfo('not_a_claim')).toBeNull();
  });
});
