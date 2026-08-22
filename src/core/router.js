/**
 * Hash routing: `#/json`, `#/http?url=...`.
 *
 * The hash keeps DevBox working from any static path (including a `file://`
 * copy served locally) with no server rewrites.
 *
 * @module core/router
 */

/**
 * @typedef {object} Route
 * @property {string} id
 * @property {URLSearchParams} params
 */

/**
 * Parse the current location hash.
 * @param {string} [fallback]
 * @returns {Route}
 */
export function currentRoute(fallback = 'dashboard') {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const id = path.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  return { id: id || fallback, params: new URLSearchParams(query) };
}

/**
 * Navigate to a tool.
 * @param {string} id
 * @param {Record<string, string>} [params]
 * @param {{ replace?: boolean }} [options]
 */
export function navigate(id, params, options = {}) {
  const query = params && Object.keys(params).length ? `?${new URLSearchParams(params)}` : '';
  const hash = `#/${id}${query}`;
  if (window.location.hash === hash) return;
  if (options.replace) {
    window.history.replaceState(null, '', hash);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = hash;
  }
}

/**
 * Subscribe to route changes.
 * @param {(route: Route) => void} handler
 * @returns {() => void}
 */
export function onRouteChange(handler) {
  const listener = () => handler(currentRoute());
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}
