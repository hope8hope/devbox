/**
 * Base64 / Base64url encoding and decoding.
 *
 * Implemented from scratch rather than delegating to `atob`/`btoa` so that the
 * exact same code runs in the browser and in Node (the test runner uses both),
 * Unicode round trips correctly, and malformed input produces a useful error
 * instead of a bare `InvalidCharacterError`.
 *
 * @module lib/base64
 */

const STANDARD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URLSAFE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** @type {Int16Array} reverse lookup that accepts both alphabets */
const LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < STANDARD.length; i += 1) table[STANDARD.charCodeAt(i)] = i;
  table['-'.charCodeAt(0)] = 62;
  table['_'.charCodeAt(0)] = 63;
  return table;
})();

/**
 * @typedef {object} Base64Options
 * @property {boolean} [urlSafe]  Use the `-_` alphabet (RFC 4648 §5).
 * @property {boolean} [padding]  Emit `=` padding. Defaults to true.
 * @property {number}  [wrap]     Insert a newline every N characters (0 = never).
 */

/**
 * Encode raw bytes as Base64.
 * @param {Uint8Array} bytes
 * @param {Base64Options} [options]
 * @returns {string}
 */
export function bytesToBase64(bytes, options = {}) {
  const alphabet = options.urlSafe ? URLSAFE : STANDARD;
  const padding = options.padding !== false;
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += alphabet[b0 >> 2];
    out += alphabet[((b0 & 0x03) << 4) | ((b1 === undefined ? 0 : b1) >> 4)];
    if (b1 === undefined) {
      if (padding) out += '==';
      break;
    }
    out += alphabet[((b1 & 0x0f) << 2) | ((b2 === undefined ? 0 : b2) >> 6)];
    if (b2 === undefined) {
      if (padding) out += '=';
      break;
    }
    out += alphabet[b2 & 0x3f];
  }
  const wrap = options.wrap || 0;
  if (wrap > 0) {
    return (out.match(new RegExp(`.{1,${wrap}}`, 'g')) || []).join('\n');
  }
  return out;
}

/**
 * @typedef {{ ok: true, bytes: Uint8Array }} Base64DecodeOk
 * @typedef {{ ok: false, error: string, position?: number }} Base64DecodeFail
 */

/**
 * Decode Base64 or Base64url text into bytes.
 *
 * Whitespace is ignored and missing padding is tolerated, which matches what
 * developers paste in practice (JWT segments, `openssl base64` output, ...).
 *
 * @param {string} text
 * @returns {Base64DecodeOk | Base64DecodeFail}
 */
export function base64ToBytes(text) {
  if (typeof text !== 'string') return { ok: false, error: 'Input must be a string' };
  const clean = text.replace(/[\s\r\n]+/g, '');
  const body = clean.replace(/=+$/, '');
  const strippedPadding = clean.length - body.length;
  if (strippedPadding > 2) {
    return { ok: false, error: 'Too much "=" padding, Base64 allows at most two' };
  }
  if (clean.includes('=') && !/=+$/.test(clean)) {
    return { ok: false, error: '"=" padding may only appear at the end', position: clean.indexOf('=') };
  }
  if (body.length % 4 === 1) {
    return {
      ok: false,
      error: 'Invalid length: a Base64 string can never be 1 character past a 4 character group',
    };
  }
  const out = new Uint8Array(Math.floor((body.length * 3) / 4));
  let outIndex = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < body.length; i += 1) {
    const code = body.charCodeAt(i);
    const value = code < 128 ? LOOKUP[code] : -1;
    if (value < 0) {
      const shown = body[i] === '"' ? '\\"' : body[i];
      return {
        ok: false,
        error: `"${shown}" is not a valid Base64 character`,
        position: i,
      };
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIndex] = (buffer >> bits) & 0xff;
      outIndex += 1;
    }
  }
  return { ok: true, bytes: out.subarray(0, outIndex) };
}

/**
 * Encode a JavaScript string (UTF-8) as Base64.
 * @param {string} text
 * @param {Base64Options} [options]
 * @returns {string}
 */
export function encodeText(text, options = {}) {
  return bytesToBase64(new TextEncoder().encode(text), options);
}

/**
 * @typedef {{ ok: true, value: string, bytes: Uint8Array, binary: false }} Base64TextOk
 * @typedef {{ ok: true, value: string, bytes: Uint8Array, binary: true }} Base64BinaryOk
 * @typedef {{ ok: false, error: string, position?: number }} Base64TextFail
 */

/**
 * Decode Base64 text back into a string.
 *
 * When the payload is not valid UTF-8 the bytes are still returned (flagged as
 * binary) so the UI can offer a hex dump or a download instead of mojibake.
 *
 * @param {string} text
 * @returns {Base64TextOk | Base64BinaryOk | Base64TextFail}
 */
export function decodeText(text) {
  const decoded = base64ToBytes(text);
  if (!decoded.ok) return decoded;
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(decoded.bytes);
    return { ok: true, value, bytes: decoded.bytes, binary: false };
  } catch {
    return {
      ok: true,
      value: new TextDecoder('utf-8').decode(decoded.bytes),
      bytes: decoded.bytes,
      binary: true,
    };
  }
}

/**
 * Cheap heuristic used to auto-detect the direction of a paste.
 *
 * Requires a complete set of 4-character groups, because plain words are made
 * of alphabet characters too ("hello world" would otherwise look encoded).
 *
 * @param {string} text
 * @returns {boolean}
 */
export function looksLikeBase64(text) {
  const clean = String(text || '').trim().replace(/\s+/g, '');
  if (clean.length < 8 || clean.length % 4 !== 0) return false;
  return /^[A-Za-z0-9+/\-_]+={0,2}$/.test(clean);
}

/**
 * Convert bytes to a classic `hexdump -C` style listing.
 * @param {Uint8Array} bytes
 * @param {number} [limit] Maximum number of bytes to render.
 * @returns {string}
 */
export function hexDump(bytes, limit = 4096) {
  const view = bytes.subarray(0, limit);
  const lines = [];
  for (let offset = 0; offset < view.length; offset += 16) {
    const chunk = view.subarray(offset, offset + 16);
    const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, '0'));
    const left = hex.slice(0, 8).join(' ').padEnd(23, ' ');
    const right = hex.slice(8).join(' ').padEnd(23, ' ');
    const ascii = Array.from(chunk, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${offset.toString(16).padStart(8, '0')}  ${left}  ${right}  |${ascii}|`);
  }
  if (bytes.length > view.length) {
    lines.push(`… ${bytes.length - view.length} more bytes not shown`);
  }
  return lines.join('\n');
}

/**
 * Convert bytes to a lowercase hex string.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

/**
 * Convert a data: URL into its Base64 payload, if it has one.
 * @param {string} value
 * @returns {string|null}
 */
export function base64FromDataUrl(value) {
  const match = /^data:[^,]*;base64,(.*)$/s.exec(value.trim());
  return match ? match[1] : null;
}
