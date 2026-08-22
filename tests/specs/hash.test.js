import { describe, it, expect } from '../harness.js';
import { hashText, hashBytes, hashFile, digestsMatch, ALGORITHMS, findAlgorithm } from '../../src/lib/hash.js';
import { Md5, md5Hex } from '../../src/lib/md5.js';

const encode = (text) => new TextEncoder().encode(text);

describe('hash/md5', () => {
  it('matches the RFC 1321 test suite', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('a')).toBe('0cc175b9c0f1b6a831c399e269772661');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(md5Hex('message digest')).toBe('f96b697d7cb7938d525a2f31aaf161d0');
    expect(md5Hex('abcdefghijklmnopqrstuvwxyz')).toBe('c3fcd3d76192e4007dfb496cca67e13b');
    expect(md5Hex('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789')).toBe(
      'd174ab98d277d9f5a5611c2c9f419d9f',
    );
    expect(md5Hex('1234567890'.repeat(8))).toBe('57edf4a22be3c955ac49da2e2107b67a');
  });

  it('hashes the classic pangram', () => {
    expect(md5Hex('The quick brown fox jumps over the lazy dog')).toBe('9e107d9d372bb6826bd81d3542a419d6');
    expect(md5Hex('The quick brown fox jumps over the lazy dog.')).toBe('e4d909c290d0fb1ca068ffaddf22cbd0');
  });

  it('hashes UTF-8 bytes, not code units', () => {
    expect(md5Hex('ü')).toBe(new Md5().update(new Uint8Array([0xc3, 0xbc])).hex());
    expect(md5Hex('🎉')).toBe(new Md5().update(new Uint8Array([0xf0, 0x9f, 0x8e, 0x89])).hex());
    expect(md5Hex('ü')).not.toBe(md5Hex('u'));
  });

  it('produces the same digest whatever the chunk boundaries are', () => {
    const data = encode('x'.repeat(1000) + 'boundary' + 'y'.repeat(157));
    const oneShot = new Md5().update(data).hex();
    for (const size of [1, 7, 63, 64, 65, 128, 500]) {
      const streamed = new Md5();
      for (let offset = 0; offset < data.length; offset += size) {
        streamed.update(data.subarray(offset, offset + size));
      }
      expect(streamed.hex()).toBe(oneShot);
    }
  });

  it('handles the padding edge cases around 56 and 64 bytes', () => {
    // Lengths where the length field spills into a second block are where naive
    // MD5 implementations break, so check each of them is stable and distinct.
    const digests = new Set();
    for (const length of [54, 55, 56, 57, 63, 64, 65, 119, 120, 128]) {
      const digest = md5Hex('a'.repeat(length));
      expect(digest).toHaveLength(32);
      digests.add(digest);
    }
    expect(digests.size).toBe(10);
  });

  it('refuses to be updated after digesting', () => {
    const md5 = new Md5();
    md5.update(encode('a'));
    md5.digest();
    expect(() => md5.update(encode('b'))).toThrow('after digest');
  });
});

describe('hash/sha', () => {
  it('matches the NIST vectors for SHA-256', async () => {
    expect((await hashText('SHA-256', '')).hex).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect((await hashText('SHA-256', 'abc')).hex).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('matches the NIST vectors for SHA-1, SHA-384 and SHA-512', async () => {
    expect((await hashText('SHA-1', '')).hex).toBe('da39a3ee5e6b4b0d3255bfef95601890afd80709');
    expect((await hashText('SHA-1', 'abc')).hex).toBe('a9993e364706816aba3e25717850c26c9cd0d89d');
    expect((await hashText('SHA-384', 'abc')).hex).toBe(
      'cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7',
    );
    expect((await hashText('SHA-512', 'abc')).hex).toBe(
      'ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a' +
        '2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f',
    );
  });

  it('also offers base64 and uppercase output', async () => {
    const digest = await hashText('SHA-256', 'abc');
    expect(digest.base64).toBe('ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
    expect(digest.hexUpper).toBe(digest.hex.toUpperCase());
    expect(digest.bytes).toHaveLength(32);
  });

  it('hashes raw bytes', async () => {
    const bytes = await hashBytes('SHA-256', encode('abc'));
    expect(bytes).toHaveLength(32);
    expect(bytes[0]).toBe(0xba);
  });
});

describe('hash/files', () => {
  it('hashes a Blob the same way it hashes bytes', async () => {
    const data = new Uint8Array(1000).map((_, i) => i % 256);
    const blob = new Blob([data]);
    for (const algorithm of ['MD5', 'SHA-1', 'SHA-256']) {
      const fromBytes = await hashBytes(algorithm, data);
      const fromFile = await hashFile(algorithm, blob);
      expect(fromFile.hex).toBe(
        Array.from(fromBytes, (b) => b.toString(16).padStart(2, '0')).join(''),
      );
    }
  });

  it('streams across chunk boundaries and reports progress', async () => {
    const size = 5 * 1024 * 1024 + 17; // larger than one 4 MiB chunk
    const data = new Uint8Array(size);
    for (let i = 0; i < size; i += 4096) data[i] = i % 251;
    const blob = new Blob([data]);
    /** @type {number[]} */
    const progress = [];
    const digest = await hashFile('MD5', blob, (loaded, total) => progress.push(loaded / total));
    expect(digest.hex).toBe(new Md5().update(data).hex());
    expect(progress.length).toBeGreaterThan(1);
    expect(progress[progress.length - 1]).toBe(1);
  });

  it('can be cancelled', async () => {
    const blob = new Blob([new Uint8Array(1024)]);
    const controller = new AbortController();
    controller.abort();
    let failed = false;
    try {
      await hashFile('SHA-256', blob, undefined, controller.signal);
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
  });
});

describe('hash/metadata', () => {
  it('describes each algorithm', () => {
    expect(ALGORITHMS.map((a) => a.id)).toContain('SHA-256');
    expect(/** @type {any} */ (findAlgorithm('MD5')).status).toBe('broken');
    expect(/** @type {any} */ (findAlgorithm('SHA-1')).status).toBe('legacy');
    expect(/** @type {any} */ (findAlgorithm('SHA-256')).status).toBe('secure');
    expect(findAlgorithm('SHA-3')).toBeUndefined();
  });

  it('compares digests leniently but not carelessly', () => {
    const digest = '900150983cd24fb0d6963f7d28e17f72';
    expect(digestsMatch(digest, digest.toUpperCase())).toBe(true);
    expect(digestsMatch(digest, `  ${digest}  `)).toBe(true);
    expect(digestsMatch(digest, `md5:${digest}`)).toBe(true);
    expect(digestsMatch(digest, digest.replace('9', '8'))).toBe(false);
    expect(digestsMatch('', '')).toBe(false);
  });
});
