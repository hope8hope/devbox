/**
 * Keyboard shortcut handling.
 *
 * Shortcuts are registered in scopes: the active tool registers its own set on
 * mount and drops it on unmount, overlays (command palette, dialogs) push a
 * scope on top. `mod` means Cmd on macOS and Ctrl everywhere else.
 *
 * @module core/hotkeys
 */

export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/**
 * @typedef {object} Binding
 * @property {string} combo    e.g. `mod+enter`, `mod+shift+c`, `alt+1`, `?`
 * @property {string} label    Shown in the shortcut help and tool header.
 * @property {(event: KeyboardEvent) => void} run
 * @property {boolean} [allowInInput] Fire even while typing in a field.
 * @property {boolean} [hidden]       Keep out of the shortcut list.
 */

/**
 * @typedef {object} Scope
 * @property {string} name
 * @property {Binding[]} bindings
 * @property {number} priority
 */

/** @type {Scope[]} */
const scopes = [];
let counter = 0;

/**
 * Normalise a keyboard event into a comparable combo string.
 * @param {KeyboardEvent} event
 * @returns {string}
 */
export function comboFromEvent(event) {
  const parts = [];
  if (event.ctrlKey && !IS_MAC) parts.push('mod');
  if (event.metaKey && IS_MAC) parts.push('mod');
  if (event.ctrlKey && IS_MAC) parts.push('ctrl');
  if (event.metaKey && !IS_MAC) parts.push('meta');
  if (event.altKey) parts.push('alt');
  if (event.shiftKey) parts.push('shift');
  let key = event.key;
  if (key === ' ') key = 'space';
  else if (key.length === 1) key = key.toLowerCase();
  else key = key.toLowerCase();
  if (!['control', 'meta', 'alt', 'shift'].includes(key)) parts.push(key);
  return parts.join('+');
}

/**
 * Normalise a declared combo (so `Mod+Shift+C` matches).
 * @param {string} combo
 * @returns {string}
 */
export function normalizeCombo(combo) {
  const parts = combo.toLowerCase().split('+').map((part) => part.trim());
  const order = { mod: 0, ctrl: 1, meta: 2, alt: 3, shift: 4 };
  const modifiers = parts.filter((part) => part in order).sort((a, b) => order[a] - order[b]);
  const keys = parts.filter((part) => !(part in order));
  return [...modifiers, ...keys].join('+');
}

/**
 * Pretty-print a combo for display (⌘⇧C on macOS, Ctrl+Shift+C elsewhere).
 * @param {string} combo
 * @returns {string}
 */
export function formatCombo(combo) {
  const names = {
    mod: IS_MAC ? '⌘' : 'Ctrl',
    ctrl: IS_MAC ? '⌃' : 'Ctrl',
    alt: IS_MAC ? '⌥' : 'Alt',
    shift: IS_MAC ? '⇧' : 'Shift',
    meta: IS_MAC ? '⌘' : 'Win',
    enter: '↵',
    escape: 'Esc',
    backspace: '⌫',
    arrowup: '↑',
    arrowdown: '↓',
    arrowleft: '←',
    arrowright: '→',
    space: 'Space',
  };
  return normalizeCombo(combo)
    .split('+')
    .map((part) => names[part] || (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
    .join(IS_MAC ? '' : '+');
}

/**
 * Register a scope of shortcuts.
 * @param {string} name
 * @param {Binding[]} bindings
 * @param {{ priority?: number }} [options]
 * @returns {() => void} disposer
 */
export function registerScope(name, bindings, options = {}) {
  counter += 1;
  const scope = {
    name,
    bindings: bindings.map((binding) => ({ ...binding, combo: normalizeCombo(binding.combo) })),
    priority: options.priority === undefined ? counter : options.priority * 1000 + counter,
  };
  scopes.push(scope);
  scopes.sort((a, b) => b.priority - a.priority);
  return () => {
    const index = scopes.indexOf(scope);
    if (index !== -1) scopes.splice(index, 1);
  };
}

/**
 * Every currently active binding, highest priority first.
 * @returns {{ scope: string, bindings: Binding[] }[]}
 */
export function activeBindings() {
  return scopes.map((scope) => ({
    scope: scope.name,
    bindings: scope.bindings.filter((binding) => !binding.hidden),
  }));
}

/**
 * @param {EventTarget | null} target
 * @returns {boolean}
 */
function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Start listening. Call once at boot.
 * @returns {() => void}
 */
export function initHotkeys() {
  const handler = (event) => {
    const combo = comboFromEvent(event);
    const typing = isTypingTarget(event.target);
    const hasModifier = combo.includes('mod+') || combo.includes('alt+') || combo.includes('ctrl+');
    for (const scope of scopes) {
      for (const binding of scope.bindings) {
        if (binding.combo !== combo) continue;
        if (typing && !hasModifier && !binding.allowInInput) continue;
        event.preventDefault();
        event.stopPropagation();
        binding.run(event);
        return;
      }
    }
  };
  window.addEventListener('keydown', handler, true);
  return () => window.removeEventListener('keydown', handler, true);
}
