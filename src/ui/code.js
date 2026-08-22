/**
 * Read-only code views with syntax highlighting.
 *
 * Tokens are turned into elements with `textContent`, never HTML strings, so
 * highlighted content cannot inject markup.
 *
 * @module ui/code
 */

import { h, clear } from '../core/dom.js';
import { tokenizeJson, tokenizeHeaders, HIGHLIGHT_LIMIT } from '../lib/highlight.js';

/**
 * @typedef {object} CodeViewHandle
 * @property {HTMLElement} el
 * @property {(text: string, language?: 'json'|'headers'|'text') => void} set
 * @property {(wrapped: boolean) => void} setWrapped
 * @property {() => string} get
 */

/**
 * @param {{ wrapped?: boolean, language?: 'json'|'headers'|'text' }} [options]
 * @returns {CodeViewHandle}
 */
export function codeView(options = {}) {
  const el = h('pre', { class: `code-view${options.wrapped ? ' is-wrapped' : ''}` });
  let current = '';
  let language = options.language || 'text';

  const render = () => {
    clear(el);
    if (!current) return;
    if (current.length > HIGHLIGHT_LIMIT || language === 'text') {
      el.textContent = current;
      return;
    }
    const tokens = language === 'json' ? tokenizeJson(current) : tokenizeHeaders(current);
    const frag = document.createDocumentFragment();
    for (const token of tokens) {
      if (token.type === 'plain') {
        frag.appendChild(document.createTextNode(token.value));
      } else {
        const span = document.createElement('span');
        span.className = `tok-${token.type}`;
        span.textContent = token.value;
        frag.appendChild(span);
      }
    }
    el.appendChild(frag);
  };

  return {
    el,
    set(text, nextLanguage) {
      current = text || '';
      if (nextLanguage) language = nextLanguage;
      render();
    },
    setWrapped(wrapped) {
      el.classList.toggle('is-wrapped', Boolean(wrapped));
    },
    get: () => current,
  };
}

/**
 * Render text with highlighted ranges (used by the regex tester).
 * @param {string} text
 * @param {{ text: string, matchIndex: number }[]} segments
 * @returns {DocumentFragment}
 */
export function highlightedText(text, segments) {
  const frag = document.createDocumentFragment();
  for (const segment of segments) {
    if (segment.matchIndex < 0) {
      frag.appendChild(document.createTextNode(segment.text));
    } else {
      const mark = document.createElement('mark');
      mark.className = `match-highlight${segment.matchIndex % 2 ? ' is-alt' : ''}`;
      mark.dataset.match = String(segment.matchIndex);
      mark.textContent = segment.text;
      frag.appendChild(mark);
    }
  }
  return frag;
}
