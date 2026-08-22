/**
 * A small, deliberately safe Markdown renderer.
 *
 * Supports the CommonMark/GFM subset developers actually type: headings, lists
 * (nested, ordered, task lists), fenced and inline code, blockquotes, tables,
 * horizontal rules, emphasis, strikethrough, links, images and autolinks.
 *
 * Raw HTML in the source is *escaped, never executed*. That is a feature: the
 * preview cannot be turned into an XSS vector by pasting somebody else's
 * README. URLs are restricted to a safe scheme allowlist for the same reason.
 *
 * @module lib/markdown
 */

const PLACEHOLDER = '\u0000';

/**
 * Escape the five characters that matter in HTML text and attributes.
 * @param {string} text
 * @returns {string}
 */
export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_SCHEME = /^(https?|mailto|tel|ftp):/i;
const SAFE_IMAGE_DATA = /^data:image\/(png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;

/**
 * Allow only URLs that cannot execute script.
 * @param {string} url
 * @param {{ image?: boolean }} [options]
 * @returns {string}
 */
export function sanitizeUrl(url, options = {}) {
  const value = String(url || '').trim().replace(/[\u0000-\u001f\u007f]/g, '');
  if (!value) return '';
  if (options.image && SAFE_IMAGE_DATA.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return SAFE_SCHEME.test(value) ? value : '';
  return value; // relative path, #anchor, //host
}

/**
 * Turn heading text into a GitHub-ish anchor slug.
 * @param {string} text
 * @returns {string}
 */
export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[`*_~[\]()#!]/g, '')
    .trim()
    .replace(/[^a-z0-9\u00c0-\uffff\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Inline formatting. Code spans and backslash escapes are stashed first so that
 * emphasis rules can never reach inside them.
 * @param {string} source
 * @returns {string}
 */
function inline(source) {
  /** @type {string[]} */
  const stash = [];
  const keep = (html) => {
    stash.push(html);
    return `${PLACEHOLDER}${stash.length - 1}${PLACEHOLDER}`;
  };

  let text = source;

  // Backslash escapes: \* \_ \# ...
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, (_, char) => keep(escapeHtml(char)));

  // Code spans, longest fence first so ``a ` b`` works.
  text = text.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _fence, code) =>
    keep(`<code>${escapeHtml(code.replace(/^ | $/g, ''))}</code>`),
  );

  // Images before links: ![alt](src "title")
  text = text.replace(
    /!\[([^\]]*)\]\(\s*<?([^\s)>]*)>?(?:\s+["']([^"']*)["'])?\s*\)/g,
    (match, alt, src, title) => {
      const safe = sanitizeUrl(src, { image: true });
      if (!safe) return escapeHtml(match);
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      return keep(`<img src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}"${titleAttr} loading="lazy">`);
    },
  );

  // Links: [text](href "title")
  text = text.replace(
    /\[([^\]]*)\]\(\s*<?([^\s)>]*)>?(?:\s+["']([^"']*)["'])?\s*\)/g,
    (match, label, href, title) => {
      const safe = sanitizeUrl(href);
      if (!safe) return escapeHtml(match);
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      const external = /^[a-z][a-z0-9+.-]*:/i.test(safe) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `${keep(`<a href="${escapeHtml(safe)}"${titleAttr}${external}>`)}${inline(label)}${keep('</a>')}`;
    },
  );

  // Autolinks: <https://example.com>, <a@b.com>
  text = text.replace(/<((?:https?|ftp|mailto):[^\s>]+)>/gi, (_, url) => {
    const safe = sanitizeUrl(url);
    if (!safe) return escapeHtml(url);
    return keep(
      `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`,
    );
  });
  text = text.replace(/<([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)>/g, (_, mail) =>
    keep(`<a href="mailto:${escapeHtml(mail)}">${escapeHtml(mail)}</a>`),
  );

  // Everything still raw is text.
  text = escapeHtml(text);

  // Emphasis (after escaping, so no tag can be forged).
  text = text
    .replace(/\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/___(?=\S)([\s\S]*?\S)___/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)([\s\S]*?\S)__/g, '<strong>$1</strong>')
    .replace(/(^|[^\w*])\*(?=\S)([\s\S]*?\S)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^\w_])_(?=\S)([\s\S]*?\S)_(?![\w_])/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>');

  // Hard line break: two trailing spaces or a trailing backslash.
  text = text.replace(/(?: {2,}|\\)\n/g, '<br>\n');

  // Restore stashed HTML.
  return text.replace(new RegExp(`${PLACEHOLDER}(\\d+)${PLACEHOLDER}`, 'g'), (_, index) => stash[Number(index)]);
}

/** @param {string} line @returns {number} */
function indentWidth(line) {
  let width = 0;
  for (const char of line) {
    if (char === ' ') width += 1;
    else if (char === '\t') width += 4;
    else break;
  }
  return width;
}

const RE = {
  fence: /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[^`]*$/,
  heading: /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/,
  hr: /^ {0,3}((?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/,
  quote: /^ {0,3}>[ \t]?/,
  bullet: /^([ \t]*)([-+*])[ \t]+(.*)$/,
  ordered: /^([ \t]*)(\d{1,9})([.)])[ \t]+(.*)$/,
  tableRow: /\|/,
  tableDivider: /^[ \t]*\|?[ \t]*:?-{1,}:?[ \t]*(\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/,
  task: /^\[([ xX])\][ \t]+/,
};

/**
 * @typedef {object} Heading
 * @property {number} level
 * @property {string} text
 * @property {string} id
 */

/**
 * @typedef {object} MarkdownResult
 * @property {string} html
 * @property {Heading[]} headings
 * @property {{ words: number, characters: number, lines: number, readingMinutes: number }} stats
 */

/**
 * Render Markdown to safe HTML.
 * @param {string} source
 * @returns {MarkdownResult}
 */
export function renderMarkdown(source) {
  const text = String(source || '').replace(/\r\n?/g, '\n');
  /** @type {Heading[]} */
  const headings = [];
  const usedIds = new Map();
  const html = renderBlocks(text.split('\n'), headings, usedIds);
  const words = (text.trim().match(/\S+/g) || []).length;
  return {
    html,
    headings,
    stats: {
      words,
      characters: text.length,
      lines: text === '' ? 0 : text.split('\n').length,
      readingMinutes: Math.max(1, Math.round(words / 220)),
    },
  };
}

/**
 * @param {string[]} lines
 * @param {Heading[]} headings
 * @param {Map<string, number>} usedIds
 * @returns {string}
 */
function renderBlocks(lines, headings, usedIds) {
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fence = RE.fence.exec(line);
    if (fence) {
      const marker = fence[1][0];
      const size = fence[1].length;
      const language = fence[2] || '';
      const body = [];
      i += 1;
      while (i < lines.length) {
        const closing = new RegExp(`^ {0,3}${marker === '`' ? '`' : '~'}{${size},}[ \\t]*$`).test(lines[i]);
        if (closing) {
          i += 1;
          break;
        }
        body.push(lines[i]);
        i += 1;
      }
      const cls = language ? ` class="language-${escapeHtml(language.toLowerCase())}"` : '';
      const label = language ? `<span class="md-code-lang">${escapeHtml(language)}</span>` : '';
      out.push(`<pre class="md-pre">${label}<code${cls}>${escapeHtml(body.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = RE.heading.exec(line);
    if (heading) {
      const level = heading[1].length;
      const raw = heading[2];
      const id = uniqueId(slugify(raw) || `heading-${headings.length + 1}`, usedIds);
      headings.push({ level, text: raw.replace(/[`*_~]/g, ''), id });
      out.push(`<h${level} id="${escapeHtml(id)}">${inline(raw)}</h${level}>`);
      i += 1;
      continue;
    }

    // Setext heading
    if (i + 1 < lines.length && line.trim() && /^ {0,3}(=+|-{2,})[ \t]*$/.test(lines[i + 1]) && !RE.bullet.test(line)) {
      const level = lines[i + 1].trim().startsWith('=') ? 1 : 2;
      const id = uniqueId(slugify(line) || `heading-${headings.length + 1}`, usedIds);
      headings.push({ level, text: line.trim(), id });
      out.push(`<h${level} id="${escapeHtml(id)}">${inline(line.trim())}</h${level}>`);
      i += 2;
      continue;
    }

    if (RE.hr.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    if (RE.quote.test(line)) {
      const body = [];
      while (i < lines.length && (RE.quote.test(lines[i]) || (lines[i].trim() && !isBlockStart(lines[i])))) {
        body.push(lines[i].replace(RE.quote, ''));
        i += 1;
      }
      out.push(`<blockquote>${renderBlocks(body, headings, usedIds)}</blockquote>`);
      continue;
    }

    // Table: a row of pipes followed by a divider row.
    if (RE.tableRow.test(line) && i + 1 < lines.length && RE.tableDivider.test(lines[i + 1])) {
      const header = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((cell) => {
        const left = cell.trim().startsWith(':');
        const right = cell.trim().endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        if (left) return 'left';
        return '';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && RE.tableRow.test(lines[i])) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      const th = header
        .map((cell, index) => `<th${align(aligns[index])}>${inline(cell.trim())}</th>`)
        .join('');
      const tb = rows
        .map(
          (row) =>
            `<tr>${header
              .map((_, index) => `<td${align(aligns[index])}>${inline((row[index] || '').trim())}</td>`)
              .join('')}</tr>`,
        )
        .join('');
      out.push(`<div class="md-table-wrap"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`);
      continue;
    }

    const bullet = RE.bullet.exec(line);
    const ordered = RE.ordered.exec(line);
    if (bullet || ordered) {
      const [list, next] = collectList(lines, i, headings, usedIds);
      out.push(list);
      i = next;
      continue;
    }

    // Paragraph
    const paragraph = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i]);
      i += 1;
    }
    if (paragraph.length) out.push(`<p>${inline(paragraph.join('\n'))}</p>`);
    else i += 1;
  }

  return out.join('\n');
}

/** @param {string} value @returns {string} */
function align(value) {
  return value ? ` style="text-align:${value}"` : '';
}

/** @param {string} line @returns {string[]} */
function splitRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (trimmed[i] === '|') {
      cells.push(current);
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current);
  return cells;
}

/**
 * @param {string} line
 * @returns {boolean}
 */
function isBlockStart(line) {
  return (
    RE.fence.test(line) ||
    RE.heading.test(line) ||
    RE.hr.test(line) ||
    RE.quote.test(line) ||
    RE.bullet.test(line) ||
    RE.ordered.test(line)
  );
}

/**
 * Collect one list (including nested lists and lazy continuation lines).
 * @param {string[]} lines
 * @param {number} start
 * @param {Heading[]} headings
 * @param {Map<string, number>} usedIds
 * @returns {[string, number]}
 */
function collectList(lines, start, headings, usedIds) {
  const first = RE.bullet.exec(lines[start]) || RE.ordered.exec(lines[start]);
  const isOrdered = !RE.bullet.test(lines[start]);
  const baseIndent = indentWidth(lines[start]);
  const startNumber = isOrdered ? Number(/** @type {RegExpExecArray} */ (first)[2]) : 1;
  /** @type {string[][]} */
  const items = [];
  let i = start;
  let loose = false;
  let pendingBlank = false;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      pendingBlank = true;
      i += 1;
      continue;
    }
    const indent = indentWidth(line);
    const bullet = RE.bullet.exec(line);
    const ordered = RE.ordered.exec(line);
    const isItem = Boolean(bullet || ordered);

    if (isItem && indent <= baseIndent + 1) {
      if (pendingBlank && items.length) loose = true;
      pendingBlank = false;
      const content = bullet ? bullet[3] : /** @type {RegExpExecArray} */ (ordered)[4];
      items.push([content]);
      i += 1;
      continue;
    }
    if (!items.length) break;
    if (indent > baseIndent || (!isItem && !pendingBlank)) {
      if (pendingBlank) {
        items[items.length - 1].push('');
        loose = true;
      }
      pendingBlank = false;
      const dedent = Math.min(indent, baseIndent + (isOrdered ? 3 : 2));
      items[items.length - 1].push(line.slice(dedent));
      i += 1;
      continue;
    }
    break;
  }

  const rendered = items
    .map((body) => {
      let content = body.join('\n');
      let taskHtml = '';
      const task = RE.task.exec(content);
      if (task) {
        const checked = task[1].toLowerCase() === 'x';
        taskHtml = `<input type="checkbox" disabled${checked ? ' checked' : ''}> `;
        content = content.slice(task[0].length);
      }
      const multiline = body.length > 1 && body.some((entry, index) => index > 0 && entry.trim());
      if (loose || multiline) {
        const inner = renderBlocks(content.split('\n'), headings, usedIds);
        // In a tight list the item's first paragraph is rendered inline, the
        // way CommonMark does it; a loose list keeps its <p> wrappers.
        const unwrapped = loose ? inner : inner.replace(/^<p>([\s\S]*?)<\/p>(\n|$)/, '$1$2');
        return `<li${taskHtml ? ' class="md-task"' : ''}>${taskHtml}${unwrapped}</li>`;
      }
      return `<li${taskHtml ? ' class="md-task"' : ''}>${taskHtml}${inline(content)}</li>`;
    })
    .join('\n');

  const tag = isOrdered ? 'ol' : 'ul';
  const startAttr = isOrdered && startNumber !== 1 ? ` start="${startNumber}"` : '';
  return [`<${tag}${startAttr}>\n${rendered}\n</${tag}>`, i];
}

/**
 * @param {string} base
 * @param {Map<string, number>} used
 * @returns {string}
 */
function uniqueId(base, used) {
  const count = used.get(base) || 0;
  used.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}
