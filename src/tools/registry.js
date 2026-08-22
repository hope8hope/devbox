/**
 * The tool catalogue.
 *
 * Every tool is an independent ES module loaded on demand. Adding one means
 * writing `src/tools/<id>.js` that exports `meta` and `create(context)`, then
 * adding an entry here — nothing else in the app needs to change.
 *
 * @module tools/registry
 */

/**
 * @typedef {object} ToolContext
 * @property {import('../core/recent.js').RecentList} recent
 * @property {(id: string, params?: Record<string, string>) => void} navigate
 * @property {URLSearchParams} params
 * @property {import('../core/settings.js').Settings} settings
 * @property {(patch: Partial<import('../core/settings.js').Settings>) => void} updateSettings
 */

/**
 * @typedef {object} ToolInstance
 * @property {HTMLElement} el
 * @property {import('../core/hotkeys.js').Binding[]} [shortcuts]
 * @property {HTMLElement[]} [actions]  Buttons rendered in the tool header.
 * @property {() => void} [onMount]
 * @property {() => void} [destroy]
 */

/**
 * @typedef {object} ToolEntry
 * @property {string} id
 * @property {string} name
 * @property {string} tagline
 * @property {string} icon
 * @property {string[]} keywords
 * @property {() => Promise<{ meta: object, create: (context: ToolContext) => ToolInstance }>} load
 */

/** @type {ToolEntry[]} */
export const TOOLS = [
  {
    id: 'dashboard',
    name: 'Dashboard',
    tagline: 'Everything at a glance',
    icon: 'dashboard',
    keywords: ['home', 'start', 'overview'],
    load: () => import('./dashboard.js'),
  },
  {
    id: 'json',
    name: 'JSON',
    tagline: 'Format, validate, explore',
    icon: 'json',
    keywords: ['format', 'pretty', 'minify', 'validate', 'tree', 'beautify'],
    load: () => import('./json.js'),
  },
  {
    id: 'jwt',
    name: 'JWT',
    tagline: 'Decode tokens locally',
    icon: 'jwt',
    keywords: ['token', 'jose', 'claims', 'bearer', 'auth', 'oauth'],
    load: () => import('./jwt.js'),
  },
  {
    id: 'base64',
    name: 'Base64',
    tagline: 'Encode and decode, text or files',
    icon: 'base64',
    keywords: ['encode', 'decode', 'b64', 'binary', 'data url'],
    load: () => import('./base64.js'),
  },
  {
    id: 'url',
    name: 'URL',
    tagline: 'Encode, decode, take apart',
    icon: 'url',
    keywords: ['percent', 'query', 'params', 'uri', 'escape'],
    load: () => import('./url.js'),
  },
  {
    id: 'regex',
    name: 'Regex',
    tagline: 'Test patterns against real text',
    icon: 'regex',
    keywords: ['regexp', 'match', 'pattern', 'capture', 'groups'],
    load: () => import('./regex.js'),
  },
  {
    id: 'uuid',
    name: 'UUID',
    tagline: 'Generate and inspect identifiers',
    icon: 'uuid',
    keywords: ['guid', 'v4', 'v7', 'random', 'id'],
    load: () => import('./uuid.js'),
  },
  {
    id: 'hash',
    name: 'Hash',
    tagline: 'Digest text and files',
    icon: 'hash',
    keywords: ['sha', 'md5', 'checksum', 'digest', 'sha256', 'fingerprint'],
    load: () => import('./hash.js'),
  },
  {
    id: 'timestamp',
    name: 'Timestamp',
    tagline: 'Unix time and human dates',
    icon: 'timestamp',
    keywords: ['epoch', 'unix', 'date', 'time', 'timezone', 'utc'],
    load: () => import('./timestamp.js'),
  },
  {
    id: 'http',
    name: 'HTTP',
    tagline: 'Build and send a request',
    icon: 'http',
    keywords: ['rest', 'api', 'curl', 'request', 'fetch', 'client'],
    load: () => import('./http.js'),
  },
  {
    id: 'markdown',
    name: 'Markdown',
    tagline: 'Write with a live preview',
    icon: 'markdown',
    keywords: ['md', 'preview', 'readme', 'editor'],
    load: () => import('./markdown.js'),
  },
  {
    id: 'qr',
    name: 'QR Code',
    tagline: 'Text or URL to a scannable code',
    icon: 'qr',
    keywords: ['barcode', 'qrcode', 'svg', 'png', 'scan'],
    load: () => import('./qr.js'),
  },
  {
    id: 'settings',
    name: 'Settings',
    tagline: 'Appearance, defaults, local data',
    icon: 'settings',
    keywords: ['preferences', 'theme', 'config', 'privacy', 'clear'],
    load: () => import('./settings.js'),
  },
];

/** Tools shown in the sidebar's main group (everything except Settings). */
export const PRIMARY_TOOLS = TOOLS.filter((tool) => tool.id !== 'settings');

/**
 * @param {string} id
 * @returns {ToolEntry|undefined}
 */
export function findTool(id) {
  return TOOLS.find((tool) => tool.id === id);
}

/**
 * Search tools by name, tagline or keyword.
 * @param {string} query
 * @returns {ToolEntry[]}
 */
export function searchTools(query) {
  const text = query.trim().toLowerCase();
  if (!text) return TOOLS;
  return TOOLS.map((tool) => {
    const haystacks = [tool.name.toLowerCase(), tool.tagline.toLowerCase(), ...tool.keywords];
    let score = 0;
    if (tool.name.toLowerCase().startsWith(text)) score += 100;
    if (tool.id.startsWith(text)) score += 80;
    for (const haystack of haystacks) {
      if (haystack.includes(text)) score += 20;
    }
    return { tool, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.tool);
}
