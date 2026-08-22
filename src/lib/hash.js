/**
 * Message digests over text and files.
 *
 * SHA family digests come from the platform (`crypto.subtle`), MD5 from a local
 * implementation because WebCrypto deliberately does not offer it. Nothing is
 * uploaded: file hashing reads the file with the File API in the page.
 *
 * @module lib/hash
 */

import { Md5 } from './md5.js';
import { bytesToBase64, bytesToHex } from './base64.js';

/**
 * @typedef {object} Algorithm
 * @property {string} id
 * @property {string} label
 * @property {number} bits
 * @property {'secure'|'legacy'|'broken'} status
 * @property {string} note
 */

/** @type {Algorithm[]} */
export const ALGORITHMS = [
  {
    id: 'SHA-256',
    label: 'SHA-256',
    bits: 256,
    status: 'secure',
    note: 'The sensible default for integrity and fingerprints.',
  },
  {
    id: 'SHA-512',
    label: 'SHA-512',
    bits: 512,
    status: 'secure',
    note: 'Wider digest, faster than SHA-256 on 64-bit hardware.',
  },
  {
    id: 'SHA-384',
    label: 'SHA-384',
    bits: 384,
    status: 'secure',
    note: 'SHA-512 truncated to 384 bits, used by some TLS suites.',
  },
  {
    id: 'SHA-1',
    label: 'SHA-1',
    bits: 160,
    status: 'legacy',
    note: 'Collisions are practical. Fine for git object ids, not for security.',
  },
  {
    id: 'MD5',
    label: 'MD5',
    bits: 128,
    status: 'broken',
    note: 'Broken since 2004. Only use it to check a published checksum.',
  },
];

/** @param {string} id @returns {Algorithm|undefined} */
export function findAlgorithm(id) {
  return ALGORITHMS.find((algorithm) => algorithm.id === id);
}

/** Chunk size used when streaming a file (4 MiB). */
export const CHUNK_SIZE = 4 * 1024 * 1024;

/**
 * @returns {SubtleCrypto}
 * @throws {Error} when WebCrypto is unavailable (typically an insecure origin).
 */
function subtle() {
  const value = globalThis.crypto && globalThis.crypto.subtle;
  if (!value) {
    throw new Error(
      'WebCrypto is unavailable. Serve DevBox over http://localhost or https:// rather than file://.',
    );
  }
  return value;
}

/**
 * Hash raw bytes.
 * @param {string} algorithm
 * @param {Uint8Array} bytes
 * @returns {Promise<Uint8Array>}
 */
export async function hashBytes(algorithm, bytes) {
  if (algorithm === 'MD5') return new Md5().update(bytes).digest();
  const buffer = await subtle().digest(algorithm, bytes);
  return new Uint8Array(buffer);
}

/**
 * @typedef {object} Digest
 * @property {string} algorithm
 * @property {Uint8Array} bytes
 * @property {string} hex
 * @property {string} base64
 * @property {string} hexUpper
 */

/**
 * @param {string} algorithm
 * @param {Uint8Array} bytes
 * @returns {Digest}
 */
function toDigest(algorithm, bytes) {
  const hex = bytesToHex(bytes);
  return { algorithm, bytes, hex, hexUpper: hex.toUpperCase(), base64: bytesToBase64(bytes) };
}

/**
 * Hash a UTF-8 string.
 * @param {string} algorithm
 * @param {string} text
 * @returns {Promise<Digest>}
 */
export async function hashText(algorithm, text) {
  const bytes = await hashBytes(algorithm, new TextEncoder().encode(text));
  return toDigest(algorithm, bytes);
}

/**
 * Hash the same text with every algorithm at once.
 * @param {string} text
 * @returns {Promise<Digest[]>}
 */
export async function hashTextAll(text) {
  return Promise.all(ALGORITHMS.map((algorithm) => hashText(algorithm.id, text)));
}

/**
 * Hash a File or Blob.
 *
 * MD5 is streamed chunk by chunk. The SHA family goes through `crypto.subtle`,
 * which has no streaming API, so the file is read in chunks and concatenated —
 * `onProgress` keeps the UI honest about what is happening.
 *
 * @param {string} algorithm
 * @param {Blob} file
 * @param {(loaded: number, total: number) => void} [onProgress]
 * @param {AbortSignal} [signal]
 * @returns {Promise<Digest>}
 */
export async function hashFile(algorithm, file, onProgress, signal) {
  const total = file.size;
  if (algorithm === 'MD5') {
    const md5 = new Md5();
    for (let offset = 0; offset < total; offset += CHUNK_SIZE) {
      if (signal && signal.aborted) throw new DOMException('Hashing cancelled', 'AbortError');
      const chunk = new Uint8Array(await file.slice(offset, offset + CHUNK_SIZE).arrayBuffer());
      md5.update(chunk);
      if (onProgress) onProgress(Math.min(offset + CHUNK_SIZE, total), total);
    }
    return toDigest(algorithm, md5.digest());
  }

  const parts = [];
  for (let offset = 0; offset < total; offset += CHUNK_SIZE) {
    if (signal && signal.aborted) throw new DOMException('Hashing cancelled', 'AbortError');
    parts.push(new Uint8Array(await file.slice(offset, offset + CHUNK_SIZE).arrayBuffer()));
    if (onProgress) onProgress(Math.min(offset + CHUNK_SIZE, total), total);
  }
  let combined;
  if (parts.length === 1) {
    combined = parts[0];
  } else {
    combined = new Uint8Array(total);
    let cursor = 0;
    for (const part of parts) {
      combined.set(part, cursor);
      cursor += part.length;
    }
  }
  return toDigest(algorithm, await hashBytes(algorithm, combined));
}

/**
 * Compare a digest against an expected value, ignoring case, whitespace and a
 * leading `sha256:`-style prefix.
 * @param {string} actual
 * @param {string} expected
 * @returns {boolean}
 */
export function digestsMatch(actual, expected) {
  const normalize = (value) =>
    String(value || '')
      .trim()
      .toLowerCase()
      .replace(/^[a-z0-9-]+[:=]\s*/, '')
      .replace(/\s+/g, '');
  const a = normalize(actual);
  const b = normalize(expected);
  return a.length > 0 && a === b;
}
