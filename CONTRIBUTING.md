# Contributing to DevBox

Thanks for considering it. DevBox is small on purpose, and the constraints below are what keep it that
way — they are not negotiable-by-accident, they are the product.

## Ground rules

1. **No dependencies.** Not for the app, not for the tests, not for the build (there is no build).
   If you need a library, either the feature is out of scope or the library is worth reading and
   reimplementing in `src/lib/`. CI fails on any import that is not relative or a `node:` builtin.
2. **No build step.** What is in `src/` is what runs. No TypeScript compilation, no bundler, no JSX.
   Types are expressed as JSDoc, which editors understand and browsers ignore.
3. **`src/lib/` stays pure.** No DOM, no `window`, no I/O. If your logic needs those, split it.
4. **New logic comes with tests.** If it can be tested without a browser, it must be.
5. **Nothing leaves the machine.** Any change that introduces a network request to a third party will
   be declined unless the user explicitly triggers it and can see where it goes.

## Getting set up

```bash
git clone https://github.com/hope8hope/devbox.git
cd devbox
python serve.py     # or: npx serve .
```

Open <http://localhost:4321>. Edit a file, refresh. That is the whole loop.

Run the tests:

```bash
node tests/run.js         # Node 18+
node tests/run.js json    # just the JSON specs
```

…or open <http://localhost:4321/tests/> for the same specs in the browser.

## Adding a tool

1. Create `src/tools/<id>.js` exporting `meta` and `create(context)`:

   ```js
   export const meta = { id: 'lorem', name: 'Lorem', tagline: 'Placeholder text' };

   export function create(context) {
     return {
       el,                                    // root element
       actions: [],                           // header buttons
       shortcuts: [],                         // scoped key bindings
       onMount() {}, destroy() {},
     };
   }
   ```

2. Put the algorithm in `src/lib/<id>.js` — pure, tested, no DOM.
3. Add an entry to `src/tools/registry.js` (id, name, tagline, icon, keywords, loader).
4. If you need a new icon, draw it in `src/core/icons.js` — 24×24, stroke, `currentColor`.
5. Add specs in `tests/specs/<id>.test.js`.

The sidebar, command palette, dashboard card, routing and shortcut help all pick it up from the
registry. Nothing else needs editing.

## Style

- Modern JavaScript, ES modules, `const` by default.
- Two-space indent, single quotes, semicolons, trailing commas in multi-line literals. There is no
  linter; match the file you are in.
- JSDoc on exported functions, with real types. `@param {string} text` beats `@param text`.
- Comments explain **why**, not what. If a line needs a comment to say what it does, rename something.
- User-facing text is plain and specific: "Expected `:` after property name" beats "Parse error".

## Design

- Every tool needs an empty state, an error state, a copy button and a clear button.
- Errors say what is wrong *and* where, ideally with a way to jump to it.
- Never fake progress or success. If something is slow, show real progress; if it failed, say so.
- Respect `prefers-reduced-motion` and keep contrast readable in both themes.

## Pull requests

- One change per PR, with a short description of the problem it solves.
- Include a test for anything in `src/lib/` or `server/`.
- Run `node tests/run.js` before pushing; CI runs it on Node 18, 20 and 22.
- Screenshots are welcome for UI changes (see `docs/screenshots/README.md` for how the ones in the
  README were produced).

## Reporting bugs

Include the browser and version, what you pasted (redacted if it was sensitive), what you expected and
what happened. A failing spec is the most useful bug report there is.

## Security issues

Please do not open a public issue for a vulnerability — see [SECURITY.md](SECURITY.md).
