# Architecture

DevBox is a static, dependency-free web application. This document explains how the pieces fit
together and what the constraints are, so a change fits in rather than fights the grain.

## The shape of it

```
index.html ──> src/app.js ──> src/shell/*      (sidebar, palette, shortcut help)
                   │
                   ├──> src/core/*             (runtime services)
                   │
                   └──> src/tools/registry.js ──> src/tools/<id>.js   (dynamic import)
                                                       │
                                                       ├──> src/ui/*   (primitives)
                                                       └──> src/lib/*  (pure logic)
```

There is no framework and no virtual DOM. `src/core/dom.js` provides a hyperscript `h()` helper; tools
build their DOM once and then mutate the specific nodes they own. For an app of this size that is
faster to run, easier to debug in devtools, and far less code than a reactive layer would be.

## Layers

### `src/lib/` — pure logic

No DOM, no globals, no I/O. Every algorithm lives here: the JSON parser, the JWT decoder, the QR
encoder, MD5, the Markdown renderer, the SSRF address checks. Functions take values and return values,
using a `{ ok: true, value }` / `{ ok: false, error }` result shape rather than throwing, because every
one of these is fed untrusted user input where failure is expected, not exceptional.

This is the layer the test suite exercises. If a bug can be reproduced without a browser, it belongs in
a spec here.

### `src/core/` — runtime services

Thin wrappers around browser APIs, each doing one thing:

| Module | Responsibility |
| :-- | :-- |
| `dom.js` | `h()`, `svg()`, `replace()`, `debounce()` |
| `store.js` | 40-line observable store |
| `router.js` | hash routing (`#/json?input=…`) |
| `settings.js` | persisted preferences + theme application |
| `storage.js` | namespaced, failure-tolerant `localStorage` |
| `recent.js` | per-tool input history, size-capped and opt-out |
| `hotkeys.js` | scoped keyboard shortcuts (`mod` = Cmd/Ctrl) |
| `clipboard.js` | copy + download helpers with fallbacks |
| `toast.js`, `icons.js`, `format.js` | notifications, inline SVG icon set, display formatting |

`storage.js` never throws. Private browsing, disabled storage and quota errors all degrade to an
in-memory map, because a tool must not break just because a preference could not be saved.

### `src/ui/` — primitives

Buttons, fields, panels, tabs, modals, code views, the JSON tree, the key/value pair editor, the
dropzone, callouts, empty states, badges. Nothing here knows what a JWT is. If two tools need the same
widget, it moves here.

Two rules worth knowing:

- `codeView` and `highlightedText` build **elements with `textContent`**, never HTML strings. Syntax
  highlighting can therefore never inject markup.
- `pairEditor` creates and removes individual rows rather than re-rendering the list, so typing never
  loses focus or caret position.

### `src/tools/` — one module per tool

```js
export const meta = { id, name, tagline };
export function create(context) {
  return {
    el,          // the tool's root element
    actions,     // buttons rendered into the tool header
    shortcuts,   // scoped key bindings, registered on mount
    onMount,     // called after el is in the document
    destroy,     // called on navigation: clear timers, abort requests
  };
}
```

`context` provides `recent` (this tool's history), `navigate`, `params` (from the URL hash), `settings`
and `updateSettings`.

The shell handles everything else: it loads the module on demand, renders the header, registers and
disposes shortcuts, and calls `destroy()` when you navigate away. **Tools never import each other.**

`registry.js` is the single source of truth for the sidebar, the command palette, the dashboard cards
and the `Alt+N` shortcuts.

### `src/styles/` — the design system

| File | Contents |
| :-- | :-- |
| `tokens.css` | colour, type, spacing, radii, motion; dark and light palettes; five accents; density |
| `base.css` | reset, element defaults, scrollbars, focus rings, reduced-motion |
| `layout.css` | app shell, sidebar, tool header, panel grids, responsive rules |
| `components.css` | every primitive in `src/ui/` |
| `tools.css` | the handful of tool-specific styles (JSON tree, regex highlights, Markdown preview, QR stage) |

Theming is `data-theme` / `data-accent` / `data-density` on `<html>` plus CSS custom properties. A tiny
inline script in `index.html` applies the saved theme before first paint so the app never flashes.

## Data flow

State is deliberately local. A tool owns its own variables; there is no global store of tool data. The
only shared state is `settings`, an observable store that persists to `localStorage` and applies theme
changes as a side effect.

Routing is one-way: the hash changes → the shell tears down the current tool and mounts the next one.
Tools read `context.params` for deep links (`#/json?input=…`).

## Why these constraints

**No dependencies.** A tool you paste secrets into should be auditable end to end. Zero dependencies
means no transitive supply chain, no lockfile drift, and no `npm install` before you can read the code.
CI enforces it: any import that is not relative or a `node:` builtin fails the build.

**No build step.** The files in `src/` are the files the browser runs. There is no source map to chase
and no bundler configuration to understand. Clone, serve, done — and the app still works five years
from now when today's bundler is gone.

**Pure logic separated from UI.** It makes the interesting parts testable without a headless browser,
and it makes the tools thin enough to read in one sitting.

## Testing

`tests/harness.js` is a ~200 line runner with `describe`/`it`/`expect`, deep equality and async
support. The same specs run in two places:

- `node tests/run.js` — what CI uses, across Node 18/20/22.
- `/tests/` in a browser — the same files, with a UI, in a real engine.

Specs live in `tests/specs/*.test.js` and import directly from `src/lib/` and `server/`. Anything that
needs the DOM is generally a sign the logic should move into `lib/`.

## The optional proxy

`server/proxy.mjs` is the only server-side code, and it is opt-in. `server/ssrf.mjs` holds its address
validation and takes its DNS resolver by injection, which is why the guards can be unit-tested with a
stub resolver and no network. See the Security section of the README for what it defends against.
