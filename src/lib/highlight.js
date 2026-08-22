/**
 * Tiny tokenizers used for syntax highlighting.
 *
 * These produce token lists, never HTML strings — the renderer turns them into
 * elements with `textContent`, so highlighted content can never inject markup.
 *
 * @module lib/highlight
 */

/**
 * @typedef {object} Token
 * @property {string} type  key | string | number | boolean | null | punctuation | plain
 * @property {string} value
 */

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])/g;

/**
 * Split JSON text into highlightable tokens.
 * @param {string} text
 * @returns {Token[]}
 */
export function tokenizeJson(text) {
  /** @type {Token[]} */
  const tokens = [];
  let cursor = 0;
  JSON_TOKEN.lastIndex = 0;
  let match;
  while ((match = JSON_TOKEN.exec(text)) !== null) {
    if (match.index > cursor) tokens.push({ type: 'plain', value: text.slice(cursor, match.index) });
    if (match[1] !== undefined) {
      tokens.push({ type: match[2] ? 'key' : 'string', value: match[1] });
      if (match[2]) tokens.push({ type: 'punctuation', value: match[2] });
    } else if (match[3] !== undefined) {
      tokens.push({ type: match[3] === 'null' ? 'null' : 'boolean', value: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ type: 'number', value: match[4] });
    } else {
      tokens.push({ type: 'punctuation', value: match[5] });
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) tokens.push({ type: 'plain', value: text.slice(cursor) });
  return tokens;
}

const HTTP_HEADER = /^([!#$%&'*+\-.^_`|~0-9A-Za-z]+)(:\s*)(.*)$/;

/**
 * Tokenize a block of HTTP headers, one per line.
 * @param {string} text
 * @returns {Token[]}
 */
export function tokenizeHeaders(text) {
  /** @type {Token[]} */
  const tokens = [];
  const lines = String(text || '').split('\n');
  lines.forEach((line, index) => {
    const match = HTTP_HEADER.exec(line);
    if (match) {
      tokens.push({ type: 'key', value: match[1] });
      tokens.push({ type: 'punctuation', value: match[2] });
      tokens.push({ type: 'string', value: match[3] });
    } else {
      tokens.push({ type: 'plain', value: line });
    }
    if (index < lines.length - 1) tokens.push({ type: 'plain', value: '\n' });
  });
  return tokens;
}

/** Highlighting above this many characters is skipped to keep typing smooth. */
export const HIGHLIGHT_LIMIT = 200000;
