/**
 * Inline SVG icon set — drawn here rather than pulled from an icon package,
 * because DevBox ships no dependencies.
 *
 * Every icon is a 24x24 stroke drawing that inherits `currentColor`.
 *
 * @module core/icons
 */

import { svg } from './dom.js';

/**
 * @typedef {object} IconDefinition
 * @property {string[]} paths
 * @property {[string, Record<string, number|string>][]} [shapes] Extra primitives.
 */

/** @type {Record<string, IconDefinition>} */
export const ICONS = {
  dashboard: {
    paths: [],
    shapes: [
      ['rect', { x: 3, y: 3, width: 7.5, height: 7.5, rx: 1.5 }],
      ['rect', { x: 13.5, y: 3, width: 7.5, height: 7.5, rx: 1.5 }],
      ['rect', { x: 3, y: 13.5, width: 7.5, height: 7.5, rx: 1.5 }],
      ['rect', { x: 13.5, y: 13.5, width: 7.5, height: 7.5, rx: 1.5 }],
    ],
  },
  json: {
    paths: [
      'M9 4c-2.2 0-3 1-3 3v2c0 1.6-.8 2.6-2 3 1.2.4 2 1.4 2 3v2c0 2 .8 3 3 3',
      'M15 4c2.2 0 3 1 3 3v2c0 1.6.8 2.6 2 3-1.2.4-2 1.4-2 3v2c0 2-.8 3-3 3',
    ],
  },
  jwt: {
    paths: ['M14.5 10.5 21 4M18 7l2 2M16.5 8.5l2 2'],
    shapes: [['circle', { cx: 8.5, cy: 15.5, r: 4.5 }]],
  },
  base64: {
    paths: ['M7 8h2v8H7zM7 8h2M7 16h2M15 8h2v8h-2zM15 8h2M15 16h2', 'M11.5 9.5v0M11.5 14.5v0'],
    shapes: [['rect', { x: 2.5, y: 4.5, width: 19, height: 15, rx: 2.5 }]],
  },
  url: {
    paths: [
      'M10.5 13.5a4 4 0 0 0 5.7 0l2.6-2.6a4 4 0 0 0-5.7-5.7l-1.5 1.5',
      'M13.5 10.5a4 4 0 0 0-5.7 0l-2.6 2.6a4 4 0 0 0 5.7 5.7l1.5-1.5',
    ],
  },
  regex: {
    paths: ['M12 4v8M8.5 6l7 4M15.5 6l-7 4'],
    shapes: [['circle', { cx: 7, cy: 17.5, r: 1.6, fill: 'currentColor', stroke: 'none' }]],
  },
  uuid: {
    paths: [
      'M4 12a8 8 0 0 1 16 0',
      'M7 13.5a5 5 0 0 1 10 0c0 1.5-.3 3-.8 4.5',
      'M10 13.5a2 2 0 0 1 4 0c0 2.5-.5 4.5-1.2 6',
      'M6.2 18.5c.5-1.4.8-3 .8-4.5',
    ],
  },
  hash: {
    paths: ['M9.5 4 7.5 20M16.5 4l-2 16M4 9h16M3.5 15h16'],
  },
  timestamp: {
    paths: ['M12 7.5V12l3 2'],
    shapes: [['circle', { cx: 12, cy: 12, r: 8.5 }]],
  },
  http: {
    paths: ['M3.5 12h17', 'M12 3.5c2.4 2.3 3.8 5.4 3.8 8.5S14.4 18.2 12 20.5c-2.4-2.3-3.8-5.4-3.8-8.5S9.6 5.8 12 3.5Z'],
    shapes: [['circle', { cx: 12, cy: 12, r: 8.5 }]],
  },
  markdown: {
    paths: ['M6.5 15V9l3 3.5L12.5 9v6', 'M15.5 9v4.5M15.5 15l2.5-2.5M15.5 15L13 12.5'],
    shapes: [['rect', { x: 2.5, y: 5, width: 19, height: 14, rx: 2.5 }]],
  },
  qr: {
    paths: ['M14 14h3v3h-3zM19 14h1.5M14 19h3M19 19h1.5M19 16.5h1.5'],
    shapes: [
      ['rect', { x: 3.5, y: 3.5, width: 6.5, height: 6.5, rx: 1 }],
      ['rect', { x: 14, y: 3.5, width: 6.5, height: 6.5, rx: 1 }],
      ['rect', { x: 3.5, y: 14, width: 6.5, height: 6.5, rx: 1 }],
    ],
  },
  settings: {
    paths: ['M4 7h5M13 7h7M4 12h11M19 12h1M4 17h3M11 17h9'],
    shapes: [
      ['circle', { cx: 11, cy: 7, r: 2 }],
      ['circle', { cx: 17, cy: 12, r: 2 }],
      ['circle', { cx: 9, cy: 17, r: 2 }],
    ],
  },
  copy: {
    paths: ['M8 8V5.5A1.5 1.5 0 0 1 9.5 4h9A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H16'],
    shapes: [['rect', { x: 4, y: 8, width: 12, height: 12, rx: 1.5 }]],
  },
  check: { paths: ['m5 12.5 4.5 4.5L19 7'] },
  close: { paths: ['M6 6l12 12M18 6 6 18'] },
  trash: { paths: ['M4.5 7h15M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7M7 7l.8 11.4a1.6 1.6 0 0 0 1.6 1.6h5.2a1.6 1.6 0 0 0 1.6-1.6L17 7M10.5 11v5M13.5 11v5'] },
  reset: { paths: ['M4 5v5h5', 'M4.6 13a7.5 7.5 0 1 0 1.6-6.1L4 10'] },
  search: { paths: ['m16.5 16.5 4 4'], shapes: [['circle', { cx: 10.5, cy: 10.5, r: 6.5 }]] },
  chevronRight: { paths: ['m9.5 5 7 7-7 7'] },
  chevronDown: { paths: ['m5 9.5 7 7 7-7'] },
  arrowRight: { paths: ['M4 12h15M13 6l6 6-6 6'] },
  swap: { paths: ['M4 8h13l-3-3M20 16H7l3 3'] },
  sun: { paths: ['M12 2.5v2M12 19.5v2M4.5 12h-2M21.5 12h-2M6.2 6.2 4.8 4.8M19.2 19.2l-1.4-1.4M17.8 6.2l1.4-1.4M4.8 19.2l1.4-1.4'], shapes: [['circle', { cx: 12, cy: 12, r: 4.2 }]] },
  moon: { paths: ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z'] },
  monitor: { paths: ['M8.5 20h7M12 16.5V20'], shapes: [['rect', { x: 3, y: 4, width: 18, height: 12.5, rx: 2 }]] },
  download: { paths: ['M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 18.5v1a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1'] },
  upload: { paths: ['M12 15.5v-11M7.5 8.5 12 4l4.5 4.5M4.5 18.5v1a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-1'] },
  play: { paths: ['M8 5.5v13l11-6.5-11-6.5Z'] },
  plus: { paths: ['M12 5v14M5 12h14'] },
  minus: { paths: ['M5 12h14'] },
  external: { paths: ['M14 4h6v6M20 4l-8.5 8.5M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10'] },
  alert: { paths: ['M12 4.5 2.8 20h18.4L12 4.5ZM12 10v4.5M12 17.2v.1'] },
  info: { paths: ['M12 11v5.5M12 7.7v.1'], shapes: [['circle', { cx: 12, cy: 12, r: 8.5 }]] },
  shield: { paths: ['M12 3.5 5 6.2v5.3c0 4.2 2.8 7.4 7 9.1 4.2-1.7 7-4.9 7-9.1V6.2L12 3.5Z', 'm9 12 2.2 2.2L15.5 10'] },
  keyboard: { paths: ['M7 9.5h.1M11 9.5h.1M15 9.5h.1M17 9.5h.1M7 13h.1M9 16h6M17 13h.1M11 13h2'], shapes: [['rect', { x: 2.5, y: 5.5, width: 19, height: 13, rx: 2 }]] },
  terminal: { paths: ['m5 7 5 5-5 5M12.5 17H19'] },
  file: { paths: ['M13 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V9L13 3.5ZM13 3.5V9h5.5M8.5 13h7M8.5 16.5h5'] },
  clock: { paths: ['M12 7.5V12l3 2'], shapes: [['circle', { cx: 12, cy: 12, r: 8.5 }]] },
  filter: { paths: ['M4 6h16l-6.2 7.3v5.2l-3.6 2v-7.2L4 6Z'] },
  eye: { paths: ['M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z'], shapes: [['circle', { cx: 12, cy: 12, r: 2.8 }]] },
  history: { paths: ['M12 7.5V12l3.5 2M3.5 9V4.5M3.5 9h4.5'], shapes: [['circle', { cx: 12, cy: 12, r: 8.5 }]] },
  code: { paths: ['m8.5 8-4.5 4 4.5 4M15.5 8l4.5 4-4.5 4M13.5 5l-3 14'] },
  tree: { paths: ['M6 4v13a2 2 0 0 0 2 2h3M6 10h5M18 4.5h-4M18 11h-4M18 19h-4'] },
  lock: { paths: ['M8 10V7.5a4 4 0 0 1 8 0V10'], shapes: [['rect', { x: 4.5, y: 10, width: 15, height: 10, rx: 2 }]] },
};

/**
 * Build an icon element.
 * @param {keyof typeof ICONS | string} name
 * @param {{ size?: number, class?: string, strokeWidth?: number }} [options]
 * @returns {SVGElement}
 */
export function icon(name, options = {}) {
  const definition = ICONS[name] || ICONS.info;
  const size = options.size || 18;
  const node = svg(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': options.strokeWidth || 1.7,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
      class: `icon${options.class ? ` ${options.class}` : ''}`,
    },
    ...(definition.shapes || []).map(([tag, attrs]) => svg(tag, attrs)),
    ...definition.paths.map((d) => svg('path', { d })),
  );
  return node;
}
