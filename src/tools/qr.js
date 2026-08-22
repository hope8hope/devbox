/**
 * QR code generator with SVG and PNG export.
 * @module tools/qr
 */

import { h, replace, clear, debounce } from '../core/dom.js';
import { toast } from '../core/toast.js';
import { downloadBlob, downloadText } from '../core/clipboard.js';
import { formatBytes, truncate } from '../core/format.js';
import { encodeQr, toSvg, ECC_LEVELS } from '../lib/qr.js';
import { panel } from '../ui/panel.js';
import { editor, numberInput, select, toggle } from '../ui/field.js';
import { button, copyButton, segmented } from '../ui/button.js';
import { badge, callout, emptyState, errorBox, stat } from '../ui/feedback.js';

export const meta = { id: 'qr', name: 'QR Code', tagline: 'Text or URL to a scannable code' };

const PRESETS = [
  { label: 'URL', value: 'https://example.com/devbox' },
  { label: 'Wi-Fi', value: 'WIFI:T:WPA;S:MyNetwork;P:supersecret;H:false;;' },
  { label: 'Email', value: 'mailto:hello@example.com?subject=DevBox' },
  { label: 'vCard', value: 'BEGIN:VCARD\nVERSION:3.0\nN:Lovelace;Ada\nEMAIL:ada@example.com\nEND:VCARD' },
  { label: 'Phone', value: 'tel:+15551234567' },
  { label: 'Geo', value: 'geo:51.5074,-0.1278' },
];

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  /** @type {'L'|'M'|'Q'|'H'} */
  let ecc = 'M';
  let scale = 8;
  let margin = 4;
  let dark = '#000000';
  let light = '#ffffff';
  /** @type {import('../lib/qr.js').QrCode|null} */
  let code = null;

  const source = editor({
    placeholder: 'Text or URL to encode…',
    'aria-label': 'Content to encode',
    class: 'editor is-wrapped',
    oninput: () => schedule(),
  });

  const stage = h('div.qr-stage');
  const infoHost = h('div');
  const errorHost = h('div');

  const eccSwitch = segmented(
    Object.values(ECC_LEVELS).map((level) => ({
      value: level.id,
      label: level.id,
      title: `${level.label} — recovers ${level.recovery} of the code`,
    })),
    ecc,
    (next) => {
      ecc = /** @type {any} */ (next);
      [...eccSwitch.children].forEach((child, index) =>
        child.classList.toggle('is-active', ['L', 'M', 'Q', 'H'][index] === ecc),
      );
      render();
    },
    { accent: true },
  );

  const scaleInput = numberInput({
    value: String(scale),
    min: '1',
    max: '40',
    style: { width: '76px' },
    oninput: () => {
      scale = Math.max(1, Math.min(40, Number(scaleInput.value) || 8));
      render();
    },
  });

  const marginInput = numberInput({
    value: String(margin),
    min: '0',
    max: '16',
    style: { width: '76px' },
    oninput: () => {
      margin = Math.max(0, Math.min(16, Number(marginInput.value) || 0));
      render();
    },
  });

  const darkInput = h('input', {
    type: 'color',
    value: dark,
    class: 'input',
    style: { width: '44px', padding: '2px', height: '30px' },
    'aria-label': 'Foreground colour',
    oninput: (event) => {
      dark = /** @type {HTMLInputElement} */ (event.target).value;
      render();
    },
  });

  const lightInput = h('input', {
    type: 'color',
    value: light,
    class: 'input',
    style: { width: '44px', padding: '2px', height: '30px' },
    'aria-label': 'Background colour',
    oninput: (event) => {
      light = /** @type {HTMLInputElement} */ (event.target).value;
      render();
    },
  });

  const inputPanel = panel(
    {
      title: 'Content',
      icon: 'code',
      flush: true,
      tools: [
        button({ icon: 'trash', size: 'sm', variant: 'ghost', title: 'Clear', onClick: () => clearAll() }),
      ],
      footer: [h('span', { class: 'muted' }, 'Empty')],
    },
    source,
  );

  const optionsPanel = panel(
    { title: 'Options', icon: 'settings' },
    h(
      'div.stack-sm',
      null,
      row('Error correction', eccSwitch, 'Higher levels survive more damage but hold less data.'),
      row('Module size', h('div', { class: 'row' }, scaleInput, h('span', { class: 'faint' }, 'px per module')), null),
      row('Quiet zone', h('div', { class: 'row' }, marginInput, h('span', { class: 'faint' }, 'modules')), '4 is the specified minimum — scanners need it.'),
      row('Colours', h('div', { class: 'row' }, darkInput, lightInput), 'Keep the contrast high or scanners will struggle.'),
      h(
        'div',
        { class: 'row wrap', style: { gap: '4px', marginTop: '4px' } },
        ...PRESETS.map((preset) =>
          button({
            label: preset.label,
            size: 'sm',
            variant: 'ghost',
            title: `Insert a ${preset.label} example`,
            onClick: () => {
              source.value = preset.value;
              render();
            },
          }),
        ),
      ),
    ),
  );

  const outputPanel = panel(
    {
      title: 'QR code',
      icon: 'qr',
      flush: true,
      tools: [
        button({
          icon: 'download',
          label: 'SVG',
          size: 'sm',
          variant: 'ghost',
          title: 'Download as SVG (vector)',
          onClick: () => downloadSvg(),
        }),
        button({
          icon: 'download',
          label: 'PNG',
          size: 'sm',
          variant: 'ghost',
          title: 'Download as PNG',
          combo: 'mod+shift+d',
          onClick: () => downloadPng(),
        }),
      ],
      footer: [h('span', { class: 'muted' }, 'Nothing encoded yet')],
    },
    h('div', { style: { height: '100%', display: 'flex', flexDirection: 'column' } }, stage, errorHost, infoHost),
  );

  const el = h(
    'div',
    { class: 'split split-2', style: { height: '100%', alignItems: 'start' } },
    h('div.stack', { style: { minHeight: '0' } }, inputPanel.el, optionsPanel.el),
    outputPanel.el,
  );

  /**
   * @param {string} label
   * @param {Node} control
   * @param {string|null} hint
   */
  function row(label, control, hint) {
    return h(
      'div.setting-row',
      { style: { padding: '8px 0' } },
      h(
        'div.setting-info',
        null,
        h('div.setting-name', null, label),
        hint ? h('div.setting-desc', null, hint) : null,
      ),
      h('div.setting-control', null, control),
    );
  }

  const schedule = debounce(() => render({ silent: true }), 160);

  /** @param {{ silent?: boolean }} [options] */
  function render(options = {}) {
    const text = source.value;
    replace(errorHost);
    clear(stage);
    if (!text) {
      code = null;
      inputPanel.setFooter(h('span', { class: 'muted' }, 'Empty — type something, or pick a preset'));
      outputPanel.setFooter(h('span', { class: 'muted' }, 'Nothing encoded yet'));
      stage.appendChild(
        emptyState({ icon: 'qr', title: 'Nothing to encode', hint: 'Type text or a URL on the left and the code appears here.' }),
      );
      replace(infoHost);
      return;
    }

    const result = encodeQr(text, { ecc });
    if (!result.ok) {
      code = null;
      inputPanel.setError(true);
      replace(errorHost, h('div', { style: { padding: 'var(--space-3)' } }, errorBox({ message: result.error })));
      outputPanel.setFooter(badge('Too much data', { tone: 'danger' }));
      replace(infoHost);
      return;
    }

    inputPanel.setError(false);
    code = result.value;
    const svg = toSvg(code, { scale, margin, dark, light, title: truncate(text, 40) });
    const frame = h('div.qr-frame', { style: { background: light } });
    frame.innerHTML = svg; // generated by us from a numeric matrix, never from user HTML
    stage.appendChild(frame);

    const bytes = new TextEncoder().encode(text).length;
    inputPanel.setFooter(
      h('span', { class: 'muted' }, `${text.length} characters · ${formatBytes(bytes)}`),
      badge(code.mode, { tone: 'accent', title: 'Encoding mode chosen automatically' }),
    );
    outputPanel.setFooter(
      badge(`Version ${code.version}`, { tone: 'accent' }),
      h('span', { class: 'muted' }, `${code.size}×${code.size} modules · level ${code.ecc} · mask ${code.mask}`),
    );

    // Measured on the payload, not the padded codeword stream — otherwise
    // every code would report 100%.
    const capacityUsed = Math.round((code.usedBits / code.capacityBits) * 100);
    replace(
      infoHost,
      h(
        'div',
        { style: { padding: '0 var(--space-3) var(--space-3)' } },
        h(
          'div.grid-stats',
          null,
          stat('Version', code.version),
          stat('Modules', `${code.size}²`),
          stat('Mode', code.mode),
          stat('Capacity used', `${capacityUsed}%`),
        ),
        capacityUsed > 92
          ? callout('This code is nearly full. Shorten the text or drop to a lower error correction level if you need room.', { tone: 'warning' })
          : null,
      ),
    );

    if (!options.silent) context.recent.add(text, { label: truncate(text, 50) });
  }

  function currentSvg() {
    if (!code) return '';
    return toSvg(code, { scale, margin, dark, light });
  }

  function downloadSvg() {
    if (!code) return toast('Nothing to download yet', { type: 'error' });
    downloadText('qr-code.svg', currentSvg(), 'image/svg+xml');
  }

  function downloadPng() {
    if (!code) return toast('Nothing to download yet', { type: 'error' });
    const size = (code.size + margin * 2) * scale;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return toast('Canvas is unavailable in this browser', { type: 'error' });
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = dark;
    for (let y = 0; y < code.size; y += 1) {
      for (let x = 0; x < code.size; x += 1) {
        if (code.modules[y][x]) ctx.fillRect((x + margin) * scale, (y + margin) * scale, scale, scale);
      }
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        toast('Could not create the PNG', { type: 'error' });
        return;
      }
      downloadBlob('qr-code.png', blob);
    }, 'image/png');
  }

  function clearAll() {
    source.value = '';
    inputPanel.setError(false);
    render();
    source.focus();
  }

  const initial = context.params.get('text');
  if (initial) source.value = initial;

  return {
    el,
    actions: [
      copyButton(() => currentSvg(), { label: 'Copy SVG', size: 'sm', title: 'Copy the SVG markup' }),
      button({ label: 'Download PNG', icon: 'download', variant: 'primary', size: 'sm', combo: 'mod+shift+d', onClick: () => downloadPng() }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Regenerate', allowInInput: true, run: () => render() },
      { combo: 'mod+shift+d', label: 'Download PNG', allowInInput: true, run: () => downloadPng() },
      { combo: 'mod+shift+s', label: 'Download SVG', allowInInput: true, run: () => downloadSvg() },
      {
        combo: 'mod+shift+c',
        label: 'Copy SVG markup',
        allowInInput: true,
        run: async () => {
          if (!code) return toast('Nothing to copy yet', { type: 'error' });
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(currentSvg())) ? 'SVG copied' : 'Could not copy', { type: 'success' });
        },
      },
      { combo: 'mod+shift+backspace', label: 'Clear', allowInInput: true, run: () => clearAll() },
    ],
    onMount() {
      if (!source.value) source.value = PRESETS[0].value;
      render({ silent: true });
      source.focus();
      source.select();
    },
  };
}
