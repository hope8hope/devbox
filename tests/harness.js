/**
 * A ~200 line test harness.
 *
 * DevBox has no dependencies, and that includes the test runner. The same
 * specs run in Node (`npm test` / `node tests/run.js`) and in the browser
 * (`/tests/`), which matters because half of this codebase talks to WebCrypto,
 * Intl and the File API.
 *
 * @module tests/harness
 */

/**
 * @typedef {object} TestCase
 * @property {string} suite
 * @property {string} name
 * @property {() => void | Promise<void>} fn
 */

/** @type {TestCase[]} */
const tests = [];
/** @type {string[]} */
const stack = [];

/**
 * Group related tests.
 * @param {string} name
 * @param {() => void} fn
 */
export function describe(name, fn) {
  stack.push(name);
  try {
    fn();
  } finally {
    stack.pop();
  }
}

/**
 * Register one test.
 * @param {string} name
 * @param {() => void | Promise<void>} fn
 */
export function it(name, fn) {
  tests.push({ suite: stack.join(' › '), name, fn });
}

/** Alias for readability. */
export const test = it;

/** @returns {TestCase[]} */
export function collected() {
  return tests;
}

class AssertionError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'AssertionError';
  }
}

/**
 * Render any value compactly for failure messages.
 * @param {unknown} value
 * @returns {string}
 */
export function display(value) {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'bigint') return `${value}n`;
  if (ArrayBuffer.isView(value)) {
    const list = Array.from(/** @type {any} */ (value));
    const shown = list.slice(0, 12).join(', ');
    return `${value.constructor.name}(${list.length}) [${shown}${list.length > 12 ? ', …' : ''}]`;
  }
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    const json = JSON.stringify(value);
    return json === undefined ? String(value) : json.length > 400 ? `${json.slice(0, 400)}…` : json;
  } catch {
    return String(value);
  }
}

/**
 * Structural equality: handles primitives, arrays, typed arrays, plain
 * objects, Date, RegExp, Map and Set.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null || typeof a !== 'object') return false;
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (a instanceof RegExp || b instanceof RegExp) return String(a) === String(b);
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b)) return false;
    const left = Array.from(/** @type {any} */ (a));
    const right = Array.from(/** @type {any} */ (b));
    return left.length === right.length && left.every((value, i) => Object.is(value, right[i]));
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) return false;
    for (const [key, value] of a) {
      if (!b.has(key) || !deepEqual(value, b.get(key))) return false;
    }
    return true;
  }
  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false;
    for (const value of a) if (!b.has(value)) return false;
    return true;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(/** @type {object} */ (a));
  const bKeys = Object.keys(/** @type {object} */ (b));
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(b, key) &&
      deepEqual(/** @type {any} */ (a)[key], /** @type {any} */ (b)[key]),
  );
}

/**
 * @param {unknown} actual
 * @param {boolean} negated
 */
function matchers(actual, negated) {
  /**
   * @param {boolean} pass
   * @param {string} message
   */
  const assert = (pass, message) => {
    if (pass === negated) throw new AssertionError(negated ? `NOT ${message}` : message);
  };
  return {
    /** @param {unknown} expected */
    toBe(expected) {
      assert(Object.is(actual, expected), `expected ${display(actual)} to be ${display(expected)}`);
    },
    /** @param {unknown} expected */
    toEqual(expected) {
      assert(deepEqual(actual, expected), `expected ${display(actual)} to equal ${display(expected)}`);
    },
    toBeTruthy() {
      assert(Boolean(actual), `expected ${display(actual)} to be truthy`);
    },
    toBeFalsy() {
      assert(!actual, `expected ${display(actual)} to be falsy`);
    },
    toBeNull() {
      assert(actual === null, `expected ${display(actual)} to be null`);
    },
    toBeUndefined() {
      assert(actual === undefined, `expected ${display(actual)} to be undefined`);
    },
    toBeDefined() {
      assert(actual !== undefined, `expected ${display(actual)} to be defined`);
    },
    /** @param {unknown} item */
    toContain(item) {
      const pass =
        typeof actual === 'string'
          ? actual.includes(String(item))
          : Array.isArray(actual) && actual.some((entry) => deepEqual(entry, item));
      assert(pass, `expected ${display(actual)} to contain ${display(item)}`);
    },
    /** @param {RegExp|string} pattern */
    toMatch(pattern) {
      const text = String(actual);
      const pass = pattern instanceof RegExp ? pattern.test(text) : text.includes(pattern);
      assert(pass, `expected ${display(text)} to match ${pattern}`);
    },
    /** @param {number} length */
    toHaveLength(length) {
      const value = /** @type {any} */ (actual);
      assert(
        value != null && value.length === length,
        `expected ${display(actual)} to have length ${length}, got ${value == null ? 'none' : value.length}`,
      );
    },
    /** @param {number} expected */
    toBeGreaterThan(expected) {
      assert(Number(actual) > expected, `expected ${display(actual)} > ${expected}`);
    },
    /** @param {number} expected */
    toBeGreaterThanOrEqual(expected) {
      assert(Number(actual) >= expected, `expected ${display(actual)} >= ${expected}`);
    },
    /** @param {number} expected */
    toBeLessThan(expected) {
      assert(Number(actual) < expected, `expected ${display(actual)} < ${expected}`);
    },
    /** @param {number} expected */
    toBeLessThanOrEqual(expected) {
      assert(Number(actual) <= expected, `expected ${display(actual)} <= ${expected}`);
    },
    /** @param {number} expected @param {number} [digits] */
    toBeCloseTo(expected, digits = 2) {
      const delta = Math.abs(Number(actual) - expected);
      assert(delta < 10 ** -digits / 2, `expected ${display(actual)} to be close to ${expected}`);
    },
    /** @param {RegExp|string} [pattern] */
    toThrow(pattern) {
      let threw = false;
      let error;
      try {
        /** @type {any} */ (actual)();
      } catch (err) {
        threw = true;
        error = err;
      }
      if (!threw) {
        assert(false, 'expected the function to throw');
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (pattern === undefined) {
        assert(true, 'expected the function to throw');
        return;
      }
      const pass = pattern instanceof RegExp ? pattern.test(message) : message.includes(pattern);
      assert(pass, `expected error ${display(message)} to match ${pattern}`);
    },
  };
}

/**
 * @param {unknown} actual
 */
export function expect(actual) {
  return Object.assign(matchers(actual, false), { not: matchers(actual, true) });
}

/**
 * @typedef {object} TestResult
 * @property {string} suite
 * @property {string} name
 * @property {boolean} passed
 * @property {string} [error]
 * @property {string} [stack]
 * @property {number} durationMs
 */

/**
 * Run every registered test.
 * @param {{ onResult?: (result: TestResult) => void, filter?: string }} [options]
 * @returns {Promise<{ results: TestResult[], passed: number, failed: number, durationMs: number }>}
 */
export async function runAll(options = {}) {
  /** @type {TestResult[]} */
  const results = [];
  const startedAll = Date.now();
  for (const testCase of tests) {
    const label = `${testCase.suite} › ${testCase.name}`;
    if (options.filter && !label.toLowerCase().includes(options.filter.toLowerCase())) continue;
    const started = Date.now();
    /** @type {TestResult} */
    let result;
    try {
      await testCase.fn();
      result = { suite: testCase.suite, name: testCase.name, passed: true, durationMs: Date.now() - started };
    } catch (error) {
      result = {
        suite: testCase.suite,
        name: testCase.name,
        passed: false,
        error: error instanceof Error ? error.message : String(error),
        stack: error instanceof Error ? error.stack : undefined,
        durationMs: Date.now() - started,
      };
    }
    results.push(result);
    if (options.onResult) options.onResult(result);
  }
  return {
    results,
    passed: results.filter((entry) => entry.passed).length,
    failed: results.filter((entry) => !entry.passed).length,
    durationMs: Date.now() - startedAll,
  };
}
