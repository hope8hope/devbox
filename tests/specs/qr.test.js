import { describe, it, expect } from '../harness.js';
import {
  encodeQr,
  toSvg,
  toAscii,
  detectMode,
  charCountBits,
  numDataCodewords,
  rawDataModules,
  alignmentPatternPositions,
  ECC_LEVELS,
} from '../../src/lib/qr.js';

const value = (result) => {
  if (!result.ok) throw new Error(`encode failed: ${result.error}`);
  return result.value;
};

describe('qr/tables', () => {
  it('reproduces the total codeword count for known versions', () => {
    // From ISO/IEC 18004 table 1.
    const expected = { 1: 26, 2: 44, 3: 70, 4: 100, 7: 196, 10: 346, 20: 1085, 40: 3706 };
    for (const [version, total] of Object.entries(expected)) {
      expect(Math.floor(rawDataModules(Number(version)) / 8)).toBe(total);
    }
  });

  it('reproduces the published data capacity of every version and level', () => {
    // ISO/IEC 18004 table 7: data codewords per symbol, columns L, M, Q, H.
    // A single wrong entry here silently produces codes no scanner can read,
    // which is exactly the bug this table was added to catch.
    const CAPACITY = [
      [19, 16, 13, 9], [34, 28, 22, 16], [55, 44, 34, 26], [80, 64, 48, 36],
      [108, 86, 62, 46], [136, 108, 76, 60], [156, 124, 88, 66], [194, 154, 110, 86],
      [232, 182, 132, 100], [274, 216, 154, 122], [324, 254, 180, 140], [370, 290, 206, 158],
      [428, 334, 244, 180], [461, 365, 261, 197], [523, 415, 295, 223], [589, 453, 325, 253],
      [647, 507, 367, 283], [721, 563, 397, 313], [795, 627, 445, 341], [861, 669, 485, 385],
      [932, 714, 512, 406], [1006, 782, 568, 442], [1094, 860, 614, 464], [1174, 914, 664, 514],
      [1276, 1000, 718, 538], [1370, 1062, 754, 596], [1468, 1128, 808, 628], [1531, 1193, 871, 661],
      [1631, 1267, 911, 701], [1735, 1373, 985, 745], [1843, 1455, 1033, 793], [1955, 1541, 1115, 845],
      [2071, 1631, 1171, 901], [2191, 1725, 1231, 961], [2306, 1812, 1286, 986], [2434, 1914, 1354, 1054],
      [2566, 1992, 1426, 1096], [2702, 2102, 1502, 1142], [2812, 2216, 1582, 1222], [2956, 2334, 1666, 1276],
    ];
    const levels = /** @type {const} */ (['L', 'M', 'Q', 'H']);
    CAPACITY.forEach((row, index) => {
      const version = index + 1;
      levels.forEach((level, column) => {
        const actual = numDataCodewords(version, level);
        if (actual !== row[column]) {
          throw new Error(`version ${version}-${level}: expected ${row[column]} data codewords, got ${actual}`);
        }
      });
    });
    expect(numDataCodewords(1, 'L')).toBe(19);
  });

  it('reproduces the published alignment pattern positions', () => {
    expect(alignmentPatternPositions(1)).toEqual([]);
    expect(alignmentPatternPositions(2)).toEqual([6, 18]);
    expect(alignmentPatternPositions(7)).toEqual([6, 22, 38]);
    expect(alignmentPatternPositions(10)).toEqual([6, 28, 50]);
    expect(alignmentPatternPositions(32)).toEqual([6, 34, 60, 86, 112, 138]);
  });

  it('uses the right character count indicator widths', () => {
    expect(charCountBits('numeric', 1)).toBe(10);
    expect(charCountBits('numeric', 27)).toBe(14);
    expect(charCountBits('alphanumeric', 10)).toBe(11);
    expect(charCountBits('byte', 1)).toBe(8);
    expect(charCountBits('byte', 10)).toBe(16);
  });
});

describe('qr/mode selection', () => {
  it('picks the densest mode that fits the data', () => {
    expect(detectMode('12345')).toBe('numeric');
    expect(detectMode('HELLO WORLD')).toBe('alphanumeric');
    expect(detectMode('Hello world')).toBe('byte');
    expect(detectMode('https://example.com')).toBe('byte');
    expect(detectMode('ABC$%*+-./:')).toBe('alphanumeric');
  });

  it('upgrades the mode when the requested one cannot hold the text', () => {
    expect(value(encodeQr('lower case', { mode: 'numeric' })).mode).toBe('byte');
  });
});

describe('qr/capacity', () => {
  // The character capacities below are the published maximums per version and
  // level; they exercise the ECC tables, the mode headers and version picking.
  it('matches the published byte capacities', () => {
    expect(value(encodeQr('a'.repeat(17), { ecc: 'L' })).version).toBe(1);
    expect(value(encodeQr('a'.repeat(18), { ecc: 'L' })).version).toBe(2);
    expect(value(encodeQr('a'.repeat(14), { ecc: 'M' })).version).toBe(1);
    expect(value(encodeQr('a'.repeat(15), { ecc: 'M' })).version).toBe(2);
    expect(value(encodeQr('a'.repeat(11), { ecc: 'Q' })).version).toBe(1);
    expect(value(encodeQr('a'.repeat(7), { ecc: 'H' })).version).toBe(1);
    expect(value(encodeQr('a'.repeat(8), { ecc: 'H' })).version).toBe(2);
  });

  it('matches the published numeric and alphanumeric capacities', () => {
    expect(value(encodeQr('1'.repeat(41), { ecc: 'L' })).version).toBe(1);
    expect(value(encodeQr('1'.repeat(42), { ecc: 'L' })).version).toBe(2);
    expect(value(encodeQr('A'.repeat(25), { ecc: 'L' })).version).toBe(1);
    expect(value(encodeQr('A'.repeat(26), { ecc: 'L' })).version).toBe(2);
  });

  it('reaches version 40 and refuses anything larger', () => {
    const max = value(encodeQr('a'.repeat(2953), { ecc: 'L' }));
    expect(max.version).toBe(40);
    expect(max.size).toBe(177);
    const tooBig = encodeQr('a'.repeat(2954), { ecc: 'L' });
    expect(tooBig.ok).toBe(false);
    expect(/** @type {any} */ (tooBig).error).toMatch('Too much data');
  });

  it('respects a minimum version', () => {
    expect(value(encodeQr('hi', { minVersion: 5 })).version).toBe(5);
  });

  it('reports how much of the symbol the payload actually uses', () => {
    // usedBits excludes the terminator and pad bytes, so a short string in a
    // large symbol must not read as "full".
    const roomy = value(encodeQr('hi', { minVersion: 10, ecc: 'L' }));
    expect(roomy.usedBits).toBe(4 + 16 + 2 * 8); // mode + 16-bit count at v10 + 2 bytes
    expect(roomy.usedBits / roomy.capacityBits).toBeLessThan(0.05);
    expect(roomy.dataCodewords).toBe(roomy.capacityCodewords); // padded to full

    const tight = value(encodeQr('a'.repeat(17), { ecc: 'L' }));
    expect(tight.version).toBe(1);
    expect(tight.usedBits).toBe(4 + 8 + 17 * 8);
    expect(tight.usedBits / tight.capacityBits).toBeGreaterThan(0.9);
  });

  it('needs some input', () => {
    expect(encodeQr('').ok).toBe(false);
  });
});

describe('qr/matrix', () => {
  const qr = value(encodeQr('https://example.com/devbox', { ecc: 'M' }));

  it('is square with the size implied by its version', () => {
    expect(qr.size).toBe(qr.version * 4 + 17);
    expect(qr.modules).toHaveLength(qr.size);
    for (const row of qr.modules) expect(row).toHaveLength(qr.size);
  });

  it('draws the three finder patterns', () => {
    const corners = [
      [0, 0],
      [0, qr.size - 7],
      [qr.size - 7, 0],
    ];
    for (const [top, left] of corners) {
      for (let y = 0; y < 7; y += 1) {
        for (let x = 0; x < 7; x += 1) {
          const ring = Math.max(Math.abs(x - 3), Math.abs(y - 3));
          expect(qr.modules[top + y][left + x]).toBe(ring === 2 ? 0 : 1);
        }
      }
    }
  });

  it('draws the separators around the finders', () => {
    for (let i = 0; i < 8; i += 1) {
      expect(qr.modules[7][i]).toBe(0);
      expect(qr.modules[i][7]).toBe(0);
    }
  });

  it('draws alternating timing patterns', () => {
    for (let i = 8; i < qr.size - 8; i += 1) {
      expect(qr.modules[6][i]).toBe(i % 2 === 0 ? 1 : 0);
      expect(qr.modules[i][6]).toBe(i % 2 === 0 ? 1 : 0);
    }
  });

  it('sets the always-dark module', () => {
    expect(qr.modules[qr.size - 8][8]).toBe(1);
  });

  it('writes format information that decodes back to the level and mask', () => {
    // Read the copy that runs down column 8 / across row 8.
    let bits = 0;
    const read = (x, y) => qr.modules[y][x];
    for (let i = 0; i <= 5; i += 1) bits |= read(8, i) << i;
    bits |= read(8, 7) << 6;
    bits |= read(8, 8) << 7;
    bits |= read(7, 8) << 8;
    for (let i = 9; i < 15; i += 1) bits |= read(14 - i, 8) << i;

    const unmasked = bits ^ 0x5412;
    const data = unmasked >> 10;
    // Verify the BCH(15,5) check bits as well.
    let rem = data;
    for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    expect(((data << 10) | rem) & 0x7fff).toBe(unmasked & 0x7fff);
    expect(data >> 3).toBe(ECC_LEVELS[qr.ecc].formatBits);
    expect(data & 7).toBe(qr.mask);
  });

  it('duplicates the format information in the second copy', () => {
    for (let i = 0; i < 8; i += 1) {
      const first = i <= 5 ? qr.modules[i][8] : i === 6 ? qr.modules[7][8] : qr.modules[8][8];
      expect(qr.modules[8][qr.size - 1 - i]).toBe(first);
    }
  });

  it('encodes version information for version 7 and above', () => {
    const big = value(encodeQr('x'.repeat(200), { ecc: 'M' }));
    expect(big.version).toBeGreaterThanOrEqual(7);
    let bits = 0;
    for (let i = 0; i < 18; i += 1) {
      bits |= big.modules[Math.floor(i / 3)][big.size - 11 + (i % 3)] << i;
    }
    expect(bits >> 12).toBe(big.version);
    let rem = big.version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    expect(bits & 0xfff).toBe(rem & 0xfff);
  });

  it('chooses a mask by penalty score', () => {
    expect(qr.mask).toBeGreaterThanOrEqual(0);
    expect(qr.mask).toBeLessThanOrEqual(7);
    expect(qr.penalty).toBeGreaterThan(0);
    const forced = value(encodeQr('https://example.com/devbox', { ecc: 'M', mask: 3 }));
    expect(forced.mask).toBe(3);
  });

  it('is deterministic', () => {
    const again = value(encodeQr('https://example.com/devbox', { ecc: 'M' }));
    expect(again.mask).toBe(qr.mask);
    expect(again.modules.map((row) => Array.from(row).join(''))).toEqual(
      qr.modules.map((row) => Array.from(row).join('')),
    );
  });

  it('fills every data module (no unwritten holes)', () => {
    const total = qr.size * qr.size;
    let dark = 0;
    for (const row of qr.modules) for (const module of row) dark += module;
    expect(dark).toBeGreaterThan(total * 0.3);
    expect(dark).toBeLessThan(total * 0.7);
  });
});

describe('qr/render', () => {
  const qr = value(encodeQr('DEVBOX', { ecc: 'H' }));

  it('renders svg with a quiet zone', () => {
    const svg = toSvg(qr, { scale: 4, margin: 4 });
    const dimension = qr.size + 8;
    expect(svg).toMatch(`viewBox="0 0 ${dimension} ${dimension}"`);
    expect(svg).toMatch(`width="${dimension * 4}"`);
    expect(svg).toMatch('<path d="M');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
  });

  it('escapes the title', () => {
    expect(toSvg(qr, { title: '<script>' })).toMatch('<title>script</title>');
  });

  it('renders ascii art of the right shape', () => {
    const ascii = toAscii(qr, { margin: 1 });
    const lines = ascii.split('\n');
    expect(lines).toHaveLength(qr.size + 2);
    expect(lines[0].trim()).toBe('');
  });
});
