/**
 * MD5 (RFC 1321), incremental so large files can be hashed chunk by chunk.
 *
 * MD5 is cryptographically broken. It is here because checksums published by
 * mirrors, package registries and vendor download pages still use it — never
 * use it for anything security relevant.
 *
 * @module lib/md5
 */

const SHIFTS = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/** K[i] = floor(abs(sin(i + 1)) * 2^32) */
const K = (() => {
  const table = new Uint32Array(64);
  for (let i = 0; i < 64; i += 1) table[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
  return table;
})();

/** Streaming MD5 hasher. */
export class Md5 {
  constructor() {
    /** @type {Int32Array} */
    this.state = Int32Array.of(0x67452301, -0x10325477, -0x67452302, 0x10325476);
    this.buffer = new Uint8Array(64);
    this.bufferLength = 0;
    this.totalBytes = 0;
    this.words = new Int32Array(16);
    this.finished = false;
  }

  /**
   * Feed more bytes into the hash.
   * @param {Uint8Array} bytes
   * @returns {Md5}
   */
  update(bytes) {
    if (this.finished) throw new Error('Md5: update() called after digest()');
    this.totalBytes += bytes.length;
    let offset = 0;
    if (this.bufferLength > 0) {
      const need = 64 - this.bufferLength;
      const take = Math.min(need, bytes.length);
      this.buffer.set(bytes.subarray(0, take), this.bufferLength);
      this.bufferLength += take;
      offset = take;
      if (this.bufferLength === 64) {
        this.#block(this.buffer, 0);
        this.bufferLength = 0;
      }
    }
    for (; offset + 64 <= bytes.length; offset += 64) this.#block(bytes, offset);
    if (offset < bytes.length) {
      this.buffer.set(bytes.subarray(offset), 0);
      this.bufferLength = bytes.length - offset;
    }
    return this;
  }

  /**
   * Finish and return the 16 byte digest.
   * @returns {Uint8Array}
   */
  digest() {
    if (!this.finished) {
      const bitLength = this.totalBytes * 8;
      const padded = new Uint8Array(this.bufferLength < 56 ? 64 : 128);
      padded.set(this.buffer.subarray(0, this.bufferLength), 0);
      padded[this.bufferLength] = 0x80;
      const lengthOffset = padded.length - 8;
      const low = bitLength >>> 0;
      const high = Math.floor(bitLength / 4294967296) >>> 0;
      for (let i = 0; i < 4; i += 1) padded[lengthOffset + i] = (low >>> (i * 8)) & 0xff;
      for (let i = 0; i < 4; i += 1) padded[lengthOffset + 4 + i] = (high >>> (i * 8)) & 0xff;
      for (let offset = 0; offset < padded.length; offset += 64) this.#block(padded, offset);
      this.finished = true;
      this.result = new Uint8Array(16);
      for (let i = 0; i < 4; i += 1) {
        const word = this.state[i];
        this.result[i * 4] = word & 0xff;
        this.result[i * 4 + 1] = (word >>> 8) & 0xff;
        this.result[i * 4 + 2] = (word >>> 16) & 0xff;
        this.result[i * 4 + 3] = (word >>> 24) & 0xff;
      }
    }
    return /** @type {Uint8Array} */ (this.result);
  }

  /**
   * Finish and return the digest as lowercase hex.
   * @returns {string}
   */
  hex() {
    let out = '';
    const bytes = this.digest();
    for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  /**
   * @param {Uint8Array} bytes
   * @param {number} offset
   */
  #block(bytes, offset) {
    const M = this.words;
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      M[i] = bytes[j] | (bytes[j + 1] << 8) | (bytes[j + 2] << 16) | (bytes[j + 3] << 24);
    }
    let a = this.state[0];
    let b = this.state[1];
    let c = this.state[2];
    let d = this.state[3];
    for (let i = 0; i < 64; i += 1) {
      let f;
      let g;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const tmp = (f + a + K[i] + M[g]) | 0;
      const shift = SHIFTS[i];
      a = d;
      d = c;
      c = b;
      b = (b + ((tmp << shift) | (tmp >>> (32 - shift)))) | 0;
    }
    this.state[0] = (this.state[0] + a) | 0;
    this.state[1] = (this.state[1] + b) | 0;
    this.state[2] = (this.state[2] + c) | 0;
    this.state[3] = (this.state[3] + d) | 0;
  }
}

/**
 * One-shot MD5 over bytes.
 * @param {Uint8Array} bytes
 * @returns {Uint8Array}
 */
export function md5Bytes(bytes) {
  return new Md5().update(bytes).digest();
}

/**
 * One-shot MD5 over a UTF-8 string, as lowercase hex.
 * @param {string} text
 * @returns {string}
 */
export function md5Hex(text) {
  return new Md5().update(new TextEncoder().encode(text)).hex();
}
