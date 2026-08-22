/**
 * A click-or-drop file input.
 * @module ui/dropzone
 */

import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { formatBytes } from '../core/format.js';

/**
 * @param {{ label?: string, hint?: string, accept?: string, multiple?: boolean, maxBytes?: number, onFiles: (files: File[]) => void, onError?: (message: string) => void }} options
 * @returns {{ el: HTMLElement, reset: () => void }}
 */
export function dropzone(options) {
  const picker = /** @type {HTMLInputElement} */ (
    h('input', {
      type: 'file',
      class: 'visually-hidden',
      accept: options.accept,
      multiple: options.multiple,
      onchange: () => {
        handle([...(picker.files || [])]);
        picker.value = '';
      },
    })
  );

  /** @param {File[]} files */
  const handle = (files) => {
    if (!files.length) return;
    if (options.maxBytes) {
      const tooBig = files.find((file) => file.size > /** @type {number} */ (options.maxBytes));
      if (tooBig) {
        const message = `"${tooBig.name}" is ${formatBytes(tooBig.size)}, larger than the ${formatBytes(options.maxBytes)} limit`;
        if (options.onError) options.onError(message);
        return;
      }
    }
    options.onFiles(options.multiple ? files : files.slice(0, 1));
  };

  const zone = h(
    'div.dropzone',
    {
      tabindex: '0',
      role: 'button',
      onclick: () => picker.click(),
      onkeydown: (event) => {
        const key = /** @type {KeyboardEvent} */ (event).key;
        if (key === 'Enter' || key === ' ') {
          event.preventDefault();
          picker.click();
        }
      },
      ondragover: (event) => {
        event.preventDefault();
        zone.classList.add('is-over');
      },
      ondragleave: () => zone.classList.remove('is-over'),
      ondrop: (event) => {
        event.preventDefault();
        zone.classList.remove('is-over');
        const dropEvent = /** @type {DragEvent} */ (event);
        handle([...(dropEvent.dataTransfer ? dropEvent.dataTransfer.files : [])]);
      },
    },
    icon('upload', { size: 20 }),
    h('span', null, options.label || 'Drop a file here, or click to choose'),
    options.hint ? h('span.faint', { style: { fontSize: 'var(--text-xs)' } }, options.hint) : null,
    picker,
  );

  return {
    el: zone,
    reset() {
      picker.value = '';
    },
  };
}
