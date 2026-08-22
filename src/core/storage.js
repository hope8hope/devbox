/**
 * Namespaced, failure-tolerant `localStorage` access.
 *
 * Everything DevBox remembers lives here, under the `devbox:` prefix, on this
 * machine only. Private browsing, disabled storage and quota errors must never
 * break a tool, so every operation degrades to an in-memory map.
 *
 * @module core/storage
 */

export const PREFIX = 'devbox:';

/** @type {Map<string, string>} */
const memory = new Map();

let available;

/**
 * Is a real `localStorage` usable in this context?
 * @returns {boolean}
 */
export function isAvailable() {
  if (available !== undefined) return available;
  try {
    const probe = `${PREFIX}__probe__`;
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    available = true;
  } catch {
    available = false;
  }
  return available;
}

/**
 * @param {string} key
 * @returns {string|null}
 */
export function readRaw(key) {
  const full = PREFIX + key;
  if (!isAvailable()) return memory.has(full) ? /** @type {string} */ (memory.get(full)) : null;
  try {
    return window.localStorage.getItem(full);
  } catch {
    return null;
  }
}

/**
 * @param {string} key
 * @param {string} value
 * @returns {boolean} false when the value could not be persisted
 */
export function writeRaw(key, value) {
  const full = PREFIX + key;
  if (!isAvailable()) {
    memory.set(full, value);
    return false;
  }
  try {
    window.localStorage.setItem(full, value);
    return true;
  } catch {
    // Most likely QuotaExceededError; keep it in memory for this session.
    memory.set(full, value);
    return false;
  }
}

/**
 * @param {string} key
 */
export function remove(key) {
  const full = PREFIX + key;
  memory.delete(full);
  if (!isAvailable()) return;
  try {
    window.localStorage.removeItem(full);
  } catch {
    /* ignore */
  }
}

/**
 * Read and parse JSON, falling back when anything is wrong.
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @returns {T}
 */
export function readJson(key, fallback) {
  const raw = readRaw(key);
  if (raw === null) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

/**
 * @param {string} key
 * @param {unknown} value
 * @returns {boolean}
 */
export function writeJson(key, value) {
  try {
    return writeRaw(key, JSON.stringify(value));
  } catch {
    return false;
  }
}

/**
 * Every DevBox key currently stored (without the prefix).
 * @returns {string[]}
 */
export function keys() {
  /** @type {string[]} */
  const found = [];
  if (isAvailable()) {
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(PREFIX)) found.push(key.slice(PREFIX.length));
      }
    } catch {
      /* ignore */
    }
  }
  for (const key of memory.keys()) {
    const short = key.slice(PREFIX.length);
    if (!found.includes(short)) found.push(short);
  }
  return found.sort();
}

/**
 * Approximate number of bytes DevBox is using.
 * @returns {number}
 */
export function usedBytes() {
  let total = 0;
  for (const key of keys()) {
    const value = readRaw(key);
    total += (PREFIX + key).length + (value ? value.length : 0);
  }
  return total * 2; // UTF-16 code units
}

/**
 * Delete everything DevBox has stored. Never touches other apps' keys.
 * @returns {number} how many keys were removed
 */
export function clearAll() {
  const all = keys();
  for (const key of all) remove(key);
  return all.length;
}
