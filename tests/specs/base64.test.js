import { describe, it, expect } from '../harness.js';
import {
  bytesToBase64,
  base64ToBytes,
  encodeText,
  decodeText,
  looksLikeBase64,
  hexDump,
  bytesToHex,
  base64FromDataUrl,
} from '../../src/lib/base64.js';

const bytes = (...values) => new Uint8Array(values);

describe('base64/encode', () => {
  it('matches the RFC 4648 test vectors', () => {
    expect(encodeText('')).toBe('');
    expect(encodeText('f')).toBe('Zg==');
    expect(encodeText('fo')).toBe('Zm8=');
    expect(encodeText('foo')).toBe('Zm9v');
    expect(encodeText('foob')).toBe('Zm9vYg==');
    expect(encodeText('fooba')).toBe('Zm9vYmE=');
    expect(encodeText('foobar')).toBe('Zm9vYmFy');
  });

  it('encodes UTF-8 rather than code units', () => {
    expect(encodeText('hello world')).toBe('aGVsbG8gd29ybGQ=');
    expect(encodeText('🎉')).toBe('8J+OiQ==');
    expect(encodeText('Grüße')).toBe('R3LDvMOfZQ==');
  });

  it('supports the url-safe alphabet and unpadded output', () => {
    const raw = bytes(0xfb, 0xff, 0xbe);
    expect(bytesToBase64(raw)).toBe('+/++');
    expect(bytesToBase64(raw, { urlSafe: true })).toBe('-_--');
    expect(bytesToBase64(bytes(1), { padding: false })).toBe('AQ');
    expect(bytesToBase64(bytes(1))).toBe('AQ==');
  });

  it('wraps at a column when asked (MIME style)', () => {
    const wrapped = bytesToBase64(new Uint8Array(60), { wrap: 16 });
    expect(wrapped.split('\n')[0]).toHaveLength(16);
    expect(wrapped.split('\n').length).toBeGreaterThan(4);
  });
});

describe('base64/decode', () => {
  it('decodes back to the original text', () => {
    expect(/** @type {any} */ (decodeText('aGVsbG8gd29ybGQ=')).value).toBe('hello world');
    expect(/** @type {any} */ (decodeText('8J+OiQ==')).value).toBe('🎉');
  });

  it('accepts url-safe input and missing padding', () => {
    expect(/** @type {any} */ (decodeText('-_--')).ok).toBe(true);
    expect(/** @type {any} */ (decodeText('Zm9vYmFy')).value).toBe('foobar');
    expect(/** @type {any} */ (decodeText('Zm9vYg')).value).toBe('foob');
  });

  it('ignores whitespace and line breaks', () => {
    expect(/** @type {any} */ (decodeText('aGVs bG8g\nd29y bGQ=')).value).toBe('hello world');
  });

  it('rejects characters outside the alphabet', () => {
    const result = base64ToBytes('aGVsbG8h!!');
    expect(result.ok).toBe(false);
    expect(/** @type {any} */ (result).error).toMatch('not a valid Base64 character');
    expect(/** @type {any} */ (result).position).toBe(8);
  });

  it('rejects impossible lengths and misplaced padding', () => {
    expect(base64ToBytes('a').ok).toBe(false);
    expect(/** @type {any} */ (base64ToBytes('a')).error).toMatch('Invalid length');
    expect(base64ToBytes('ab=c').ok).toBe(false);
    expect(base64ToBytes('ab===').ok).toBe(false);
  });

  it('flags payloads that are not valid UTF-8 but still returns the bytes', () => {
    const result = decodeText(bytesToBase64(bytes(0xff, 0xfe, 0x00, 0x01)));
    expect(result.ok).toBe(true);
    expect(/** @type {any} */ (result).binary).toBe(true);
    expect(/** @type {any} */ (result).bytes).toEqual(bytes(0xff, 0xfe, 0x00, 0x01));
  });

  it('round trips arbitrary binary data', () => {
    const random = new Uint8Array(1024);
    for (let i = 0; i < random.length; i += 1) random[i] = (i * 37 + 11) % 256;
    const decoded = base64ToBytes(bytesToBase64(random));
    expect(/** @type {any} */ (decoded).bytes).toEqual(random);
  });

  it('round trips every byte length from 0 to 32', () => {
    for (let length = 0; length <= 32; length += 1) {
      const data = new Uint8Array(length).map((_, i) => (i * 7) % 256);
      const decoded = base64ToBytes(bytesToBase64(data));
      expect(/** @type {any} */ (decoded).bytes).toEqual(data);
    }
  });
});

describe('base64/helpers', () => {
  it('detects likely base64 input', () => {
    expect(looksLikeBase64('aGVsbG8gd29ybGQ=')).toBe(true);
    expect(looksLikeBase64('hello world')).toBe(false);
    expect(looksLikeBase64('short')).toBe(false);
  });

  it('renders a hex dump with an ascii column', () => {
    const dump = hexDump(new TextEncoder().encode('hello'));
    expect(dump).toMatch('00000000');
    expect(dump).toMatch('68 65 6c 6c 6f');
    expect(dump).toMatch('|hello|');
  });

  it('converts bytes to hex', () => {
    expect(bytesToHex(bytes(0, 15, 255))).toBe('000fff');
  });

  it('extracts the payload from a data url', () => {
    expect(base64FromDataUrl('data:image/png;base64,AAAA')).toBe('AAAA');
    expect(base64FromDataUrl('not a data url')).toBeNull();
  });
});
