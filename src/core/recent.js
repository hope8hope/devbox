/**
 * Per-tool "recent inputs" history.
 *
 * Stored locally, capped in both count and size, and skipped entirely when the
 * user turns history off in Settings. Tools that handle credentials (JWT, HTTP)
 * decide for themselves what — if anything — is safe to record.
 *
 * @module core/recent
 */

import { readJson, writeJson, remove } from './storage.js';
import { settings } from './settings.js';

/** Longest single entry that will be stored. */
export const MAX_ENTRY_LENGTH = 20000;

/**
 * @typedef {object} RecentEntry
 * @property {string} value
 * @property {string} [label]
 * @property {number} at
 * @property {Record<string, unknown>} [meta]
 */

/**
 * @typedef {object} RecentList
 * @property {() => RecentEntry[]} list
 * @property {(value: string, options?: { label?: string, meta?: Record<string, unknown> }) => void} add
 * @property {(value: string) => void} removeEntry
 * @property {() => void} clear
 * @property {(listener: () => void) => () => void} subscribe
 */

/**
 * Create a history list for one tool.
 * @param {string} toolId
 * @param {{ limit?: number }} [options]
 * @returns {RecentList}
 */
export function createRecent(toolId, options = {}) {
  const key = `recent:${toolId}`;
  const limit = options.limit || 12;
  /** @type {Set<() => void>} */
  const listeners = new Set();

  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  const read = () => {
    const entries = readJson(key, []);
    return Array.isArray(entries) ? entries.filter((entry) => entry && typeof entry.value === 'string') : [];
  };

  return {
    list: read,
    add(value, entryOptions = {}) {
      if (!settings.get().saveHistory) return;
      const text = String(value ?? '');
      if (!text.trim() || text.length > MAX_ENTRY_LENGTH) return;
      const entries = read().filter((entry) => entry.value !== text);
      entries.unshift({ value: text, label: entryOptions.label, meta: entryOptions.meta, at: Date.now() });
      writeJson(key, entries.slice(0, limit));
      notify();
    },
    removeEntry(value) {
      writeJson(key, read().filter((entry) => entry.value !== value));
      notify();
    },
    clear() {
      remove(key);
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
