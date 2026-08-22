/**
 * Application bootstrap: shell, routing, global shortcuts.
 * @module app
 */

import { h, clear, replace } from './core/dom.js';
import { icon } from './core/icons.js';
import { initHotkeys, registerScope } from './core/hotkeys.js';
import { applyAppearance, settings, updateSettings, watchSystemTheme } from './core/settings.js';
import { currentRoute, navigate, onRouteChange } from './core/router.js';
import { createRecent } from './core/recent.js';
import { toast } from './core/toast.js';
import { findTool, PRIMARY_TOOLS, TOOLS } from './tools/registry.js';
import { createSidebar } from './shell/sidebar.js';
import { openPalette } from './shell/palette.js';
import { openShortcutsDialog } from './shell/shortcuts.js';
import { emptyState } from './ui/feedback.js';
import { button } from './ui/button.js';

const title = h('h1', null, 'DevBox');
const tagline = h('p', null, 'Local-first developer utilities');
const actions = h('div.tool-actions');
const body = h('div.tool-body');

const sidebar = createSidebar({
  onOpenPalette: () => openCommandPalette(),
  onOpenShortcuts: () => openShortcutsDialog(),
});

const main = h(
  'main.main',
  null,
  h('header.tool-header', null, h('div.tool-title', null, title, tagline), actions),
  body,
);

/** @type {{ instance: import('./tools/registry.js').ToolInstance|null, dispose: (() => void)|null, id: string }} */
const current = { instance: null, dispose: null, id: '' };

let loadToken = 0;

/**
 * Mount the tool for a route.
 * @param {import('./core/router.js').Route} route
 */
async function showRoute(route) {
  const entry = findTool(route.id) || findTool('dashboard');
  if (!entry) return;
  const token = (loadToken += 1);

  if (current.dispose) current.dispose();
  if (current.instance && current.instance.destroy) current.instance.destroy();
  current.instance = null;
  current.dispose = null;
  current.id = entry.id;

  sidebar.setActive(entry.id);
  document.title = entry.id === 'dashboard' ? 'DevBox' : `${entry.name} — DevBox`;
  title.textContent = entry.name;
  tagline.textContent = entry.tagline;
  clear(actions);
  clear(body);
  body.classList.remove('is-flush');

  let module;
  try {
    module = await entry.load();
  } catch (error) {
    if (token !== loadToken) return;
    body.appendChild(
      emptyState({
        icon: 'alert',
        title: `${entry.name} failed to load`,
        hint: error instanceof Error ? error.message : String(error),
      }),
    );
    return;
  }
  if (token !== loadToken) return;

  /** @type {import('./tools/registry.js').ToolContext} */
  const context = {
    recent: createRecent(entry.id),
    navigate: (id, params) => navigate(id, params),
    params: route.params,
    settings: settings.get(),
    updateSettings,
  };

  let instance;
  try {
    instance = module.create(context);
  } catch (error) {
    body.appendChild(
      emptyState({
        icon: 'alert',
        title: `${entry.name} crashed while starting`,
        hint: error instanceof Error ? error.message : String(error),
      }),
    );
    return;
  }

  current.instance = instance;
  if (instance.flush) body.classList.add('is-flush');
  body.appendChild(instance.el);
  if (instance.actions && instance.actions.length) replace(actions, ...instance.actions);
  if (instance.shortcuts && instance.shortcuts.length) {
    current.dispose = registerScope(entry.name, instance.shortcuts, { priority: 2 });
  }
  if (instance.onMount) instance.onMount();
}

/** Open the palette with app level commands added. */
function openCommandPalette() {
  openPalette({
    navigate: (id) => navigate(id),
    commands: [
      {
        id: 'theme',
        name: 'Toggle theme',
        tagline: 'Switch between dark and light',
        icon: settings.get().theme === 'light' ? 'moon' : 'sun',
        keywords: ['dark', 'light', 'appearance'],
        run: () => toggleTheme(),
      },
      {
        id: 'shortcuts',
        name: 'Keyboard shortcuts',
        tagline: 'Everything you can press',
        icon: 'keyboard',
        combo: 'shift+/',
        run: () => openShortcutsDialog(),
      },
      {
        id: 'tests',
        name: 'Run the test suite',
        tagline: 'Open the in-browser test runner',
        icon: 'check',
        keywords: ['test', 'spec', 'verify'],
        run: () => window.open('tests/index.html', '_blank', 'noopener'),
      },
    ],
  });
}

function toggleTheme() {
  const value = settings.get().theme;
  const dark = value === 'dark' || (value === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  updateSettings({ theme: dark ? 'light' : 'dark' });
  toast(`${dark ? 'Light' : 'Dark'} theme`);
}

/** Wire up the shortcuts that work everywhere. */
function registerGlobalShortcuts() {
  registerScope(
    'Global',
    [
      { combo: 'mod+k', label: 'Command palette', allowInInput: true, run: () => openCommandPalette() },
      { combo: 'shift+/', label: 'Keyboard shortcuts', run: () => openShortcutsDialog() },
      { combo: 'mod+/', label: 'Search tools', allowInInput: true, run: () => sidebar.focusSearch() },
      { combo: 'mod+shift+l', label: 'Toggle theme', allowInInput: true, run: () => toggleTheme() },
      {
        combo: 'mod+,',
        label: 'Open settings',
        allowInInput: true,
        run: () => navigate('settings'),
      },
      ...PRIMARY_TOOLS.slice(0, 9).map((tool, index) => ({
        combo: `alt+${index + 1}`,
        label: `Go to ${tool.name}`,
        allowInInput: true,
        hidden: index > 4,
        run: () => navigate(tool.id),
      })),
    ],
    { priority: 0 },
  );
}

/** Boot. */
export function start() {
  applyAppearance();
  watchSystemTheme();
  initHotkeys();
  registerGlobalShortcuts();

  const root = document.getElementById('app');
  if (!root) throw new Error('DevBox: #app container is missing');
  clear(root);
  root.appendChild(h('div.app', null, sidebar.el, main));

  // Tools ask for app level overlays through events so they stay decoupled.
  document.addEventListener('devbox:palette', () => openCommandPalette());
  document.addEventListener('devbox:shortcuts', () => openShortcutsDialog());

  onRouteChange((route) => showRoute(route));
  showRoute(currentRoute());

  settings.subscribe((value, previous) => {
    // A few settings change how tools render; re-mount so they pick it up.
    if (value.density !== previous.density || value.timeZone !== previous.timeZone) {
      showRoute(currentRoute());
    }
  });
}

export { TOOLS, button, icon };
