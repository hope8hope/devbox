/**
 * Regular expression testing: compilation, matching, capture groups and
 * highlight segments.
 *
 * @module lib/regex
 */

/** Every flag the platform supports, with what it actually does. */
export const REGEX_FLAGS = [
  { flag: 'g', name: 'global', description: 'Find every match, not just the first one.' },
  { flag: 'i', name: 'ignore case', description: 'Case insensitive matching.' },
  { flag: 'm', name: 'multiline', description: '^ and $ match at line breaks.' },
  { flag: 's', name: 'dot all', description: '. also matches newline characters.' },
  { flag: 'u', name: 'unicode', description: 'Treat the pattern as a sequence of code points.' },
  { flag: 'y', name: 'sticky', description: 'Match only at lastIndex, never search forward.' },
  { flag: 'd', name: 'indices', description: 'Record start/end offsets for every capture group.' },
];

/**
 * @typedef {object} RegexGroup
 * @property {number} number   1-based group number.
 * @property {string|null} name
 * @property {string|undefined} value  `undefined` when the group did not participate.
 * @property {number} start   -1 when unknown.
 * @property {number} end     -1 when unknown.
 */

/**
 * @typedef {object} RegexMatch
 * @property {number} index
 * @property {number} end
 * @property {string} value
 * @property {RegexGroup[]} groups
 * @property {Record<string, string|undefined>} named
 */

/**
 * @typedef {{ ok: true, regex: RegExp, hasIndices: boolean }} RegexCompileOk
 * @typedef {{ ok: false, error: string, hint?: string }} RegexCompileFail
 */

/** Map raw engine messages onto something actionable. */
const ERROR_HINTS = [
  [/Unterminated group|missing \)|Unmatched '\('/i, 'An opening "(" is never closed.'],
  [/Unmatched '\)'|Unbalanced parenthesis/i, 'There is a ")" without a matching "(". Escape it as "\\)" to match a literal bracket.'],
  [/Unterminated character class|missing \]/i, 'A "[" character class is never closed with "]".'],
  [/Nothing to repeat/i, 'A quantifier (*, +, ?, {n}) has nothing before it to repeat.'],
  [/Invalid group/i, 'Group syntax is wrong. Named groups look like (?<name>...).'],
  [/Invalid escape|Invalid identity escape/i, 'An escape sequence is not recognised. With the "u" flag only known escapes are allowed.'],
  [/Invalid regular expression flags|Invalid flags/i, 'One of the flags is not supported. Valid flags are g, i, m, s, u, y and d.'],
  [/Lone quantifier brackets/i, 'A "{" is not part of a valid {n,m} quantifier. Escape it as "\\{".'],
  [/Invalid property name|Invalid Unicode/i, 'A \\p{...} property escape is unknown, and it requires the "u" flag.'],
  [/Duplicate capture group name/i, 'Two capture groups share the same name.'],
  [/Range out of order/i, 'A character range like [z-a] is reversed.'],
];

/**
 * Compile a pattern, adding the `d` (indices) flag when the runtime supports it
 * so capture group offsets can be reported.
 *
 * @param {string} pattern
 * @param {string} flags
 * @returns {RegexCompileOk | RegexCompileFail}
 */
export function compileRegex(pattern, flags = '') {
  if (pattern === '') return { ok: false, error: 'Enter a pattern' };
  const unique = [...new Set(flags.replace(/[^gimsuyd]/g, ''))].join('');
  try {
    const withIndices = unique.includes('d') ? unique : `${unique}d`;
    return { ok: true, regex: new RegExp(pattern, withIndices), hasIndices: true };
  } catch {
    /* fall through: either the pattern is broken, or `d` is unsupported */
  }
  try {
    return { ok: true, regex: new RegExp(pattern, unique), hasIndices: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const clean = message.replace(/^Invalid regular expression: [^:]*: /, '');
    const hint = ERROR_HINTS.find(([re]) => re.test(message));
    return { ok: false, error: clean, hint: hint ? hint[1] : undefined };
  }
}

/**
 * Patterns whose shape is a classic exponential-backtracking risk. This is a
 * heuristic used to warn, never to block.
 *
 * @param {string} pattern
 * @returns {boolean}
 */
export function looksCatastrophic(pattern) {
  return /\((?:[^()\\]|\\.)*[+*]\)[+*]/.test(pattern) || /\((?:[^()|\\]|\\.)*\|[^()]*\)[+*]/.test(pattern);
}

/**
 * @typedef {object} RegexRunResult
 * @property {true} ok
 * @property {RegexMatch[]} matches
 * @property {boolean} truncated  Match limit was hit.
 * @property {number} elapsedMs
 * @property {string[]} groupNames
 * @property {boolean} global
 */

/**
 * Run a pattern against a subject string.
 *
 * @param {string} pattern
 * @param {string} flags
 * @param {string} input
 * @param {{ limit?: number }} [options]
 * @returns {RegexRunResult | RegexCompileFail}
 */
export function runRegex(pattern, flags, input, options = {}) {
  const compiled = compileRegex(pattern, flags);
  if (!compiled.ok) return compiled;
  const limit = options.limit || 5000;
  const { regex } = compiled;
  const global = flags.includes('g') || flags.includes('y');
  /** @type {RegexMatch[]} */
  const matches = [];
  const started = now();
  let truncated = false;

  const names = groupNumberNames(pattern);
  const collect = (/** @type {RegExpExecArray} */ match) => {
    /** @type {RegexGroup[]} */
    const groups = [];
    const indices = /** @type {any} */ (match).indices;
    for (let i = 1; i < match.length; i += 1) {
      const bounds = indices && indices[i];
      groups.push({
        number: i,
        name: names[i] || null,
        value: match[i],
        start: bounds ? bounds[0] : -1,
        end: bounds ? bounds[1] : -1,
      });
    }
    matches.push({
      index: match.index,
      end: match.index + match[0].length,
      value: match[0],
      groups,
      named: match.groups ? { ...match.groups } : {},
    });
  };

  if (!global) {
    const match = regex.exec(input);
    if (match) collect(match);
  } else {
    regex.lastIndex = 0;
    let guard = 0;
    for (;;) {
      const match = regex.exec(input);
      if (!match) break;
      collect(match);
      if (match[0].length === 0) regex.lastIndex += 1;
      guard += 1;
      if (guard >= limit) {
        truncated = true;
        break;
      }
      if (regex.lastIndex > input.length) break;
    }
  }

  return {
    ok: true,
    matches,
    truncated,
    elapsedMs: now() - started,
    groupNames: groupNames(pattern),
    global,
  };
}

/**
 * Map capture group numbers to their declared names by scanning the pattern
 * source. The engine exposes no number -> name mapping, and matching on values
 * is ambiguous when two groups capture the same text.
 *
 * Index 0 is unused so that `names[n]` is the name of group `n`.
 *
 * @param {string} pattern
 * @returns {(string|null)[]}
 */
export function groupNumberNames(pattern) {
  /** @type {(string|null)[]} */
  const names = [null];
  let inClass = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === '\\') {
      i += 1;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      continue;
    }
    if (c === '[') {
      inClass = true;
      continue;
    }
    if (c !== '(') continue;
    if (pattern[i + 1] !== '?') {
      names.push(null); // plain capturing group
      continue;
    }
    const named = /^\(\?<([A-Za-z_$][\w$]*)>/.exec(pattern.slice(i));
    if (named) names.push(named[1]); // (?<name>...) — capturing
    // everything else — (?:...), (?=...), (?!...), (?<=...), (?<!...) — is not
  }
  return names;
}

/**
 * Extract declared named groups from a pattern source.
 * @param {string} pattern
 * @returns {string[]}
 */
export function groupNames(pattern) {
  return /** @type {string[]} */ (groupNumberNames(pattern).filter(Boolean));
}

/**
 * Count capturing groups in a pattern (ignoring escapes, classes and `(?:`).
 * @param {string} pattern
 * @returns {number}
 */
export function countGroups(pattern) {
  return groupNumberNames(pattern).length - 1;
}

/**
 * @typedef {object} Segment
 * @property {string} text
 * @property {number} matchIndex  -1 for text outside any match.
 */

/**
 * Split the subject into highlightable runs.
 * @param {string} input
 * @param {RegexMatch[]} matches
 * @returns {Segment[]}
 */
export function buildSegments(input, matches) {
  /** @type {Segment[]} */
  const segments = [];
  let cursor = 0;
  matches.forEach((match, i) => {
    if (match.index < cursor) return; // overlapping / zero-width duplicates
    if (match.index > cursor) segments.push({ text: input.slice(cursor, match.index), matchIndex: -1 });
    if (match.end > match.index) {
      segments.push({ text: input.slice(match.index, match.end), matchIndex: i });
    }
    cursor = Math.max(cursor, match.end);
  });
  if (cursor < input.length) segments.push({ text: input.slice(cursor), matchIndex: -1 });
  return segments;
}

/**
 * Apply a replacement pattern (supports `$1`, `$<name>`, `$&`).
 * @param {string} pattern
 * @param {string} flags
 * @param {string} input
 * @param {string} replacement
 * @returns {{ ok: true, value: string } | RegexCompileFail}
 */
export function replaceWith(pattern, flags, input, replacement) {
  const compiled = compileRegex(pattern, flags);
  if (!compiled.ok) return compiled;
  try {
    return { ok: true, value: input.replace(compiled.regex, replacement) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Escape a literal string so it can be embedded in a pattern.
 * @param {string} text
 * @returns {string}
 */
export function escapeLiteral(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** @returns {number} */
function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
