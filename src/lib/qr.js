/**
 * QR Code generation (ISO/IEC 18004), written from scratch.
 *
 * Supports numeric, alphanumeric and byte (UTF-8) modes, versions 1 to 40, all
 * four error correction levels, Reed-Solomon error correction, automatic mask
 * selection by penalty score, and SVG output.
 *
 * There is no encoder dependency and no network round trip: your data never
 * leaves the page.
 *
 * @module lib/qr
 */

/** Error correction levels with their format-info bit patterns. */
export const ECC_LEVELS = {
  L: { id: 'L', ordinal: 0, formatBits: 1, recovery: '~7%', label: 'Low' },
  M: { id: 'M', ordinal: 1, formatBits: 0, recovery: '~15%', label: 'Medium' },
  Q: { id: 'Q', ordinal: 2, formatBits: 3, recovery: '~25%', label: 'Quartile' },
  H: { id: 'H', ordinal: 3, formatBits: 2, recovery: '~30%', label: 'High' },
};

/** Characters encodable in alphanumeric mode, index = value. */
const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

/** ECC codewords per block, indexed [eccOrdinal][version]. */
const ECC_CODEWORDS_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
];

/** Number of error correction blocks, indexed [eccOrdinal][version]. */
const NUM_ECC_BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

const PENALTY_N1 = 3;
const PENALTY_N2 = 3;
const PENALTY_N3 = 40;
const PENALTY_N4 = 10;

export const MIN_VERSION = 1;
export const MAX_VERSION = 40;

/**
 * Total number of data + ECC modules for a version, before function patterns.
 * @param {number} version
 * @returns {number}
 */
export function rawDataModules(version) {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

/**
 * Codewords available for data (total minus error correction).
 * @param {number} version
 * @param {keyof typeof ECC_LEVELS} ecc
 * @returns {number}
 */
export function numDataCodewords(version, ecc) {
  const ordinal = ECC_LEVELS[ecc].ordinal;
  return (
    Math.floor(rawDataModules(version) / 8) -
    ECC_CODEWORDS_PER_BLOCK[ordinal][version] * NUM_ECC_BLOCKS[ordinal][version]
  );
}

/**
 * Centre coordinates of the alignment patterns for a version.
 * @param {number} version
 * @returns {number[]}
 */
export function alignmentPatternPositions(version) {
  if (version === 1) return [];
  const numAlign = Math.floor(version / 7) + 2;
  const size = version * 4 + 17;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
  const result = [6];
  for (let pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
  return result;
}

/** @typedef {'numeric'|'alphanumeric'|'byte'} QrMode */

/**
 * Pick the densest mode that can represent the text.
 * @param {string} text
 * @returns {QrMode}
 */
export function detectMode(text) {
  if (/^[0-9]*$/.test(text)) return 'numeric';
  if ([...text].every((char) => ALPHANUMERIC.includes(char))) return 'alphanumeric';
  return 'byte';
}

/**
 * Bits used by the character count indicator for a mode/version pair.
 * @param {QrMode} mode
 * @param {number} version
 * @returns {number}
 */
export function charCountBits(mode, version) {
  const tier = version <= 9 ? 0 : version <= 26 ? 1 : 2;
  if (mode === 'numeric') return [10, 12, 14][tier];
  if (mode === 'alphanumeric') return [9, 11, 13][tier];
  return [8, 16, 16][tier];
}

const MODE_INDICATOR = { numeric: 1, alphanumeric: 2, byte: 4 };

/** Simple MSB-first bit buffer. */
class BitBuffer {
  constructor() {
    /** @type {number[]} */
    this.bits = [];
  }

  /** @param {number} value @param {number} length */
  push(value, length) {
    for (let i = length - 1; i >= 0; i -= 1) this.bits.push((value >>> i) & 1);
  }

  get length() {
    return this.bits.length;
  }
}

/**
 * Encode the payload (without mode/count headers) and report its bit length.
 * @param {string} text
 * @param {QrMode} mode
 * @returns {{ bits: BitBuffer, count: number }}
 */
function encodeSegment(text, mode) {
  const bits = new BitBuffer();
  if (mode === 'numeric') {
    for (let i = 0; i < text.length; i += 3) {
      const chunk = text.slice(i, i + 3);
      bits.push(Number(chunk), chunk.length * 3 + 1);
    }
    return { bits, count: text.length };
  }
  if (mode === 'alphanumeric') {
    for (let i = 0; i < text.length; i += 2) {
      if (i + 1 < text.length) {
        bits.push(ALPHANUMERIC.indexOf(text[i]) * 45 + ALPHANUMERIC.indexOf(text[i + 1]), 11);
      } else {
        bits.push(ALPHANUMERIC.indexOf(text[i]), 6);
      }
    }
    return { bits, count: text.length };
  }
  const bytes = new TextEncoder().encode(text);
  for (const byte of bytes) bits.push(byte, 8);
  return { bits, count: bytes.length };
}

/* ------------------------------------------------------------------ *
 * Reed-Solomon over GF(2^8) with the QR primitive polynomial 0x11D.
 * ------------------------------------------------------------------ */

/**
 * @param {number} x
 * @param {number} y
 * @returns {number}
 */
function gfMultiply(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/**
 * Generator polynomial coefficients for `degree` ECC codewords.
 * @param {number} degree
 * @returns {Uint8Array}
 */
function rsDivisor(degree) {
  const result = new Uint8Array(degree);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = gfMultiply(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

/**
 * @param {Uint8Array} data
 * @param {Uint8Array} divisor
 * @returns {Uint8Array}
 */
function rsRemainder(data, divisor) {
  const result = new Uint8Array(divisor.length);
  for (const byte of data) {
    const factor = byte ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let i = 0; i < divisor.length; i += 1) {
      result[i] ^= gfMultiply(divisor[i], factor);
    }
  }
  return result;
}

/**
 * Split data codewords into blocks, add ECC, and interleave.
 * @param {Uint8Array} data
 * @param {number} version
 * @param {keyof typeof ECC_LEVELS} ecc
 * @returns {Uint8Array}
 */
function addEccAndInterleave(data, version, ecc) {
  const ordinal = ECC_LEVELS[ecc].ordinal;
  const numBlocks = NUM_ECC_BLOCKS[ordinal][version];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[ordinal][version];
  const rawCodewords = Math.floor(rawDataModules(version) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);

  /** @type {Uint8Array[]} */
  const blocks = [];
  const divisor = rsDivisor(blockEccLen);
  for (let i = 0, k = 0; i < numBlocks; i += 1) {
    const isShort = i < numShortBlocks;
    const dataLen = shortBlockLen - blockEccLen + (isShort ? 0 : 1);
    const dat = data.subarray(k, k + dataLen);
    k += dataLen;
    // Every block is stored at the same length; short blocks leave a hole where
    // their missing data codeword would be, so ECC bytes line up column-wise.
    const block = new Uint8Array(shortBlockLen + 1);
    block.set(dat, 0);
    block.set(rsRemainder(dat, divisor), isShort ? dat.length + 1 : dat.length);
    blocks.push(block);
  }

  const result = new Uint8Array(rawCodewords);
  let index = 0;
  for (let i = 0; i < blocks[0].length; i += 1) {
    for (let j = 0; j < blocks.length; j += 1) {
      // The last data codeword of short blocks is skipped (they are one shorter).
      if (i !== shortBlockLen - blockEccLen || j >= numShortBlocks) {
        result[index] = blocks[j][i];
        index += 1;
      }
    }
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * Matrix construction
 * ------------------------------------------------------------------ */

class QrMatrix {
  /**
   * @param {number} version
   * @param {keyof typeof ECC_LEVELS} ecc
   */
  constructor(version, ecc) {
    this.version = version;
    this.ecc = ecc;
    this.size = version * 4 + 17;
    /** @type {Uint8Array[]} */
    this.modules = Array.from({ length: this.size }, () => new Uint8Array(this.size));
    /** @type {Uint8Array[]} */
    this.isFunction = Array.from({ length: this.size }, () => new Uint8Array(this.size));
  }

  /** @param {number} x @param {number} y @param {boolean|number} dark */
  setFunction(x, y, dark) {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return;
    this.modules[y][x] = dark ? 1 : 0;
    this.isFunction[y][x] = 1;
  }

  drawFunctionPatterns() {
    for (let i = 0; i < this.size; i += 1) {
      this.setFunction(6, i, i % 2 === 0);
      this.setFunction(i, 6, i % 2 === 0);
    }
    this.drawFinder(3, 3);
    this.drawFinder(this.size - 4, 3);
    this.drawFinder(3, this.size - 4);

    const positions = alignmentPatternPositions(this.version);
    const last = positions.length - 1;
    for (let i = 0; i <= last; i += 1) {
      for (let j = 0; j <= last; j += 1) {
        const corner = (i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0);
        if (!corner) this.drawAlignment(positions[i], positions[j]);
      }
    }
    this.drawFormatBits(0);
    this.drawVersionBits();
  }

  /** @param {number} x @param {number} y */
  drawFinder(x, y) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        this.setFunction(x + dx, y + dy, distance !== 2 && distance !== 4);
      }
    }
  }

  /** @param {number} x @param {number} y */
  drawAlignment(x, y) {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        this.setFunction(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  /** @param {number} mask */
  drawFormatBits(mask) {
    const data = (ECC_LEVELS[this.ecc].formatBits << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i) => ((bits >>> i) & 1) !== 0;

    for (let i = 0; i <= 5; i += 1) this.setFunction(8, i, bit(i));
    this.setFunction(8, 7, bit(6));
    this.setFunction(8, 8, bit(7));
    this.setFunction(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) this.setFunction(14 - i, 8, bit(i));

    for (let i = 0; i < 8; i += 1) this.setFunction(this.size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) this.setFunction(8, this.size - 15 + i, bit(i));
    this.setFunction(8, this.size - 8, true); // always dark
  }

  drawVersionBits() {
    if (this.version < 7) return;
    let rem = this.version;
    for (let i = 0; i < 12; i += 1) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (this.version << 12) | rem;
    for (let i = 0; i < 18; i += 1) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = this.size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      this.setFunction(a, b, bit);
      this.setFunction(b, a, bit);
    }
  }

  /** @param {Uint8Array} codewords */
  drawCodewords(codewords) {
    let i = 0;
    for (let right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < this.size; vert += 1) {
        for (let j = 0; j < 2; j += 1) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? this.size - 1 - vert : vert;
          if (!this.isFunction[y][x] && i < codewords.length * 8) {
            this.modules[y][x] = (codewords[i >>> 3] >>> (7 - (i & 7))) & 1;
            i += 1;
          }
        }
      }
    }
  }

  /** @param {number} mask */
  applyMask(mask) {
    for (let y = 0; y < this.size; y += 1) {
      for (let x = 0; x < this.size; x += 1) {
        if (this.isFunction[y][x]) continue;
        let invert;
        switch (mask) {
          case 0: invert = (x + y) % 2 === 0; break;
          case 1: invert = y % 2 === 0; break;
          case 2: invert = x % 3 === 0; break;
          case 3: invert = (x + y) % 3 === 0; break;
          case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
          case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
          case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          default: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        }
        if (invert) this.modules[y][x] ^= 1;
      }
    }
  }

  /**
   * Penalty score used to pick the least ugly (most scannable) mask.
   * @returns {number}
   */
  penaltyScore() {
    let score = 0;
    const size = this.size;

    // Rule 1: runs of five or more same-coloured modules in a row or column.
    for (let y = 0; y < size; y += 1) {
      let runColor = this.modules[y][0];
      let runLength = 1;
      for (let x = 1; x < size; x += 1) {
        if (this.modules[y][x] === runColor) {
          runLength += 1;
          if (runLength === 5) score += PENALTY_N1;
          else if (runLength > 5) score += 1;
        } else {
          runColor = this.modules[y][x];
          runLength = 1;
        }
      }
    }
    for (let x = 0; x < size; x += 1) {
      let runColor = this.modules[0][x];
      let runLength = 1;
      for (let y = 1; y < size; y += 1) {
        if (this.modules[y][x] === runColor) {
          runLength += 1;
          if (runLength === 5) score += PENALTY_N1;
          else if (runLength > 5) score += 1;
        } else {
          runColor = this.modules[y][x];
          runLength = 1;
        }
      }
    }

    // Rule 2: 2x2 blocks of one colour.
    for (let y = 0; y < size - 1; y += 1) {
      for (let x = 0; x < size - 1; x += 1) {
        const color = this.modules[y][x];
        if (
          color === this.modules[y][x + 1] &&
          color === this.modules[y + 1][x] &&
          color === this.modules[y + 1][x + 1]
        ) {
          score += PENALTY_N2;
        }
      }
    }

    // Rule 3: finder-like 1:1:3:1:1 patterns with four light modules beside them.
    const patternA = '10111010000';
    const patternB = '00001011101';
    const countPattern = (line) => {
      let found = 0;
      for (let i = 0; i + 11 <= line.length; i += 1) {
        const slice = line.slice(i, i + 11);
        if (slice === patternA || slice === patternB) found += 1;
      }
      return found;
    };
    for (let y = 0; y < size; y += 1) {
      let row = '';
      for (let x = 0; x < size; x += 1) row += this.modules[y][x];
      score += countPattern(row) * PENALTY_N3;
    }
    for (let x = 0; x < size; x += 1) {
      let column = '';
      for (let y = 0; y < size; y += 1) column += this.modules[y][x];
      score += countPattern(column) * PENALTY_N3;
    }

    // Rule 4: overall balance of dark and light modules.
    let dark = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) dark += this.modules[y][x];
    }
    const total = size * size;
    const percent = (dark * 100) / total;
    score += Math.floor(Math.abs(percent - 50) / 5) * PENALTY_N4;
    return score;
  }
}

/**
 * @typedef {object} QrCode
 * @property {number} version
 * @property {number} size
 * @property {string} ecc
 * @property {QrMode} mode
 * @property {number} mask
 * @property {number} penalty
 * @property {Uint8Array[]} modules  `modules[y][x]` is 1 when dark.
 * @property {number} dataCodewords     Codewords written, including padding.
 * @property {number} capacityCodewords Codewords this version/level can hold.
 * @property {number} usedBits          Bits the payload actually needs (no padding).
 * @property {number} capacityBits
 */

/**
 * @typedef {{ ok: true, value: QrCode }} QrOk
 * @typedef {{ ok: false, error: string }} QrFail
 */

/**
 * Encode text as a QR code.
 *
 * @param {string} text
 * @param {{ ecc?: 'L'|'M'|'Q'|'H', minVersion?: number, maxVersion?: number, mask?: number, mode?: QrMode }} [options]
 * @returns {QrOk | QrFail}
 */
export function encodeQr(text, options = {}) {
  const source = String(text ?? '');
  if (source === '') return { ok: false, error: 'Enter some text or a URL to encode' };
  const ecc = ECC_LEVELS[options.ecc || 'M'] ? options.ecc || 'M' : 'M';
  const minVersion = clamp(options.minVersion || MIN_VERSION, MIN_VERSION, MAX_VERSION);
  const maxVersion = clamp(options.maxVersion || MAX_VERSION, minVersion, MAX_VERSION);

  let mode = options.mode || detectMode(source);
  if (mode !== 'byte') {
    // Fall back when the requested mode cannot represent the text.
    const detected = detectMode(source);
    const rank = { numeric: 0, alphanumeric: 1, byte: 2 };
    if (rank[detected] > rank[mode]) mode = detected;
  }

  const segment = encodeSegment(source, mode);
  let version = 0;
  let capacityBits = 0;
  for (let candidate = minVersion; candidate <= maxVersion; candidate += 1) {
    capacityBits = numDataCodewords(candidate, ecc) * 8;
    const needed = 4 + charCountBits(mode, candidate) + segment.bits.length;
    if (needed <= capacityBits) {
      version = candidate;
      break;
    }
  }
  if (version === 0) {
    const limit = numDataCodewords(maxVersion, ecc) * 8 - 4 - charCountBits(mode, maxVersion);
    return {
      ok: false,
      error:
        `Too much data: ${Math.ceil(segment.bits.length / 8)} bytes needs more than a version ` +
        `${maxVersion} code at level ${ecc} can hold (${Math.floor(limit / 8)} bytes). ` +
        'Try a lower error correction level or shorter text.',
    };
  }

  // Header + payload + terminator + byte alignment + pad bytes.
  const buffer = new BitBuffer();
  buffer.push(MODE_INDICATOR[mode], 4);
  buffer.push(segment.count, charCountBits(mode, version));
  for (const bit of segment.bits.bits) buffer.bits.push(bit);
  const usedBits = buffer.length;
  const dataCapacity = numDataCodewords(version, ecc) * 8;
  buffer.push(0, Math.min(4, dataCapacity - buffer.length));
  buffer.push(0, (8 - (buffer.length % 8)) % 8);
  for (let pad = 0xec; buffer.length < dataCapacity; pad ^= 0xec ^ 0x11) buffer.push(pad, 8);

  const dataCodewords = new Uint8Array(buffer.length / 8);
  buffer.bits.forEach((bit, i) => {
    dataCodewords[i >>> 3] |= bit << (7 - (i & 7));
  });

  const codewords = addEccAndInterleave(dataCodewords, version, ecc);

  const matrix = new QrMatrix(version, ecc);
  matrix.drawFunctionPatterns();
  matrix.drawCodewords(codewords);

  let bestMask = options.mask === undefined || options.mask < 0 ? -1 : clamp(options.mask, 0, 7);
  let bestPenalty = Infinity;
  if (bestMask === -1) {
    for (let mask = 0; mask < 8; mask += 1) {
      matrix.applyMask(mask);
      matrix.drawFormatBits(mask);
      const penalty = matrix.penaltyScore();
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = mask;
      }
      matrix.applyMask(mask); // undo
    }
  }
  matrix.applyMask(bestMask);
  matrix.drawFormatBits(bestMask);
  if (bestPenalty === Infinity) bestPenalty = matrix.penaltyScore();

  return {
    ok: true,
    value: {
      version,
      size: matrix.size,
      ecc,
      mode,
      mask: bestMask,
      penalty: bestPenalty,
      modules: matrix.modules,
      dataCodewords: dataCodewords.length,
      capacityCodewords: numDataCodewords(version, ecc),
      usedBits,
      capacityBits: dataCapacity,
    },
  };
}

/**
 * @typedef {object} SvgOptions
 * @property {number} [scale]   Pixels per module. Default 8.
 * @property {number} [margin]  Quiet zone in modules. Default 4 (the spec minimum).
 * @property {string} [dark]
 * @property {string} [light]
 * @property {string} [title]
 */

/**
 * Render a QR code as a standalone SVG document.
 * @param {QrCode} qr
 * @param {SvgOptions} [options]
 * @returns {string}
 */
export function toSvg(qr, options = {}) {
  const scale = Math.max(1, options.scale || 8);
  const margin = Math.max(0, options.margin === undefined ? 4 : options.margin);
  const dark = options.dark || '#000000';
  const light = options.light || '#ffffff';
  const dimension = qr.size + margin * 2;
  const parts = [];
  for (let y = 0; y < qr.size; y += 1) {
    for (let x = 0; x < qr.size; x += 1) {
      if (qr.modules[y][x]) parts.push(`M${x + margin} ${y + margin}h1v1h-1z`);
    }
  }
  const title = options.title ? `<title>${options.title.replace(/[<>&]/g, '')}</title>` : '';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" viewBox="0 0 ${dimension} ${dimension}"`,
    ` width="${dimension * scale}" height="${dimension * scale}" shape-rendering="crispEdges">`,
    title,
    `<rect width="100%" height="100%" fill="${light}"/>`,
    `<path d="${parts.join('')}" fill="${dark}"/>`,
    '</svg>',
  ].join('');
}

/**
 * Render as ASCII art, handy in terminals and tests.
 * @param {QrCode} qr
 * @param {{ margin?: number }} [options]
 * @returns {string}
 */
export function toAscii(qr, options = {}) {
  const margin = options.margin === undefined ? 2 : options.margin;
  const lines = [];
  const width = qr.size + margin * 2;
  const blank = ' '.repeat(width * 2);
  for (let i = 0; i < margin; i += 1) lines.push(blank);
  for (let y = 0; y < qr.size; y += 1) {
    let line = ' '.repeat(margin * 2);
    for (let x = 0; x < qr.size; x += 1) line += qr.modules[y][x] ? '██' : '  ';
    lines.push(line + ' '.repeat(margin * 2));
  }
  for (let i = 0; i < margin; i += 1) lines.push(blank);
  return lines.join('\n');
}

/** @param {number} value @param {number} min @param {number} max */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
