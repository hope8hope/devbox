/**
 * JSON Web Token decoding.
 *
 * IMPORTANT: this module decodes, it does not verify. Nothing here checks a
 * signature, and a decoded token must never be trusted for authorisation. The
 * UI states this explicitly; so does every return value (`verified: false`).
 *
 * All work happens locally — no token ever leaves the machine.
 *
 * @module lib/jwt
 */

import { base64ToBytes, bytesToHex } from './base64.js';
import { parseJson } from './json.js';

/** Registered + widely used claims, with the plain English meaning. */
export const CLAIM_INFO = {
  iss: { label: 'Issuer', description: 'Who created and signed this token.' },
  sub: { label: 'Subject', description: 'Who or what the token is about (usually a user id).' },
  aud: { label: 'Audience', description: 'Who the token is intended for. Reject it if you are not in this list.' },
  exp: { label: 'Expires at', description: 'Expiry time. The token must be rejected on or after this moment.', time: true },
  nbf: { label: 'Not before', description: 'The token must be rejected before this moment.', time: true },
  iat: { label: 'Issued at', description: 'When the token was issued.', time: true },
  auth_time: { label: 'Authenticated at', description: 'When the end user authentication happened.', time: true },
  jti: { label: 'JWT ID', description: 'Unique identifier, used to prevent replay.' },
  azp: { label: 'Authorized party', description: 'The client the token was issued to.' },
  nonce: { label: 'Nonce', description: 'Value binding the token to a client session (OIDC).' },
  scope: { label: 'Scope', description: 'Space separated list of granted scopes.' },
  scp: { label: 'Scope', description: 'Granted scopes (Microsoft / Azure style).' },
  roles: { label: 'Roles', description: 'Roles granted to the subject.' },
  acr: { label: 'Auth context class', description: 'Authentication context class reference.' },
  amr: { label: 'Auth methods', description: 'How the subject authenticated (pwd, mfa, otp, ...).' },
  sid: { label: 'Session ID', description: 'Session identifier.' },
  client_id: { label: 'Client ID', description: 'OAuth client the token was issued to.' },
  token_use: { label: 'Token use', description: 'Cognito: whether this is an id or access token.' },
  email: { label: 'Email', description: 'End user email address.' },
  email_verified: { label: 'Email verified', description: 'Whether the issuer verified the email.' },
  name: { label: 'Name', description: 'End user display name.' },
  preferred_username: { label: 'Preferred username', description: 'Shorthand name for the end user.' },
  picture: { label: 'Picture', description: 'URL of the end user profile picture.' },
  at_hash: { label: 'Access token hash', description: 'Binds an id token to an access token.' },
  kid: { label: 'Key ID', description: 'Which key from the JWKS signed this token.' },
  alg: { label: 'Algorithm', description: 'Signing algorithm used for the signature.' },
  typ: { label: 'Type', description: 'Media type of the token, usually "JWT".' },
  cty: { label: 'Content type', description: 'Media type of the payload for nested tokens.' },
};

/** How each `alg` value actually signs. */
export const ALG_INFO = {
  HS256: { name: 'HMAC with SHA-256', kind: 'symmetric' },
  HS384: { name: 'HMAC with SHA-384', kind: 'symmetric' },
  HS512: { name: 'HMAC with SHA-512', kind: 'symmetric' },
  RS256: { name: 'RSASSA-PKCS1-v1_5 with SHA-256', kind: 'asymmetric' },
  RS384: { name: 'RSASSA-PKCS1-v1_5 with SHA-384', kind: 'asymmetric' },
  RS512: { name: 'RSASSA-PKCS1-v1_5 with SHA-512', kind: 'asymmetric' },
  PS256: { name: 'RSASSA-PSS with SHA-256', kind: 'asymmetric' },
  PS384: { name: 'RSASSA-PSS with SHA-384', kind: 'asymmetric' },
  PS512: { name: 'RSASSA-PSS with SHA-512', kind: 'asymmetric' },
  ES256: { name: 'ECDSA with P-256 and SHA-256', kind: 'asymmetric' },
  ES384: { name: 'ECDSA with P-384 and SHA-384', kind: 'asymmetric' },
  ES512: { name: 'ECDSA with P-521 and SHA-512', kind: 'asymmetric' },
  EdDSA: { name: 'EdDSA (Ed25519 / Ed448)', kind: 'asymmetric' },
  none: { name: 'Unsecured — no signature at all', kind: 'none' },
};

/**
 * @typedef {object} JwtSegment
 * @property {string} raw
 * @property {unknown} [value]
 * @property {string} [text]
 * @property {string} [error]
 */

/**
 * @typedef {object} JwtTiming
 * @property {number|null} exp     Milliseconds since epoch.
 * @property {number|null} iat
 * @property {number|null} nbf
 * @property {boolean} expired
 * @property {boolean} notYetValid
 * @property {number|null} secondsUntilExpiry Negative when already expired.
 * @property {number|null} secondsSinceIssued
 * @property {number|null} lifetimeSeconds
 */

/**
 * @typedef {object} JwtDecoded
 * @property {false} verified      Always false. Decoding is not verification.
 * @property {string} token
 * @property {JwtSegment} header
 * @property {JwtSegment} payload
 * @property {{ raw: string, bytes: Uint8Array|null, hex: string }} signature
 * @property {string} alg
 * @property {string} typ
 * @property {string} kid
 * @property {JwtTiming} timing
 * @property {string[]} warnings
 */

/**
 * @typedef {{ ok: true, value: JwtDecoded }} JwtOk
 * @typedef {{ ok: false, error: string, hint?: string }} JwtFail
 */

/**
 * Strip whitespace and a `Bearer ` prefix from pasted input.
 * @param {string} input
 * @returns {string}
 */
export function normalizeToken(input) {
  return String(input || '')
    .trim()
    .replace(/^(?:Authorization\s*:\s*)?Bearer\s+/i, '')
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, '');
}

/**
 * Decode one Base64url segment into JSON.
 * @param {string} raw
 * @param {string} label
 * @returns {JwtSegment}
 */
function decodeSegment(raw, label) {
  if (!raw) return { raw, error: `The ${label} segment is empty` };
  const bytes = base64ToBytes(raw);
  if (!bytes.ok) return { raw, error: `The ${label} is not valid Base64url: ${bytes.error}` };
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.bytes);
  } catch {
    return { raw, error: `The ${label} does not contain UTF-8 text (is this an encrypted JWE?)` };
  }
  const parsed = parseJson(text);
  if (!parsed.ok) {
    return { raw, text, error: `The ${label} is not valid JSON: ${parsed.error.message}` };
  }
  return { raw, text, value: parsed.value };
}

/**
 * Read a numeric date claim (NumericDate = seconds since the epoch).
 * @param {unknown} payload
 * @param {string} key
 * @returns {number|null} milliseconds since epoch
 */
function numericDate(payload, key) {
  if (!payload || typeof payload !== 'object') return null;
  const value = /** @type {Record<string, unknown>} */ (payload)[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value * 1000);
}

/**
 * Decode a JWT locally. Never verifies the signature.
 * @param {string} input
 * @param {{ now?: number }} [options]
 * @returns {JwtOk | JwtFail}
 */
export function decodeJwt(input, options = {}) {
  const token = normalizeToken(input);
  if (!token) return { ok: false, error: 'Paste a JWT to decode' };
  const parts = token.split('.');
  if (parts.length === 5) {
    return {
      ok: false,
      error: 'This looks like a JWE (5 segments): the payload is encrypted, not just encoded',
      hint: 'Only the protected header of a JWE can be read without the decryption key.',
    };
  }
  if (parts.length !== 3) {
    return {
      ok: false,
      error: `A JWT has 3 dot-separated segments, this input has ${parts.length}`,
      hint: 'Expected header.payload.signature — check for a truncated copy/paste.',
    };
  }
  const [rawHeader, rawPayload, rawSignature] = parts;
  const header = decodeSegment(rawHeader, 'header');
  const payload = decodeSegment(rawPayload, 'payload');
  if (header.error && !header.value) {
    return { ok: false, error: header.error };
  }

  const headerObj = /** @type {Record<string, unknown>} */ (header.value || {});
  const alg = typeof headerObj.alg === 'string' ? headerObj.alg : '';
  const typ = typeof headerObj.typ === 'string' ? headerObj.typ : '';
  const kid = typeof headerObj.kid === 'string' ? headerObj.kid : '';

  const now = options.now === undefined ? Date.now() : options.now;
  const exp = numericDate(payload.value, 'exp');
  const iat = numericDate(payload.value, 'iat');
  const nbf = numericDate(payload.value, 'nbf');

  /** @type {JwtTiming} */
  const timing = {
    exp,
    iat,
    nbf,
    expired: exp !== null && now >= exp,
    notYetValid: nbf !== null && now < nbf,
    secondsUntilExpiry: exp === null ? null : Math.round((exp - now) / 1000),
    secondsSinceIssued: iat === null ? null : Math.round((now - iat) / 1000),
    lifetimeSeconds: exp !== null && iat !== null ? Math.round((exp - iat) / 1000) : null,
  };

  const signatureBytes = rawSignature ? base64ToBytes(rawSignature) : null;

  /** @type {string[]} */
  const warnings = [];
  if (alg.toLowerCase() === 'none') {
    warnings.push('alg is "none": this token is unsigned and can be forged by anyone.');
  }
  if (!rawSignature) {
    warnings.push('The signature segment is empty, so nothing can ever verify this token.');
  }
  if (exp === null) warnings.push('No "exp" claim: this token never expires on its own.');
  if (timing.expired) warnings.push('This token is expired.');
  if (timing.notYetValid) warnings.push('This token is not valid yet ("nbf" is in the future).');
  if (timing.lifetimeSeconds !== null && timing.lifetimeSeconds > 60 * 60 * 24 * 30) {
    warnings.push('Unusually long lifetime (over 30 days) for a bearer token.');
  }
  if (payload.error) warnings.push(payload.error);

  return {
    ok: true,
    value: {
      verified: false,
      token,
      header,
      payload,
      signature: {
        raw: rawSignature,
        bytes: signatureBytes && signatureBytes.ok ? signatureBytes.bytes : null,
        hex: signatureBytes && signatureBytes.ok ? bytesToHex(signatureBytes.bytes) : '',
      },
      alg,
      typ,
      kid,
      timing,
      warnings,
    },
  };
}

/**
 * Look up documentation for a claim key.
 * @param {string} key
 * @returns {{ label: string, description: string, time?: boolean } | null}
 */
export function claimInfo(key) {
  if (Object.prototype.hasOwnProperty.call(CLAIM_INFO, key)) return CLAIM_INFO[key];
  return null;
}

/**
 * Describe a signing algorithm.
 * @param {string} alg
 * @returns {{ name: string, kind: string }}
 */
export function algInfo(alg) {
  if (Object.prototype.hasOwnProperty.call(ALG_INFO, alg)) return ALG_INFO[alg];
  return { name: alg ? `Unknown algorithm "${alg}"` : 'No algorithm declared', kind: 'unknown' };
}
