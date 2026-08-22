#!/usr/bin/env node
/**
 * DevBox's optional CORS proxy.
 *
 * DevBox itself has no backend. This exists for one situation: you want to call
 * an API from the HTTP tool, and that API does not send CORS headers, so the
 * browser refuses to show you the response.
 *
 *     node server/proxy.mjs
 *
 * Then switch "Route requests through the proxy" on in DevBox settings.
 *
 * Because a proxy fetches URLs on somebody else's behalf, it is an SSRF engine
 * by construction. This one is deliberately paranoid:
 *
 *   - binds to 127.0.0.1 only, never 0.0.0.0;
 *   - resolves the hostname first and rejects every private, loopback,
 *     link-local, CGNAT, multicast or reserved address (see ssrf.mjs);
 *   - connects to the exact address it validated, so DNS cannot be re-pointed
 *     between the check and the connection (a rebinding attack);
 *   - follows redirects manually, re-validating every hop;
 *   - refuses non-http(s) schemes, caps request and response size, and times
 *     out;
 *   - strips hop-by-hop headers.
 *
 * Environment variables:
 *   DEVBOX_PROXY_PORT     default 8787
 *   DEVBOX_PROXY_HOST     default 127.0.0.1
 *   DEVBOX_ALLOWED_ORIGIN default http://localhost:4321,http://127.0.0.1:4321
 *   DEVBOX_ALLOWED_HOSTS  comma separated allowlist; when set nothing else is reachable
 *   DEVBOX_ALLOWED_PORTS  comma separated port allowlist
 *   DEVBOX_ALLOW_PRIVATE  set to 1 to allow private addresses (development only!)
 *   DEVBOX_MAX_BODY       max response bytes, default 10485760
 *   DEVBOX_TIMEOUT_MS     default 30000
 *
 * @module server/proxy
 */

import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import { checkTarget } from './ssrf.mjs';

export const VERSION = '1.0.0';

const PORT = Number(process.env.DEVBOX_PROXY_PORT || 8787);
const HOST = process.env.DEVBOX_PROXY_HOST || '127.0.0.1';
const MAX_BODY = Number(process.env.DEVBOX_MAX_BODY || 10 * 1024 * 1024);
const MAX_REQUEST_BODY = 2 * 1024 * 1024;
const TIMEOUT_MS = Number(process.env.DEVBOX_TIMEOUT_MS || 30000);
const MAX_REDIRECTS = 5;
const ALLOW_PRIVATE = process.env.DEVBOX_ALLOW_PRIVATE === '1';

const ALLOWED_ORIGINS = (process.env.DEVBOX_ALLOWED_ORIGIN ||
  'http://localhost:4321,http://127.0.0.1:4321,http://localhost:8080,http://127.0.0.1:8080')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

const ALLOWED_HOSTS = splitList(process.env.DEVBOX_ALLOWED_HOSTS);
const ALLOWED_PORTS = splitList(process.env.DEVBOX_ALLOWED_PORTS).map(Number).filter(Number.isFinite);

/** Headers a proxy must never forward. */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);

/** @param {string|undefined} value @returns {string[]} */
function splitList(value) {
  return (value || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * Resolve every A/AAAA record for a hostname.
 * @param {string} hostname
 * @returns {Promise<string[]>}
 */
async function resolveAll(hostname) {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

/**
 * @param {http.ServerResponse} res
 * @param {string|undefined} origin
 */
function setCors(res, origin) {
  const allowed = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  res.setHeader('Access-Control-Allow-Origin', allowed);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
}

/**
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(payload);
}

/**
 * Read a JSON request body with a hard size cap.
 * @param {http.IncomingMessage} req
 * @returns {Promise<any>}
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BODY) {
        reject(new Error('Request body is too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (error) {
        reject(new Error('Request body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Perform one validated hop.
 *
 * @param {string} targetUrl
 * @param {string} method
 * @param {Record<string, string>} headers
 * @param {string|undefined} body
 * @param {number} depth
 * @returns {Promise<{ status: number, headers: Record<string, string|string[]>, body: Buffer, url: string, redirected: boolean }>}
 */
async function fetchOnce(targetUrl, method, headers, body, depth = 0) {
  const check = await checkTarget(targetUrl, {
    resolve: resolveAll,
    allowPrivate: ALLOW_PRIVATE,
    allowedHosts: ALLOWED_HOSTS,
    allowedPorts: ALLOWED_PORTS,
  });
  if (!check.ok) {
    const error = new Error(check.error);
    /** @type {any} */ (error).status = check.status;
    throw error;
  }

  const url = check.url;
  const address = check.addresses[0];
  const transport = url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const request = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers: { ...headers, host: url.host },
        timeout: TIMEOUT_MS,
        // Connect to the address that was just validated. Without this a
        // hostile DNS server could answer differently for the real connection
        // than it did for the check above.
        lookup: ALLOW_PRIVATE
          ? undefined
          : (hostname, options, callback) => {
              const family = address && address.includes(':') ? 6 : 4;
              if (options && options.all) callback(null, [{ address, family }]);
              else callback(null, address, family);
            },
      },
      (response) => {
        const status = response.statusCode || 0;
        const location = response.headers.location;
        if (status >= 300 && status < 400 && location) {
          response.resume();
          if (depth >= MAX_REDIRECTS) {
            reject(Object.assign(new Error(`More than ${MAX_REDIRECTS} redirects`), { status: 508 }));
            return;
          }
          const next = new URL(location, url).href;
          // 303, and 301/302 on POST, become GET without a body.
          const nextMethod = status === 303 || ((status === 301 || status === 302) && method === 'POST') ? 'GET' : method;
          const nextBody = nextMethod === 'GET' ? undefined : body;
          fetchOnce(next, nextMethod, headers, nextBody, depth + 1)
            .then((result) => resolve({ ...result, redirected: true }))
            .catch(reject);
          return;
        }

        /** @type {Buffer[]} */
        const chunks = [];
        let size = 0;
        response.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY) {
            response.destroy();
            reject(Object.assign(new Error(`Response is larger than ${MAX_BODY} bytes`), { status: 502 }));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () =>
          resolve({
            status,
            headers: /** @type {any} */ (response.headers),
            body: Buffer.concat(chunks),
            url: url.href,
            redirected: depth > 0,
          }),
        );
        response.on('error', reject);
      },
    );

    request.on('timeout', () => {
      request.destroy(Object.assign(new Error(`No response within ${TIMEOUT_MS}ms`), { status: 504 }));
    });
    request.on('error', (error) => reject(Object.assign(error, { status: /** @type {any} */ (error).status || 502 })));
    if (body) request.write(body);
    request.end();
  });
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  setCors(res, origin);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const path = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && (path === '/health' || path === '/')) {
    sendJson(res, 200, {
      ok: true,
      name: 'devbox-proxy',
      version: VERSION,
      allowPrivate: ALLOW_PRIVATE,
      allowedHosts: ALLOWED_HOSTS.length ? ALLOWED_HOSTS : 'any public host',
      maxBodyBytes: MAX_BODY,
    });
    return;
  }

  if (req.method !== 'POST' || path !== '/proxy') {
    sendJson(res, 404, { error: 'POST /proxy or GET /health' });
    return;
  }

  // Only the origins we know about may drive this proxy from a browser.
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    sendJson(res, 403, { error: `Origin ${origin} is not allowed. Set DEVBOX_ALLOWED_ORIGIN to change that.` });
    return;
  }

  let payload;
  try {
    payload = await readJsonBody(req);
  } catch (error) {
    sendJson(res, 400, { error: error instanceof Error ? error.message : 'Bad request' });
    return;
  }

  const method = String(payload.method || 'GET').toUpperCase();
  if (!/^[A-Z]{3,10}$/.test(method)) {
    sendJson(res, 400, { error: 'Invalid method' });
    return;
  }

  /** @type {Record<string, string>} */
  const headers = {};
  for (const [key, value] of Object.entries(payload.headers || {})) {
    if (HOP_BY_HOP.has(key.toLowerCase())) continue;
    if (typeof value !== 'string') continue;
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(key)) continue;
    if (/[\r\n]/.test(value)) continue; // header injection
    headers[key] = value;
  }
  headers['accept-encoding'] = 'identity';
  if (!headers['user-agent']) headers['user-agent'] = `devbox-proxy/${VERSION}`;

  const body = typeof payload.body === 'string' && payload.body.length ? payload.body : undefined;
  if (body) headers['content-length'] = String(Buffer.byteLength(body));

  const started = Date.now();
  try {
    const result = await fetchOnce(String(payload.url || ''), method, headers, body);
    const outgoing = { ...result.headers };
    for (const key of Object.keys(outgoing)) {
      if (HOP_BY_HOP.has(key.toLowerCase())) delete outgoing[key];
    }
    res.writeHead(result.status, {
      ...outgoing,
      'Content-Type': outgoing['content-type'] || 'application/octet-stream',
      'X-Devbox-Proxy-Time': String(Date.now() - started),
      'X-Devbox-Proxy-Url': result.url,
      'Access-Control-Allow-Origin': res.getHeader('Access-Control-Allow-Origin') || '*',
      'Access-Control-Expose-Headers': '*',
    });
    res.end(result.body);
    log(`${method} ${result.url} -> ${result.status} (${Date.now() - started}ms)`);
  } catch (error) {
    const status = /** @type {any} */ (error).status || 502;
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, status, { error: message });
    log(`${method} ${payload.url} -> blocked: ${message}`);
  }
});

/** @param {string} message */
function log(message) {
  process.stdout.write(`${new Date().toISOString()}  ${message}\n`);
}

server.listen(PORT, HOST, () => {
  log(`devbox-proxy ${VERSION} listening on http://${HOST}:${PORT}`);
  log(`  health   GET  http://${HOST}:${PORT}/health`);
  log(`  proxy    POST http://${HOST}:${PORT}/proxy`);
  if (ALLOW_PRIVATE) {
    log('  WARNING: DEVBOX_ALLOW_PRIVATE=1 — private and loopback addresses are reachable.');
  }
});

process.on('SIGINT', () => {
  log('shutting down');
  server.close(() => process.exit(0));
});
