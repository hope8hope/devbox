/**
 * User settings: a small persisted store plus the code that applies the theme.
 *
 * Settings live in `localStorage` on this machine. Nothing is synced anywhere.
 *
 * @module core/settings
 */

import { createStore } from './store.js';
import { readJson, writeJson } from './storage.js';
import { localTimeZone } from '../lib/timestamp.js';

const KEY = 'settings';

/**
 * @typedef {object} Settings
 * @property {'system'|'dark'|'light'} theme
 * @property {'blue'|'violet'|'green'|'amber'|'rose'} accent
 * @property {'comfortable'|'compact'} density
 * @property {number} fontSize        Editor font size in px.
 * @property {number|'tab'} jsonIndent
 * @property {boolean} saveHistory    Persist recent inputs per tool.
 * @property {boolean} liveUpdate     Re-run tools as you type.
 * @property {string} timeZone
 * @property {'auto'|'s'|'ms'|'us'|'ns'} timestampUnit
 * @property {string} proxyUrl        Optional local HTTP proxy endpoint.
 * @property {boolean} useProxy
 * @property {boolean} wrapOutput
 */

/** @type {Settings} */
export const DEFAULTS = {
  theme: 'system',
  accent: 'blue',
  density: 'comfortable',
  fontSize: 13,
  jsonIndent: 2,
  saveHistory: true,
  liveUpdate: true,
  timeZone: localTimeZone(),
  timestampUnit: 'auto',
  proxyUrl: 'http://127.0.0.1:8787/proxy',
  useProxy: false,
  wrapOutput: true,
};

/** @param {any} value @returns {Settings} */
function sanitize(value) {
  const merged = { ...DEFAULTS, ...(value && typeof value === 'object' ? value : {}) };
  if (!['system', 'dark', 'light'].includes(merged.theme)) merged.theme = DEFAULTS.theme;
  if (!['blue', 'violet', 'green', 'amber', 'rose'].includes(merged.accent)) merged.accent = DEFAULTS.accent;
  if (!['comfortable', 'compact'].includes(merged.density)) merged.density = DEFAULTS.density;
  merged.fontSize = Math.max(11, Math.min(20, Number(merged.fontSize) || DEFAULTS.fontSize));
  if (merged.jsonIndent !== 'tab') {
    merged.jsonIndent = Math.max(0, Math.min(8, Number(merged.jsonIndent) || 2));
  }
  merged.saveHistory = Boolean(merged.saveHistory);
  merged.liveUpdate = Boolean(merged.liveUpdate);
  merged.useProxy = Boolean(merged.useProxy);
  merged.wrapOutput = Boolean(merged.wrapOutput);
  merged.proxyUrl = String(merged.proxyUrl || '');
  merged.timeZone = String(merged.timeZone || DEFAULTS.timeZone);
  return merged;
}

export const settings = createStore(sanitize(readJson(KEY, DEFAULTS)));

settings.subscribe((value) => {
  writeJson(KEY, value);
  applyAppearance(value);
});

/**
 * Patch settings.
 * @param {Partial<Settings>} patch
 */
export function updateSettings(patch) {
  settings.set(sanitize({ ...settings.get(), ...patch }));
}

/** Restore every default. */
export function resetSettings() {
  settings.set({ ...DEFAULTS, timeZone: localTimeZone() });
}

/**
 * Push appearance settings into the document.
 * @param {Settings} [value]
 */
export function applyAppearance(value = settings.get()) {
  const root = document.documentElement;
  const dark =
    value.theme === 'dark' ||
    (value.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = value.accent;
  root.dataset.density = value.density;
  root.style.setProperty('--editor-font-size', `${value.fontSize}px`);
}

/** Keep `theme: system` honest when the OS switches. */
export function watchSystemTheme() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = () => {
    if (settings.get().theme === 'system') applyAppearance();
  };
  media.addEventListener('change', handler);
  return () => media.removeEventListener('change', handler);
}
