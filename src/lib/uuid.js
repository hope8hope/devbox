/**
 * UUID generation, parsing and formatting.
 *
 * v4 (random) is the workhorse; v7 (time ordered, RFC 9562) is included because
 * it is what you actually want for database primary keys. Both are generated
 * from `crypto.getRandomValues` — never `Math.random`.
 *
 * @module lib/uuid
 */

const HEX = [];
for (let i = 0; i < 256; i += 1) HEX.push(i.toString(16).padStart(2, '0'));

/** The all-zero UUID. */
export const NIL_UUID = '00000000-0000-0000-0000-000000000000';
/** The all-ones UUID (RFC 9562 "Max UUID"). */
export const MAX_UUID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cryptographically strong random bytes.
 * @param {number} length
 * @returns {Uint8Array}
 * @throws {Error} when no CSPRNG is available.
 */
export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== 'function') {
    throw new Error('A secure random source is unavailable in this environment');
  }
  c.getRandomValues(bytes);
  return bytes;
}

/**
 * @param {Uint8Array} bytes 16 bytes
 * @returns {string}
 */
function bytesToUuid(bytes) {
  return (
    HEX[bytes[0]] + HEX[bytes[1]] + HEX[bytes[2]] + HEX[bytes[3]] + '-' +
    HEX[bytes[4]] + HEX[bytes[5]] + '-' +
    HEX[bytes[6]] + HEX[bytes[7]] + '-' +
    HEX[bytes[8]] + HEX[bytes[9]] + '-' +
    HEX[bytes[10]] + HEX[bytes[11]] + HEX[bytes[12]] + HEX[bytes[13]] + HEX[bytes[14]] + HEX[bytes[15]]
  );
}

/**
 * Generate a version 4 (random) UUID.
 * @returns {string}
 */
export function uuidV4() {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  return bytesToUuid(bytes);
}

/**
 * Generate a version 7 (Unix-time ordered) UUID.
 * @param {number} [timestamp] Milliseconds since the epoch.
 * @returns {string}
 */
export function uuidV7(timestamp = Date.now()) {
  const bytes = randomBytes(16);
  const ms = Math.max(0, Math.floor(timestamp));
  bytes[0] = Math.floor(ms / 2 ** 40) & 0xff;
  bytes[1] = Math.floor(ms / 2 ** 32) & 0xff;
  bytes[2] = Math.floor(ms / 2 ** 24) & 0xff;
  bytes[3] = Math.floor(ms / 2 ** 16) & 0xff;
  bytes[4] = Math.floor(ms / 2 ** 8) & 0xff;
  bytes[5] = ms & 0xff;
  bytes[6] = (bytes[6] & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  return bytesToUuid(bytes);
}

/**
 * @typedef {object} UuidFormat
 * @property {boolean} [uppercase]
 * @property {boolean} [braces]    Wrap in `{}` (Microsoft registry style).
 * @property {boolean} [hyphens]   Defaults to true.
 * @property {boolean} [urn]       Prefix with `urn:uuid:`.
 */

/**
 * Apply display formatting to a canonical UUID string.
 * @param {string} uuid
 * @param {UuidFormat} [format]
 * @returns {string}
 */
export function formatUuid(uuid, format = {}) {
  let out = uuid;
  if (format.hyphens === false) out = out.replace(/-/g, '');
  if (format.uppercase) out = out.toUpperCase();
  if (format.urn) out = `urn:uuid:${out}`;
  else if (format.braces) out = `{${out}}`;
  return out;
}

/**
 * Generate a batch of UUIDs.
 * @param {number} count
 * @param {{ version?: 4|7, format?: UuidFormat }} [options]
 * @returns {string[]}
 */
export function generateUuids(count, options = {}) {
  const total = Math.max(1, Math.min(10000, Math.floor(count) || 1));
  const version = options.version === 7 ? 7 : 4;
  const out = new Array(total);
  for (let i = 0; i < total; i += 1) {
    out[i] = formatUuid(version === 7 ? uuidV7() : uuidV4(), options.format);
  }
  return out;
}

/**
 * @typedef {object} UuidInfo
 * @property {string} normalized
 * @property {number} version
 * @property {string} variant
 * @property {boolean} isNil
 * @property {boolean} isMax
 * @property {number|null} timestamp Milliseconds since epoch for v7 / v1.
 */

/**
 * @typedef {{ ok: true, value: UuidInfo }} UuidParseOk
 * @typedef {{ ok: false, error: string }} UuidParseFail
 */

/**
 * Validate and describe a UUID.
 * @param {string} input
 * @returns {UuidParseOk | UuidParseFail}
 */
export function parseUuid(input) {
  const raw = String(input || '').trim().replace(/^urn:uuid:/i, '').replace(/^\{|\}$/g, '');
  const compact = raw.replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(compact)) {
    if (compact.length !== 32) {
      return { ok: false, error: `Expected 32 hex digits, found ${compact.length}` };
    }
    return { ok: false, error: 'Contains characters that are not hexadecimal' };
  }
  const normalized = [
    compact.slice(0, 8),
    compact.slice(8, 12),
    compact.slice(12, 16),
    compact.slice(16, 20),
    compact.slice(20),
  ].join('-').toLowerCase();

  const version = parseInt(compact[12], 16);
  const variantNibble = parseInt(compact[16], 16);
  let variant = 'Reserved';
  if (variantNibble < 8) variant = 'NCS (legacy)';
  else if (variantNibble < 0xc) variant = 'RFC 4122 / RFC 9562';
  else if (variantNibble < 0xe) variant = 'Microsoft GUID';

  let timestamp = null;
  if (version === 7) {
    timestamp = parseInt(compact.slice(0, 12), 16);
  } else if (version === 1) {
    const hi = parseInt(compact.slice(13, 16), 16);
    const mid = parseInt(compact.slice(8, 12), 16);
    const low = parseInt(compact.slice(0, 8), 16);
    const intervals = hi * 2 ** 48 + mid * 2 ** 32 + low; // 100ns since 1582-10-15
    timestamp = Math.round(intervals / 10000 - 12219292800000);
  }

  return {
    ok: true,
    value: {
      normalized,
      version,
      variant,
      isNil: normalized === NIL_UUID,
      isMax: normalized === MAX_UUID,
      timestamp,
    },
  };
}
