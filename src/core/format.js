/**
 * Small display formatters shared by every tool.
 * @module core/format
 */

/**
 * Human readable byte size.
 * @param {number} bytes
 * @param {number} [digits]
 * @returns {string}
 */
export function formatBytes(bytes, digits = 1) {
  const value = Number(bytes) || 0;
  if (Math.abs(value) < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let scaled = value / 1024;
  let unit = 0;
  while (Math.abs(scaled) >= 1024 && unit < units.length - 1) {
    scaled /= 1024;
    unit += 1;
  }
  return `${scaled.toFixed(digits)} ${units[unit]}`;
}

/**
 * Thousands-separated integer.
 * @param {number} value
 * @returns {string}
 */
export function formatNumber(value) {
  return new Intl.NumberFormat('en-US').format(value);
}

/**
 * Duration in milliseconds, at a sensible precision.
 * @param {number} ms
 * @returns {string}
 */
export function formatMs(ms) {
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * `1 item` / `3 items`.
 * @param {number} count
 * @param {string} singular
 * @param {string} [plural]
 * @returns {string}
 */
export function pluralize(count, singular, plural) {
  const word = count === 1 ? singular : plural || `${singular}s`;
  return `${formatNumber(count)} ${word}`;
}

/**
 * Shorten text for previews, keeping it on one line.
 * @param {string} text
 * @param {number} [limit]
 * @returns {string}
 */
export function truncate(text, limit = 80) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length <= limit ? flat : `${flat.slice(0, limit - 1)}…`;
}

/**
 * Count lines the way an editor does.
 * @param {string} text
 * @returns {number}
 */
export function countLines(text) {
  if (!text) return 0;
  return text.split('\n').length;
}

/**
 * Rough "how long ago" for history lists.
 * @param {number} timestamp
 * @param {number} [now]
 * @returns {string}
 */
export function timeAgo(timestamp, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 45) return 'just now';
  if (seconds < 90) return '1 min ago';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(timestamp).toLocaleDateString();
}
