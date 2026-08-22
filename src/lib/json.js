/**
 * Strict JSON parsing, formatting and inspection.
 *
 * A hand written parser is used instead of `JSON.parse` so that syntax errors
 * carry an exact line/column/offset and a message that explains what a
 * developer should do about it. Engine error messages for `JSON.parse` differ
 * between V8, JavaScriptCore and SpiderMonkey, which makes them impossible to
 * present (or test) consistently.
 *
 * Everything in this module is pure: no DOM, no globals, no I/O.
 *
 * @module lib/json
 */

/**
 * @typedef {object} JsonError
 * @property {string} message   Human readable explanation.
 * @property {number} position  Zero based character offset.
 * @property {number} line      One based line number.
 * @property {number} column    One based column number.
 * @property {string} [snippet] The offending source line.
 */

/**
 * @typedef {object} JsonParseOk
 * @property {true} ok
 * @property {unknown} value
 * @property {string[]} duplicateKeys Paths where a duplicate object key was seen.
 */

/**
 * @typedef {object} JsonParseFail
 * @property {false} ok
 * @property {JsonError} error
 */

/** Maximum nesting depth accepted before bailing out (protects the stack). */
export const MAX_DEPTH = 512;

const ESCAPES = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

class JsonSyntaxError extends Error {
  /** @param {string} message @param {number} position */
  constructor(message, position) {
    super(message);
    this.name = 'JsonSyntaxError';
    this.position = position;
  }
}

/**
 * Convert a character offset into a 1-based line/column pair.
 * @param {string} text
 * @param {number} position
 * @returns {{ line: number, column: number, snippet: string }}
 */
export function locate(text, position) {
  const clamped = Math.max(0, Math.min(position, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lineStart = i + 1;
    }
  }
  let lineEnd = text.indexOf('\n', lineStart);
  if (lineEnd === -1) lineEnd = text.length;
  return {
    line,
    column: clamped - lineStart + 1,
    snippet: text.slice(lineStart, lineEnd).replace(/\r$/, ''),
  };
}

class JsonParser {
  /** @param {string} text */
  constructor(text) {
    this.text = text;
    this.i = 0;
    this.depth = 0;
    /** @type {string[]} */
    this.duplicateKeys = [];
    /** @type {(string|number)[]} */
    this.path = [];
  }

  /** @param {string} message @param {number} [at] @returns {never} */
  fail(message, at = this.i) {
    throw new JsonSyntaxError(message, at);
  }

  peek() {
    return this.text[this.i];
  }

  atEnd() {
    return this.i >= this.text.length;
  }

  skipWhitespace() {
    while (this.i < this.text.length) {
      const c = this.text.charCodeAt(this.i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) {
        this.i += 1;
      } else if (c === 0x2f) {
        this.fail('Comments are not allowed in JSON');
      } else {
        return;
      }
    }
  }

  /** @returns {unknown} */
  parseValue() {
    this.skipWhitespace();
    if (this.atEnd()) this.fail('Unexpected end of input, expected a value');
    const c = this.peek();
    switch (c) {
      case '{':
        return this.parseObject();
      case '[':
        return this.parseArray();
      case '"':
        return this.parseString();
      case 't':
        return this.parseLiteral('true', true);
      case 'f':
        return this.parseLiteral('false', false);
      case 'n':
        return this.parseLiteral('null', null);
      case "'":
        return this.fail('JSON strings must use double quotes, not single quotes');
      default: {
        if (c === '-' || (c >= '0' && c <= '9')) return this.parseNumber();
        if (/[A-Za-z_$]/.test(c)) return this.parseUnexpectedWord();
        return this.fail(`Unexpected character "${c}"`);
      }
    }
  }

  /** @param {string} word @param {unknown} value */
  parseLiteral(word, value) {
    if (this.text.startsWith(word, this.i)) {
      this.i += word.length;
      return value;
    }
    return this.parseUnexpectedWord();
  }

  /** @returns {never} */
  parseUnexpectedWord() {
    const match = /^[A-Za-z_$][\w$]*/.exec(this.text.slice(this.i));
    const word = match ? match[0] : this.peek();
    const lower = word.toLowerCase();
    if (lower === 'true' || lower === 'false' || lower === 'null') {
      return this.fail(`JSON literals are lowercase, use "${lower}" instead of "${word}"`);
    }
    if (lower === 'nan' || lower === 'infinity' || lower === 'undefined') {
      return this.fail(`"${word}" is not a valid JSON value`);
    }
    return this.fail(`Unexpected token "${word}", strings and property names must be quoted`);
  }

  parseObject() {
    const start = this.i;
    this.i += 1;
    this.depth += 1;
    if (this.depth > MAX_DEPTH) this.fail(`Maximum nesting depth of ${MAX_DEPTH} exceeded`, start);
    /** @type {Record<string, unknown>} */
    const out = {};
    const seen = new Set();
    this.skipWhitespace();
    if (this.peek() === '}') {
      this.i += 1;
      this.depth -= 1;
      return out;
    }
    for (;;) {
      this.skipWhitespace();
      if (this.atEnd()) this.fail('Unexpected end of input, object is never closed', start);
      if (this.peek() === '}') this.fail('Trailing commas are not allowed in JSON');
      if (this.peek() !== '"') this.fail('Expected a property name wrapped in double quotes');
      const keyAt = this.i;
      const key = this.parseString();
      if (seen.has(key)) this.duplicateKeys.push(pathToString([...this.path, key]));
      seen.add(key);
      this.skipWhitespace();
      if (this.peek() !== ':') {
        this.fail(`Expected ":" after property name "${key}"`, this.atEnd() ? keyAt : this.i);
      }
      this.i += 1;
      this.path.push(key);
      out[key] = this.parseValue();
      this.path.pop();
      this.skipWhitespace();
      const next = this.peek();
      if (next === ',') {
        this.i += 1;
        continue;
      }
      if (next === '}') {
        this.i += 1;
        this.depth -= 1;
        return out;
      }
      if (this.atEnd()) this.fail('Unexpected end of input, object is never closed', start);
      this.fail(`Expected "," or "}" after property value, found "${next}"`);
    }
  }

  parseArray() {
    const start = this.i;
    this.i += 1;
    this.depth += 1;
    if (this.depth > MAX_DEPTH) this.fail(`Maximum nesting depth of ${MAX_DEPTH} exceeded`, start);
    /** @type {unknown[]} */
    const out = [];
    this.skipWhitespace();
    if (this.peek() === ']') {
      this.i += 1;
      this.depth -= 1;
      return out;
    }
    for (;;) {
      this.skipWhitespace();
      if (this.atEnd()) this.fail('Unexpected end of input, array is never closed', start);
      if (this.peek() === ']') this.fail('Trailing commas are not allowed in JSON');
      this.path.push(out.length);
      out.push(this.parseValue());
      this.path.pop();
      this.skipWhitespace();
      const next = this.peek();
      if (next === ',') {
        this.i += 1;
        continue;
      }
      if (next === ']') {
        this.i += 1;
        this.depth -= 1;
        return out;
      }
      if (this.atEnd()) this.fail('Unexpected end of input, array is never closed', start);
      this.fail(`Expected "," or "]" after array element, found "${next}"`);
    }
  }

  parseString() {
    const start = this.i;
    this.i += 1;
    let out = '';
    for (;;) {
      if (this.atEnd()) this.fail('Unexpected end of input, string is never closed', start);
      const c = this.text[this.i];
      const code = this.text.charCodeAt(this.i);
      if (c === '"') {
        this.i += 1;
        return out;
      }
      if (c === '\\') {
        this.i += 1;
        if (this.atEnd()) this.fail('Unexpected end of input inside an escape sequence');
        const esc = this.text[this.i];
        if (esc === 'u') {
          const hex = this.text.slice(this.i + 1, this.i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            this.fail('Invalid \\u escape, expected exactly 4 hexadecimal digits', this.i - 1);
          }
          out += String.fromCharCode(parseInt(hex, 16));
          this.i += 5;
          continue;
        }
        if (Object.prototype.hasOwnProperty.call(ESCAPES, esc)) {
          out += ESCAPES[esc];
          this.i += 1;
          continue;
        }
        this.fail(`Invalid escape sequence "\\${esc}"`, this.i - 1);
      }
      if (code < 0x20) {
        const hex = code.toString(16).padStart(2, '0');
        this.fail(`Unescaped control character (0x${hex}) in string, use an escape such as \\n`);
      }
      out += c;
      this.i += 1;
    }
  }

  parseNumber() {
    const start = this.i;
    if (this.peek() === '-') this.i += 1;
    if (this.peek() === '0') {
      this.i += 1;
      if (/[0-9]/.test(this.peek() || '')) this.fail('Numbers may not have leading zeros', start);
    } else if (/[1-9]/.test(this.peek() || '')) {
      while (/[0-9]/.test(this.peek() || '')) this.i += 1;
    } else {
      this.fail('Expected a digit after "-"', start);
    }
    if (this.peek() === '.') {
      this.i += 1;
      if (!/[0-9]/.test(this.peek() || '')) this.fail('Expected a digit after the decimal point');
      while (/[0-9]/.test(this.peek() || '')) this.i += 1;
    }
    if (this.peek() === 'e' || this.peek() === 'E') {
      this.i += 1;
      if (this.peek() === '+' || this.peek() === '-') this.i += 1;
      if (!/[0-9]/.test(this.peek() || '')) this.fail('Expected a digit in the exponent');
      while (/[0-9]/.test(this.peek() || '')) this.i += 1;
    }
    return Number(this.text.slice(start, this.i));
  }

  parse() {
    const value = this.parseValue();
    this.skipWhitespace();
    if (!this.atEnd()) {
      this.fail(`Unexpected trailing content after the top level value ("${this.peek()}")`);
    }
    return value;
  }
}

/**
 * Parse JSON text strictly (RFC 8259).
 * @param {string} text
 * @returns {JsonParseOk | JsonParseFail}
 */
export function parseJson(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return {
      ok: false,
      error: { message: 'Input is empty', position: 0, line: 1, column: 1, snippet: '' },
    };
  }
  const parser = new JsonParser(text);
  try {
    const value = parser.parse();
    return { ok: true, value, duplicateKeys: parser.duplicateKeys };
  } catch (err) {
    if (err instanceof JsonSyntaxError) {
      const where = locate(text, err.position);
      return { ok: false, error: { message: err.message, position: err.position, ...where } };
    }
    throw err;
  }
}

/**
 * Resolve an indent option into the value `JSON.stringify` expects.
 * @param {number|'tab'} indent
 * @returns {string|number}
 */
export function indentToken(indent) {
  return indent === 'tab' ? '\t' : Math.max(0, Math.min(10, Number(indent) || 0));
}

/**
 * Recursively sort object keys (arrays keep their order).
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function sortKeysDeep(value) {
  if (Array.isArray(value)) return /** @type {any} */ (value.map(sortKeysDeep));
  if (value && typeof value === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortKeysDeep(/** @type {any} */ (value)[key]);
    }
    return /** @type {any} */ (out);
  }
  return value;
}

/**
 * Pretty print JSON text.
 * @param {string} text
 * @param {{ indent?: number|'tab', sortKeys?: boolean }} [options]
 * @returns {{ ok: true, value: string, duplicateKeys: string[] } | JsonParseFail}
 */
export function formatJson(text, options = {}) {
  const parsed = parseJson(text);
  if (!parsed.ok) return parsed;
  const value = options.sortKeys ? sortKeysDeep(parsed.value) : parsed.value;
  return {
    ok: true,
    value: JSON.stringify(value, null, indentToken(options.indent === undefined ? 2 : options.indent)),
    duplicateKeys: parsed.duplicateKeys,
  };
}

/**
 * Collapse JSON text to its smallest valid form.
 * @param {string} text
 * @param {{ sortKeys?: boolean }} [options]
 * @returns {{ ok: true, value: string, duplicateKeys: string[] } | JsonParseFail}
 */
export function minifyJson(text, options = {}) {
  const parsed = parseJson(text);
  if (!parsed.ok) return parsed;
  const value = options.sortKeys ? sortKeysDeep(parsed.value) : parsed.value;
  return { ok: true, value: JSON.stringify(value), duplicateKeys: parsed.duplicateKeys };
}

/**
 * @typedef {object} JsonStats
 * @property {number} objects
 * @property {number} arrays
 * @property {number} strings
 * @property {number} numbers
 * @property {number} booleans
 * @property {number} nulls
 * @property {number} keys
 * @property {number} depth
 * @property {number} nodes
 */

/**
 * Walk a parsed value and count what is in it.
 * @param {unknown} value
 * @returns {JsonStats}
 */
export function jsonStats(value) {
  /** @type {JsonStats} */
  const stats = {
    objects: 0,
    arrays: 0,
    strings: 0,
    numbers: 0,
    booleans: 0,
    nulls: 0,
    keys: 0,
    depth: 0,
    nodes: 0,
  };
  /** @param {unknown} node @param {number} depth */
  const walk = (node, depth) => {
    stats.nodes += 1;
    if (depth > stats.depth) stats.depth = depth;
    if (node === null) {
      stats.nulls += 1;
    } else if (Array.isArray(node)) {
      stats.arrays += 1;
      for (const item of node) walk(item, depth + 1);
    } else if (typeof node === 'object') {
      stats.objects += 1;
      for (const key of Object.keys(node)) {
        stats.keys += 1;
        walk(/** @type {any} */ (node)[key], depth + 1);
      }
    } else if (typeof node === 'string') {
      stats.strings += 1;
    } else if (typeof node === 'number') {
      stats.numbers += 1;
    } else if (typeof node === 'boolean') {
      stats.booleans += 1;
    }
  };
  walk(value, 1);
  return stats;
}

/**
 * Describe a value the way the tree viewer labels it.
 * @param {unknown} value
 * @returns {'object'|'array'|'string'|'number'|'boolean'|'null'}
 */
export function valueKind(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  const type = typeof value;
  if (type === 'object') return 'object';
  if (type === 'string' || type === 'number' || type === 'boolean') return type;
  return 'null';
}

/**
 * Build a JSONPath-ish accessor string, e.g. `$.users[0].name`.
 * @param {(string|number)[]} path
 * @returns {string}
 */
export function pathToString(path) {
  return path.reduce((acc, part) => {
    if (typeof part === 'number') return `${acc}[${part}]`;
    if (/^[A-Za-z_$][\w$]*$/.test(String(part))) return `${acc}.${part}`;
    return `${acc}[${JSON.stringify(part)}]`;
  }, '$');
}
