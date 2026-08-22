/**
 * Screenshot helper — paste this into the browser console while DevBox is open.
 *
 * It serialises the live UI into an SVG <foreignObject>, rasterises that to a
 * canvas, and downloads a PNG. No dependencies, no headless browser, and what
 * you get is exactly what the app renders.
 *
 *   location.hash = '#/json';
 *   await capture('json');
 *
 * Resize the window to 1440x900 first to match the committed screenshots.
 */
window.capture = async function capture(name = 'devbox') {
  const files = ['tokens', 'base', 'layout', 'components', 'tools'];
  const css = (await Promise.all(files.map((file) => fetch(`/src/styles/${file}.css`).then((r) => r.text()))))
    .join('\n')
    // The clone is not the document root, so :root selectors need a class.
    .replace(/:root/g, '.dbroot');

  const app = document.querySelector('.app');
  const clone = app.cloneNode(true);

  // cloneNode copies attributes, not the live value of form controls.
  const live = app.querySelectorAll('textarea, input, select');
  const copies = clone.querySelectorAll('textarea, input, select');
  live.forEach((source, index) => {
    const copy = copies[index];
    if (!copy) return;
    if (copy.tagName === 'TEXTAREA') {
      copy.textContent = source.value;
    } else if (copy.tagName === 'SELECT') {
      [...copy.options].forEach((option) => option.removeAttribute('selected'));
      const selected = copy.options[source.selectedIndex];
      if (selected) selected.setAttribute('selected', 'selected');
    } else {
      copy.setAttribute('value', source.value);
      if (source.checked) copy.setAttribute('checked', 'checked');
    }
  });

  const width = window.innerWidth;
  const height = window.innerHeight;
  const wrapper = document.createElement('div');
  wrapper.setAttribute('class', 'dbroot');
  for (const key of ['theme', 'accent', 'density']) {
    wrapper.setAttribute(`data-${key}`, document.documentElement.dataset[key] || '');
  }
  wrapper.setAttribute(
    'style',
    `width:${width}px;height:${height}px;overflow:hidden;` +
      `font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;`,
  );

  const style = document.createElement('style');
  style.textContent =
    `${css}\n.dbroot{background:var(--bg);color:var(--text);font-size:14px;line-height:1.55;}` +
    `\n.dbroot .app{height:${height}px;}`;
  wrapper.append(style, clone);

  const xml = new XMLSerializer().serializeToString(wrapper);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject width="100%" height="100%">${xml}</foreignObject></svg>`;

  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').drawImage(image, 0, 0);

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return `${name}.png (${blob.size} bytes)`;
};
