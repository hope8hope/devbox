/**
 * The whole "framework": a hyperscript helper and a few DOM utilities.
 *
 * DevBox tools build their DOM once and then mutate the specific nodes they own.
 * That is fast, debuggable, and needs no virtual DOM — which is why there isn't
 * one here.
 *
 * @module core/dom
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * @typedef {string | number | Node | null | undefined | false | Child[]} Child
 */

/**
 * Append children, flattening arrays and skipping empty values.
 * @param {Element | DocumentFragment} parent
 * @param {Child} child
 */
export function append(parent, child) {
  if (child === null || child === undefined || child === false || child === '') return;
  if (Array.isArray(child)) {
    for (const entry of child) append(parent, entry);
    return;
  }
  if (child instanceof Node) {
    parent.appendChild(child);
    return;
  }
  parent.appendChild(document.createTextNode(String(child)));
}

/**
 * Resolve a `class` value that may be a string, array or condition map.
 * @param {unknown} value
 * @returns {string}
 */
function classNames(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter(Boolean).join(' ');
  if (typeof value === 'object') {
    return Object.entries(value)
      .filter(([, enabled]) => Boolean(enabled))
      .map(([name]) => name)
      .join(' ');
  }
  return String(value);
}

/**
 * Create an element.
 *
 * ```js
 * h('button.primary', { onclick: run, disabled: busy }, icon('play'), 'Run')
 * ```
 *
 * Supported props: `class` (string/array/object), `style` (string/object),
 * `dataset`, `attrs`, `ref`, any `on*` handler, and anything else which is set
 * as a property when the element has one and as an attribute otherwise.
 *
 * @param {string} tag  Tag name, optionally with `.class` suffixes.
 * @param {Record<string, any> | null} [props]
 * @param {...Child} children
 * @returns {HTMLElement}
 */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const element = document.createElement(name || 'div');
  if (classes.length) element.className = classes.join(' ');
  applyProps(element, props);
  for (const child of children) append(element, child);
  return element;
}

/**
 * Create an SVG element (namespaced).
 * @param {string} tag
 * @param {Record<string, any> | null} [props]
 * @param {...Child} children
 * @returns {SVGElement}
 */
export function svg(tag, props, ...children) {
  const element = document.createElementNS(SVG_NS, tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') {
        element.addEventListener(key.slice(2), value);
      } else {
        element.setAttribute(key, String(value));
      }
    }
  }
  for (const child of children) append(element, child);
  return element;
}

/**
 * @param {HTMLElement} element
 * @param {Record<string, any> | null | undefined} props
 */
function applyProps(element, props) {
  if (!props) return;
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class' || key === 'className') {
      const resolved = classNames(value);
      element.className = element.className ? `${element.className} ${resolved}` : resolved;
    } else if (key === 'style') {
      if (typeof value === 'string') element.setAttribute('style', value);
      else Object.assign(element.style, value);
    } else if (key === 'dataset') {
      Object.assign(element.dataset, value);
    } else if (key === 'attrs') {
      for (const [attr, attrValue] of Object.entries(value)) {
        if (attrValue === null || attrValue === undefined || attrValue === false) continue;
        element.setAttribute(attr, String(attrValue));
      }
    } else if (key === 'ref' && typeof value === 'function') {
      value(element);
    } else if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2), value);
    } else if (key in element) {
      // Some IDL attributes are getter-only (input.list, for example), so fall
      // back to the content attribute rather than throwing.
      try {
        /** @type {any} */ (element)[key] = value;
      } catch {
        element.setAttribute(key, value === true ? '' : String(value));
      }
    } else {
      element.setAttribute(key, value === true ? '' : String(value));
    }
  }
}

/**
 * Create a document fragment.
 * @param {...Child} children
 * @returns {DocumentFragment}
 */
export function fragment(...children) {
  const frag = document.createDocumentFragment();
  for (const child of children) append(frag, child);
  return frag;
}

/**
 * Remove every child of a node.
 * @param {Element} node
 * @returns {Element}
 */
export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

/**
 * Replace a node's children.
 * @param {Element} node
 * @param {...Child} children
 * @returns {Element}
 */
export function replace(node, ...children) {
  clear(node);
  for (const child of children) append(node, child);
  return node;
}

/**
 * Add a listener and get a function that removes it.
 * @param {EventTarget} target
 * @param {string} type
 * @param {EventListenerOrEventListenerObject} handler
 * @param {AddEventListenerOptions | boolean} [options]
 * @returns {() => void}
 */
export function on(target, type, handler, options) {
  target.addEventListener(type, handler, options);
  return () => target.removeEventListener(type, handler, options);
}

/**
 * Toggle a class based on a condition.
 * @param {Element} element
 * @param {string} name
 * @param {boolean} enabled
 */
export function toggleClass(element, name, enabled) {
  element.classList.toggle(name, Boolean(enabled));
}

/**
 * Run a callback on the next animation frame, cancelling any pending one.
 * @returns {(callback: () => void) => void}
 */
export function createRafScheduler() {
  let handle = 0;
  return (callback) => {
    if (handle) cancelAnimationFrame(handle);
    handle = requestAnimationFrame(() => {
      handle = 0;
      callback();
    });
  };
}

/**
 * Debounce a function.
 * @template {(...args: any[]) => void} T
 * @param {T} fn
 * @param {number} delay
 * @returns {T & { cancel: () => void }}
 */
export function debounce(fn, delay) {
  let timer = 0;
  const wrapped = /** @type {any} */ (
    (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    }
  );
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}
