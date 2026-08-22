/**
 * JWT decoder. Decoding only — this tool never claims a token is valid.
 * @module tools/jwt
 */

import { h, replace, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/toast.js';
import { truncate } from '../core/format.js';
import { decodeJwt, claimInfo, algInfo } from '../lib/jwt.js';
import { formatInZone, relativeTime, formatDuration, isoInZone } from '../lib/timestamp.js';
import { settings } from '../core/settings.js';
import { panel } from '../ui/panel.js';
import { editor } from '../ui/field.js';
import { button, copyButton } from '../ui/button.js';
import { codeView } from '../ui/code.js';
import { callout, emptyState, badge, errorBox } from '../ui/feedback.js';

export const meta = { id: 'jwt', name: 'JWT', tagline: 'Decode tokens locally' };

const SAMPLE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6ImRldmJveC0xIn0' +
  '.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkFkYSBMb3ZlbGFjZSIsInJvbGVzIjpbImFkbWluIl0sImlzcyI6Imh0dHBzOi8vYXV0aC5leGFtcGxlLmNvbSIsImF1ZCI6ImRldmJveCIsImlhdCI6MTcwMDAwMDAwMCwiZXhwIjoxNzAwMDAzNjAwfQ' +
  '.3Qm5x8QpZ9v1n0aKcYb2rT7wLe4sJd6HgFvXbNmPqRk';

/**
 * @param {import('./registry.js').ToolContext} context
 * @returns {import('./registry.js').ToolInstance}
 */
export function create(context) {
  const zone = settings.get().timeZone;
  /** @type {ReturnType<typeof decodeJwt>|null} */
  let result = null;

  const input = editor({
    placeholder: 'Paste a JWT here (a "Bearer " prefix is fine)…',
    'aria-label': 'JWT input',
    class: 'editor is-wrapped',
    oninput: () => schedule(),
  });

  const headerView = codeView({ language: 'json', wrapped: true });
  const payloadView = codeView({ language: 'json', wrapped: true });
  const summaryHost = h('div.stack-sm');
  const claimsHost = h('div');
  const signatureHost = h('div.stack-sm');

  const inputPanel = panel(
    {
      title: 'Token',
      icon: 'jwt',
      flush: true,
      tools: [
        button({
          icon: 'file',
          size: 'sm',
          variant: 'ghost',
          title: 'Insert a sample token',
          onClick: () => {
            input.value = SAMPLE;
            decode();
          },
        }),
        button({
          icon: 'trash',
          size: 'sm',
          variant: 'ghost',
          title: 'Clear',
          combo: 'mod+shift+backspace',
          onClick: () => clearAll(),
        }),
      ],
      footer: [h('span', { class: 'muted' }, 'Waiting for a token')],
    },
    input,
  );

  const headerPanel = panel(
    {
      title: 'Header',
      icon: 'code',
      flush: true,
      tools: [copyButton(() => headerView.get(), { title: 'Copy header JSON' })],
    },
    headerView.el,
  );

  const payloadPanel = panel(
    {
      title: 'Payload',
      icon: 'json',
      flush: true,
      tools: [copyButton(() => payloadView.get(), { title: 'Copy payload JSON', combo: 'mod+shift+c' })],
    },
    payloadView.el,
  );

  const detailPanel = panel({ title: 'Claims', icon: 'info' }, claimsHost);
  const signaturePanel = panel({ title: 'Signature', icon: 'lock' }, signatureHost);

  const el = h(
    'div.stack',
    { style: { height: '100%' } },
    callout(
      h(
        'span',
        null,
        'Decoding is ',
        h('strong', null, 'not'),
        ' verification. Anyone can read a JWT and anyone can write one; only checking the signature against the issuer’s key proves it is genuine. DevBox never does that, and never sends your token anywhere.',
      ),
      { tone: 'warning', title: 'This tool decodes, it does not verify' },
    ),
    h(
      'div',
      { class: 'split split-2', style: { minHeight: '0', flex: '1 1 auto' } },
      h('div.stack', { style: { minHeight: '0' } }, inputPanel.el, summaryHost),
      h(
        'div.stack',
        { style: { minHeight: '0' } },
        headerPanel.el,
        payloadPanel.el,
      ),
    ),
    h('div', { class: 'split split-2' }, detailPanel.el, signaturePanel.el),
  );

  const schedule = debounce(() => decode({ silent: true }), 180);

  /** @param {{ silent?: boolean }} [options] */
  function decode(options = {}) {
    const text = input.value.trim();
    if (!text) {
      result = null;
      render();
      return;
    }
    result = decodeJwt(text);
    if (result.ok && !options.silent) {
      // Only a fingerprint is remembered, never the token itself.
      context.recent.add(text.slice(0, 24), { label: describeToken(result.value) });
    }
    render();
  }

  function render() {
    if (!result) {
      inputPanel.setError(false);
      inputPanel.setFooter(h('span', { class: 'muted' }, 'Waiting for a token'));
      headerView.set('');
      payloadView.set('');
      replace(summaryHost);
      replace(
        claimsHost,
        emptyState({ icon: 'jwt', title: 'No token yet', hint: 'Paste a JWT to see its header, payload and timing.' }),
      );
      replace(signatureHost, h('p', { class: 'faint', style: { fontSize: 'var(--text-sm)' } }, 'The signature appears here once a token is decoded.'));
      return;
    }

    if (!result.ok) {
      inputPanel.setError(true);
      inputPanel.setFooter(h('div', { style: { width: '100%' } }, errorBox({ message: result.error, hint: result.hint })));
      headerView.set('');
      payloadView.set('');
      replace(summaryHost);
      replace(claimsHost, emptyState({ icon: 'alert', title: 'Could not decode', hint: result.error }));
      replace(signatureHost);
      return;
    }

    const value = result.value;
    inputPanel.setError(false);
    inputPanel.setFooter(
      badge(value.alg || 'no alg', { tone: value.alg === 'none' ? 'danger' : 'accent', icon: 'lock' }),
      value.kid ? badge(`kid: ${truncate(value.kid, 24)}`) : null,
      h('span', { class: 'muted' }, `${value.token.length} characters`),
    );

    headerView.set(JSON.stringify(value.header.value ?? {}, null, 2), 'json');
    payloadView.set(
      value.payload.value === undefined ? value.payload.text || '' : JSON.stringify(value.payload.value, null, 2),
      value.payload.value === undefined ? 'text' : 'json',
    );

    replace(summaryHost, ...renderSummary(value));
    replace(claimsHost, renderClaims(value));
    replace(signatureHost, ...renderSignature(value));
  }

  /**
   * @param {import('../lib/jwt.js').JwtDecoded} value
   * @returns {Node[]}
   */
  function renderSummary(value) {
    const timing = value.timing;
    const nodes = [];

    const status = timing.expired
      ? { tone: 'danger', label: 'Expired', detail: timing.exp ? `expired ${relativeTime(timing.exp)}` : '' }
      : timing.notYetValid
        ? { tone: 'warning', label: 'Not valid yet', detail: timing.nbf ? `valid ${relativeTime(timing.nbf)}` : '' }
        : timing.exp
          ? { tone: 'success', label: 'Within its lifetime', detail: `expires ${relativeTime(timing.exp)}` }
          : { tone: 'warning', label: 'No expiry', detail: 'this token never expires on its own' };

    nodes.push(
      h(
        'div',
        { class: 'panel', style: { padding: 'var(--space-3)' } },
        h(
          'div',
          { class: 'row wrap', style: { gap: '8px', marginBottom: '8px' } },
          badge(status.label, { tone: /** @type {any} */ (status.tone) }),
          h('span', { class: 'muted', style: { fontSize: 'var(--text-sm)' } }, status.detail),
        ),
        h(
          'dl.kv',
          null,
          ...timeRow('Issued at', timing.iat),
          ...timeRow('Expires at', timing.exp),
          ...timeRow('Not before', timing.nbf),
          ...(timing.lifetimeSeconds !== null
            ? [h('dt', null, 'Lifetime'), h('dd', null, formatDuration(timing.lifetimeSeconds))]
            : []),
          h('dt', null, 'Algorithm'),
          h('dd', null, `${value.alg || '—'} · ${algInfo(value.alg).name}`),
        ),
      ),
    );

    if (value.warnings.length) {
      nodes.push(
        callout(
          h('ul', { style: { paddingLeft: '16px', listStyle: 'disc' } }, ...value.warnings.map((w) => h('li', null, w))),
          { tone: value.alg === 'none' || timing.expired ? 'danger' : 'warning', title: 'Worth noticing' },
        ),
      );
    }
    return nodes;
  }

  /**
   * @param {string} label
   * @param {number|null} ms
   * @returns {Node[]}
   */
  function timeRow(label, ms) {
    if (ms === null) return [];
    return [
      h('dt', null, label),
      h(
        'dd',
        null,
        `${formatInZone(new Date(ms), zone)} `,
        h('span', { class: 'faint' }, `(${relativeTime(ms)})`),
      ),
    ];
  }

  /**
   * @param {import('../lib/jwt.js').JwtDecoded} value
   * @returns {Node}
   */
  function renderClaims(value) {
    const payload = value.payload.value;
    if (!payload || typeof payload !== 'object') {
      return emptyState({ icon: 'alert', title: 'No readable claims', hint: value.payload.error || 'The payload is not a JSON object.' });
    }
    const rows = Object.entries(payload).map(([key, claimValue]) => {
      const info = claimInfo(key);
      const isTime = info && info.time && typeof claimValue === 'number';
      return h(
        'tr',
        null,
        h('td', { class: 'cell-key' }, key),
        h(
          'td',
          null,
          h('div', { class: 'cell-mono' }, typeof claimValue === 'string' ? claimValue : JSON.stringify(claimValue)),
          isTime
            ? h('div', { class: 'faint', style: { fontSize: 'var(--text-xs)' } }, isoInZone(new Date(Number(claimValue) * 1000), zone))
            : null,
        ),
        h('td', { class: 'muted' }, info ? info.description : ''),
      );
    });
    return h(
      'table.table',
      null,
      h('thead', null, h('tr', null, h('th', null, 'Claim'), h('th', null, 'Value'), h('th', null, 'Meaning'))),
      h('tbody', null, ...rows),
    );
  }

  /**
   * @param {import('../lib/jwt.js').JwtDecoded} value
   * @returns {Node[]}
   */
  function renderSignature(value) {
    const info = algInfo(value.alg);
    return [
      h(
        'dl.kv',
        null,
        h('dt', null, 'Algorithm'),
        h('dd', null, value.alg || '—'),
        h('dt', null, 'Type'),
        h('dd', null, info.kind),
        h('dt', null, 'Key id'),
        h('dd', null, value.kid || '—'),
        h('dt', null, 'Bytes'),
        h('dd', null, value.signature.bytes ? String(value.signature.bytes.length) : '0'),
      ),
      h('div.divider'),
      h('div.field-label', null, 'Base64url'),
      h('div', { class: 'cell-mono', style: { wordBreak: 'break-all', color: 'var(--text-muted)' } }, value.signature.raw || '(empty)'),
      h(
        'p',
        { class: 'faint', style: { fontSize: 'var(--text-xs)', marginTop: '8px' } },
        info.kind === 'symmetric'
          ? 'Verifying this signature needs the shared secret. Do not paste production secrets into any web tool.'
          : info.kind === 'asymmetric'
            ? 'Verify it against the issuer’s public key (usually from its JWKS endpoint).'
            : 'There is nothing here to verify.',
      ),
    ];
  }

  /**
   * @param {import('../lib/jwt.js').JwtDecoded} value
   * @returns {string}
   */
  function describeToken(value) {
    const payload = /** @type {any} */ (value.payload.value) || {};
    return `${value.alg || '?'} · ${payload.sub || payload.iss || 'token'}`;
  }

  function clearAll() {
    input.value = '';
    result = null;
    render();
    input.focus();
  }

  const initial = context.params.get('token');
  if (initial) input.value = initial;

  return {
    el,
    actions: [
      button({ label: 'Decode', icon: 'play', variant: 'primary', size: 'sm', combo: 'mod+enter', onClick: () => decode() }),
      button({ label: 'Clear', icon: 'trash', size: 'sm', onClick: () => clearAll() }),
    ],
    shortcuts: [
      { combo: 'mod+enter', label: 'Decode', allowInInput: true, run: () => decode() },
      {
        combo: 'mod+shift+c',
        label: 'Copy payload',
        allowInInput: true,
        run: async () => {
          const text = payloadView.get();
          if (!text) {
            toast('Nothing to copy yet', { type: 'error' });
            return;
          }
          const { copyText } = await import('../core/clipboard.js');
          toast((await copyText(text)) ? 'Payload copied' : 'Could not copy', { type: 'success' });
        },
      },
      { combo: 'mod+shift+backspace', label: 'Clear', allowInInput: true, run: () => clearAll() },
    ],
    onMount() {
      render();
      if (input.value) decode();
      input.focus();
    },
  };
}
