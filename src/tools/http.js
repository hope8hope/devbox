/**
 * A small HTTP request builder.
 *
 * The request goes to the address you type, from this page, with your browser's
 * normal CORS rules. That is stated in the UI before anything is sent.
 *
 * @module tools/http
 */

import { h, replace, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/toast.js';
import { formatBytes, formatMs, truncate } from '../core/format.js';
import { settings } from '../core/settings.js';
import {
  METHODS,
  BODY_TYPES,
  COMMON_HEADERS,
  buildRequest,
  sendRequest,
  statusClass,
  STATUS_TEXT,
  bodyKind,
  toCurl,
  destinationWarning,
  redactHeaders,
} from '../lib/http.js';
import { formatJson } from '../lib/json.js';
import { panel } from '../ui/panel.js';
import { editor, input as textInput, select } from '../ui/field.js';
import { button, copyButton } from '../ui/button.js';
import { codeView } from '../ui/code.js';
import { pairEditor } from '../ui/pairs.js';
import { tabs } from '../ui/tabs.js';
import { badge, callout, emptyState, errorBox } from '../ui/feedback.js';

export const meta = { id: 'http', name: 'HTTP', tagline: 'Build and send a request' };

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  /** @type {AbortController|null} */
  let inflight = null;
  /** @type {import('../lib/http.js').HttpResponse|null} */
  let lastResponse = null;

  const methodSelect = select(
    METHODS.map((value) => ({ value, label: value })),
    { value: 'GET', class: 'http-method', 'aria-label': 'Method', onchange: () => updateWarning() },
  );

  const urlInput = textInput({
    placeholder: 'https://api.example.com/v1/status',
    class: 'input http-url',
    'aria-label': 'Request URL',
    oninput: () => updateWarning(),
    onkeydown: (event) => {
      if (/** @type {KeyboardEvent} */ (event).key === 'Enter') send();
    },
  });

  const params = pairEditor({ keyPlaceholder: 'param', valuePlaceholder: 'value', onChange: () => updateWarning() });
  const headers = pairEditor({
    keyPlaceholder: 'Header',
    valuePlaceholder: 'value',
    suggestions: COMMON_HEADERS,
    initial: [{ key: 'Accept', value: 'application/json', enabled: true }],
    onChange: () => updateWarning(),
  });

  const bodyTypeSelect = select(
    BODY_TYPES.map((entry) => ({ value: entry.id, label: entry.label })),
    { value: 'none', style: { width: 'auto' }, onchange: () => updateBodyPlaceholder() },
  );
  const bodyEditor = editor({ placeholder: 'Request body…', class: 'editor is-wrapped' });

  const warningHost = h('div');
  const responseHost = h('div', { style: { height: '100%' } });
  const responseBody = codeView({ wrapped: true });
  const responseHeaders = codeView({ language: 'headers', wrapped: true });

  const sendButton = button({
    label: 'Send',
    icon: 'play',
    variant: 'primary',
    size: 'sm',
    combo: 'mod+enter',
    onClick: () => send(),
  });

  const requestTabs = tabs([
    {
      id: 'params',
      label: 'Query',
      render: () => h('div', { style: { padding: 'var(--space-3)' } }, params.el),
    },
    {
      id: 'headers',
      label: 'Headers',
      render: () => h('div', { style: { padding: 'var(--space-3)' } }, headers.el),
    },
    {
      id: 'body',
      label: 'Body',
      render: () =>
        h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
          h(
            'div',
            { class: 'row', style: { padding: 'var(--space-2) var(--space-3)', gap: 'var(--space-2)' } },
            h('span', { class: 'muted' }, 'Content type'),
            bodyTypeSelect,
            h('span', { class: 'spacer' }),
            button({
              label: 'Format JSON',
              icon: 'json',
              size: 'sm',
              variant: 'ghost',
              onClick: () => {
                const result = formatJson(bodyEditor.value, { indent: 2 });
                if (!result.ok) {
                  toast(`Not valid JSON: ${result.error.message}`, { type: 'error' });
                  return;
                }
                bodyEditor.value = result.value;
              },
            }),
          ),
          bodyEditor,
        ),
    },
  ]);

  const requestPanel = panel(
    {
      title: 'Request',
      icon: 'http',
      flush: true,
      tools: [
        button({
          icon: 'terminal',
          size: 'sm',
          variant: 'ghost',
          title: 'Copy as curl',
          onClick: () => copyAsCurl(),
        }),
        button({
          icon: 'trash',
          size: 'sm',
          variant: 'ghost',
          title: 'Reset the request',
          onClick: () => resetRequest(),
        }),
      ],
    },
    requestTabs.el,
  );

  const responsePanel = panel(
    {
      title: 'Response',
      icon: 'download',
      flush: true,
      tools: [
        copyButton(() => (lastResponse ? lastResponse.body : ''), { title: 'Copy response body', combo: 'mod+shift+c' }),
      ],
      footer: [h('span', { class: 'muted' }, 'No request sent yet')],
    },
    responseHost,
  );

  const el = h(
    'div.stack',
    { style: { height: '100%' } },
    h('div.http-bar', null, methodSelect, urlInput, sendButton),
    warningHost,
    h(
      'div',
      { class: 'split split-2', style: { flex: '1 1 auto', minHeight: '0' } },
      requestPanel.el,
      responsePanel.el,
    ),
  );

  function updateBodyPlaceholder() {
    const preset = BODY_TYPES.find((entry) => entry.id === bodyTypeSelect.value);
    bodyEditor.placeholder =
      bodyTypeSelect.value === 'json'
        ? '{\n  "hello": "world"\n}'
        : bodyTypeSelect.value === 'form'
          ? 'a=1&b=2'
          : preset && preset.id === 'none'
            ? 'This method is being sent without a body.'
            : 'Request body…';
  }

  function updateWarning() {
    const url = urlInput.value.trim();
    clear(warningHost);
    if (!url) {
      warningHost.appendChild(
        callout(
          'Requests are sent straight from this page to the address you type. DevBox has no server in the middle, so nothing is logged — but the destination does see your headers and body.',
          { tone: 'info', title: 'Where your request goes' },
        ),
      );
      return;
    }
    const built = buildRequest(collectSpec());
    if (!built.ok) {
      warningHost.appendChild(errorBox({ message: built.error }));
      return;
    }
    const destination = destinationWarning(built.value.url);
    warningHost.appendChild(
      callout(
        h(
          'div',
          null,
          h('div', null, destination || ''),
          built.value.warnings.length
            ? h(
                'ul',
                { style: { margin: '6px 0 0', paddingLeft: '18px', listStyle: 'disc' } },
                ...built.value.warnings.map((warning) => h('li', null, warning)),
              )
            : null,
        ),
        {
          tone: built.value.warnings.some((warning) => warning.includes('unencrypted') || warning.includes('credentials'))
            ? 'warning'
            : 'info',
          title: 'Before you send',
        },
      ),
    );
  }

  /** @returns {import('../lib/http.js').RequestSpec} */
  function collectSpec() {
    return {
      method: methodSelect.value,
      url: urlInput.value.trim(),
      params: params.get(),
      headers: headers.get(),
      body: bodyEditor.value,
      bodyType: bodyTypeSelect.value,
    };
  }

  async function send() {
    if (inflight) {
      inflight.abort();
      inflight = null;
      return;
    }
    const built = buildRequest(collectSpec());
    if (!built.ok) {
      toast(built.error, { type: 'error' });
      updateWarning();
      return;
    }

    const useProxy = settings.get().useProxy && settings.get().proxyUrl;
    inflight = new AbortController();
    setSending(true);
    replace(
      responseHost,
      h(
        'div.empty',
        null,
        h('div.empty-icon', null, icon('http', { size: 20 })),
        h('div.empty-title', null, `${built.value.method} ${truncate(built.value.url, 60)}`),
        h('div.empty-hint', null, useProxy ? 'Waiting for the local proxy…' : 'Waiting for a response…'),
      ),
    );

    const result = await sendRequest(built.value, {
      timeoutMs: 30000,
      signal: inflight.signal,
      proxyUrl: useProxy ? settings.get().proxyUrl : undefined,
    });
    inflight = null;
    setSending(false);

    if (!result.ok) {
      lastResponse = null;
      replace(
        responseHost,
        h(
          'div',
          { style: { padding: 'var(--space-3)' } },
          errorBox({ message: result.error, hint: result.hint }),
          h(
            'div',
            { style: { marginTop: '12px' } },
            callout(
              h(
                'div',
                null,
                h('div', null, 'A browser cannot read a cross-origin response unless the server allows it with CORS headers. That is a browser rule, not a DevBox limitation.'),
                h(
                  'div',
                  { style: { marginTop: '6px' } },
                  'For APIs you control, either enable CORS on the server or start the optional local proxy: ',
                  h('code', null, 'node server/proxy.mjs'),
                  ', then switch it on in Settings.',
                ),
              ),
              { tone: 'info', title: 'Blocked, or just offline?' },
            ),
          ),
        ),
      );
      responsePanel.setFooter(
        badge('Failed', { tone: 'danger' }),
        h('span', { class: 'muted' }, formatMs(result.durationMs)),
      );
      return;
    }

    lastResponse = result.value;
    renderResponse(result.value);
    context.recent.add(`${built.value.method} ${built.value.url}`, {
      label: `${result.value.status} · ${truncate(built.value.url, 44)}`,
      meta: {
        method: built.value.method,
        url: built.value.url,
        // Secrets are stripped before anything is written to disk.
        headers: redactHeaders(headers.get()),
      },
    });
  }

  /** @param {boolean} sending */
  function setSending(sending) {
    sendButton.replaceChildren(icon(sending ? 'close' : 'play', { size: 13 }), sending ? 'Cancel' : 'Send');
    sendButton.classList.toggle('btn-danger', sending);
    sendButton.classList.toggle('btn-primary', !sending);
  }

  /** @param {import('../lib/http.js').HttpResponse} response */
  function renderResponse(response) {
    const kind = bodyKind(response.contentType);
    let bodyText = response.body;
    if (kind === 'json') {
      const formatted = formatJson(response.body, { indent: 2 });
      if (formatted.ok) bodyText = formatted.value;
    }
    responseBody.set(bodyText, kind === 'json' ? 'json' : 'text');
    responseHeaders.set(response.headers.map(([key, value]) => `${key}: ${value}`).join('\n'), 'headers');

    const responseTabs = tabs([
      { id: 'body', label: 'Body', render: () => responseBody.el },
      { id: 'headers', label: `Headers (${response.headers.length})`, render: () => responseHeaders.el },
      {
        id: 'info',
        label: 'Info',
        render: () =>
          h(
            'dl.kv',
            { style: { padding: 'var(--space-3)' } },
            h('dt', null, 'Final URL'),
            h('dd', null, response.url),
            h('dt', null, 'Status'),
            h('dd', null, `${response.status} ${response.statusText || STATUS_TEXT[response.status] || ''}`),
            h('dt', null, 'Time'),
            h('dd', null, formatMs(response.durationMs)),
            h('dt', null, 'Size'),
            h('dd', null, formatBytes(response.size)),
            h('dt', null, 'Content type'),
            h('dd', null, response.contentType || '(none)'),
            h('dt', null, 'Redirected'),
            h('dd', null, response.redirected ? 'yes' : 'no'),
            h('dt', null, 'Sent via'),
            h('dd', null, response.via === 'proxy' ? 'local proxy' : 'this page, directly'),
          ),
      },
    ]);
    replace(responseHost, responseTabs.el);

    const tone = statusClass(response.status);
    responsePanel.setFooter(
      h(
        'span',
        { class: `status-chip status-${tone}` },
        String(response.status),
        ' ',
        response.statusText || STATUS_TEXT[response.status] || '',
      ),
      h(
        'span.response-meta',
        null,
        h('span', null, formatMs(response.durationMs)),
        h('span', null, formatBytes(response.size)),
        h('span', null, response.contentType ? truncate(response.contentType, 28) : 'no content type'),
        response.truncated ? badge('body truncated', { tone: 'warning' }) : null,
        response.via === 'proxy' ? badge('via proxy', { tone: 'info' }) : null,
      ),
    );
  }

  async function copyAsCurl() {
    const built = buildRequest(collectSpec());
    if (!built.ok) {
      toast(built.error, { type: 'error' });
      return;
    }
    const { copyText } = await import('../core/clipboard.js');
    toast((await copyText(toCurl(built.value))) ? 'curl command copied' : 'Could not copy', { type: 'success' });
  }

  function resetRequest() {
    methodSelect.value = 'GET';
    urlInput.value = '';
    params.set([]);
    headers.set([{ key: 'Accept', value: 'application/json', enabled: true }]);
    bodyTypeSelect.value = 'none';
    bodyEditor.value = '';
    lastResponse = null;
    replace(
      responseHost,
      emptyState({
        icon: 'http',
        title: 'No request sent yet',
        hint: 'Enter a URL and press Send. Ctrl/Cmd + Enter works from anywhere in this tool.',
      }),
    );
    responsePanel.setFooter(h('span', { class: 'muted' }, 'No request sent yet'));
    updateWarning();
    urlInput.focus();
  }

  const initialUrl = context.params.get('url');
  if (initialUrl) urlInput.value = initialUrl;

  return {
    el,
    actions: [
      button({ label: 'Copy as curl', icon: 'terminal', size: 'sm', onClick: () => copyAsCurl() }),
      settings.get().useProxy ? badge('proxy on', { tone: 'info', icon: 'shield' }) : null,
    ].filter(Boolean),
    shortcuts: [
      { combo: 'mod+enter', label: 'Send request', allowInInput: true, run: () => send() },
      { combo: 'mod+shift+r', label: 'Reset request', allowInInput: true, run: () => resetRequest() },
      {
        combo: 'mod+shift+c',
        label: 'Copy response body',
        allowInInput: true,
        run: async () => {
          if (!lastResponse) return toast('No response yet', { type: 'error' });
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(lastResponse.body)) ? 'Response copied' : 'Could not copy', { type: 'success' });
        },
      },
    ],
    onMount() {
      updateBodyPlaceholder();
      updateWarning();
      replace(
        responseHost,
        emptyState({
          icon: 'http',
          title: 'No request sent yet',
          hint: 'Enter a URL and press Send. Everything is sent from this page — DevBox has no server in between.',
        }),
      );
      urlInput.focus();
    },
    destroy() {
      if (inflight) inflight.abort();
    },
  };
}
