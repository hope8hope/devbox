/**
 * A ~40 line observable store. Enough state management for an app this size.
 * @module core/store
 */

/**
 * @template T
 * @typedef {object} Store
 * @property {() => T} get
 * @property {(value: T) => void} set
 * @property {(patch: Partial<T> | ((current: T) => Partial<T>)) => void} update
 * @property {(listener: (value: T, previous: T) => void) => () => void} subscribe
 */

/**
 * @template T
 * @param {T} initial
 * @returns {Store<T>}
 */
export function createStore(initial) {
  let value = initial;
  /** @type {Set<(value: T, previous: T) => void>} */
  const listeners = new Set();

  const set = (next) => {
    if (Object.is(next, value)) return;
    const previous = value;
    value = next;
    for (const listener of [...listeners]) listener(value, previous);
  };

  return {
    get: () => value,
    set,
    update(patch) {
      const resolved = typeof patch === 'function' ? patch(value) : patch;
      set(/** @type {any} */ ({ ...value, ...resolved }));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
