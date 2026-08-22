# Screenshots

The PNGs beside this file are real captures of the running app at 1440×900, not mockups.

They are produced without any tooling: DevBox serialises its own DOM into an SVG `<foreignObject>`,
rasterises it to a canvas, and saves the result. That means anyone can regenerate them from a browser
console with no dependencies to install.

## Regenerating them

1. Serve DevBox and open it at 1440×900.
2. Paste `capture.js` (next to this file) into the browser console. It defines `capture(name)`.
3. Navigate to a tool, set up the state you want, then run `await capture('json')`.
4. The PNG is downloaded to your usual downloads folder; move it here.

```js
// after pasting capture.js
location.hash = '#/json';
await capture('json');
```

## Conventions

- 1440×900, dark theme, blue accent, comfortable density — except `light-theme.png`, which exists to
  show the light palette.
- Use the sample data built into each tool (the "insert sample" button in the panel header) so the
  screenshots stay reproducible and contain no personal data.
- Keep the file names in this directory in sync with the table in the root `README.md`.
