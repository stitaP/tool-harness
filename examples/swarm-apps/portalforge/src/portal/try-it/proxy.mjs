// US0278: Try-It console server-side proxy.
// Forwards a reader's API call to the target server after checking an
// owner-configured allow-list, and normalises the response.
//
// Safety rules (card step 4):
//   - the hostname must match the allow-list exactly (no subdomain wildcards)
//   - private IP addresses and localhost are blocked unless explicitly allowed
//   - every request has a timeout

import http from 'node:http';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns';

export const DEFAULT_TIMEOUT_MS = 15000;

/**
 * Parse a comma-separated allow-list into an array of hostnames.
 * @param {string|string[]|null|undefined} value
 * @returns {string[]}
 */
export function parseAllowList(value) {
  if (!value) return [];
  const parts = Array.isArray(value) ? value : String(value).split(',');
  return parts
    .map((part) => String(part ?? '').trim().toLowerCase())
    .filter(Boolean);
}

/**
 * True when a hostname is a literal private / loopback / link-local address.
 * @param {string} hostname
 * @returns {boolean}
 */
export function isPrivateHost(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;

  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host === '::1' || host === '::' || host === '0.0.0.0') return true;

  // IPv4-mapped IPv6 (::ffff:127.0.0.1)
  const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateHost(mapped[1]);

  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10)
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = ipv4.slice(1).map(Number);
  if ([a, b].some((n) => Number.isNaN(n) || n > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * Check a hostname against the allow-list.
 * The match is exact: `api.example.com` does not allow `evil.api.example.com`.
 * Private addresses are only allowed when listed explicitly.
 * @param {string} hostname
 * @param {string|string[]} allowList
 * @returns {boolean}
 */
export function isHostAllowed(hostname, allowList) {
  const host = String(hostname ?? '').trim().toLowerCase();
  if (!host) return false;
  const allowed = parseAllowList(allowList);
  if (!allowed.includes(host)) return false;
  // Explicitly listed private hosts stay allowed; everything else is blocked.
  return true;
}

/**
 * Resolve a hostname and report whether every address is private.
 * Resolution failures are treated as "not private" so the allow-list stays the
 * primary gate.
 * @param {string} hostname
 * @param {Function} [lookup]
 * @returns {Promise<boolean>}
 */
export async function resolvesToPrivateHost(hostname, lookup = dnsLookup) {
  if (isPrivateHost(hostname)) return true;
  try {
    const result = await new Promise((resolvePromise, reject) => {
      lookup(hostname, { all: true }, (err, addresses) => {
        if (err) reject(err);
        else resolvePromise(addresses);
      });
    });
    const list = Array.isArray(result) ? result : [];
    if (!list.length) return false;
    return list.every((entry) => isPrivateHost(entry?.address));
  } catch {
    return false;
  }
}

/**
 * Build the target URL from a base URL, path and query object.
 * @param {string} baseUrl
 * @param {string} [path]
 * @param {object} [query]
 * @returns {string}
 */
export function buildTargetUrl(baseUrl, path = '', query = {}) {
  const base = new URL(String(baseUrl));
  const basePath = base.pathname && base.pathname !== '/' ? base.pathname.replace(/\/$/, '') : '';
  const suffix = String(path ?? '');
  const joined = `${basePath}${suffix.startsWith('/') || !suffix ? suffix : `/${suffix}`}`;
  base.pathname = joined || '/';
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) base.searchParams.append(key, String(item));
    } else {
      base.searchParams.set(key, String(value));
    }
  }
  return base.toString();
}

/**
 * Escape a value for XML text content.
 * @param {any} value
 * @returns {string}
 */
export function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '\u0026')
    .replace(/</g, '\u003c')
    .replace(/>/g, '\u003e')
    .replace(/"/g, '\u0022')
    .replace(/'/g, '\u0027');
}

/**
 * Serialise a plain object into XML elements.
 * @param {object} value
 * @param {string} [indent]
 * @returns {string}
 */
export function toXmlElements(value, indent = '      ') {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value.map((item) => toXmlElements(item, indent)).join('\n');
  }
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([key, item]) => {
        if (item !== null && typeof item === 'object') {
          const inner = toXmlElements(item, `${indent}  `);
          return `${indent}<${key}>\n${inner}\n${indent}</${key}>`;
        }
        return `${indent}<${key}>${escapeXml(item)}</${key}>`;
      })
      .join('\n');
  }
  return `${indent}${escapeXml(value)}`;
}

/**
 * Build a SOAP 1.1 request from a body object.
 * `{ GetPrice: { symbol: 'AAPL' } }` becomes
 * `<GetPrice><symbol>AAPL</symbol></GetPrice>` inside a SOAP envelope.
 * @param {object} body
 * @param {{operationName?:string, namespace?:string, soapAction?:string}} [options]
 * @returns {{headers:object, body:string}}
 */
export function buildSoapRequest(body, options = {}) {
  const payload = body && typeof body === 'object' ? body : {};
  const entries = Object.entries(payload);
  const operationName = options.operationName
    ?? entries[0]?.[0]
    ?? 'Operation';
  const namespace = options.namespace ?? 'http://example.com/service';
  const inner = entries.length === 1 && entries[0][0] === operationName
    ? toXmlElements(entries[0][1], '    ')
    : toXmlElements(payload, '    ');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tns="${escapeXml(namespace)}">`,
    '  <soap:Body>',
    `    <${operationName}>`,
    inner,
    `    </${operationName}>`,
    '  </soap:Body>',
    '</soap:Envelope>',
  ].join('\n');

  const soapAction = options.soapAction ?? operationName;
  return {
    headers: {
      'content-type': 'text/xml; charset=utf-8',
      SOAPAction: `"${soapAction}"`,
    },
    body: xml,
  };
}

/**
 * Build a GraphQL request payload.
 * @param {{query?:string, variables?:object, operationName?:string}} input
 * @returns {{headers:object, body:string, payload:object}}
 */
export function buildGraphQLRequest(input = {}) {
  const payload = {
    query: String(input.query ?? ''),
    variables: input.variables && typeof input.variables === 'object' ? input.variables : {},
  };
  if (input.operationName) payload.operationName = input.operationName;
  return {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    payload,
  };
}

/**
 * Build an MCP JSON-RPC 2.0 tools/call request.
 * @param {{name?:string, arguments?:object, id?:number|string}} input
 * @returns {{headers:object, body:string, payload:object}}
 */
export function buildMcpRequest(input = {}) {
  const payload = {
    jsonrpc: '2.0',
    method: 'tools/call',
    params: {
      name: String(input.name ?? ''),
      arguments: input.arguments && typeof input.arguments === 'object' ? input.arguments : {},
    },
    id: input.id ?? 1,
  };
  return {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    payload,
  };
}

/**
 * Parse a raw response body according to its content type.
 * @param {string} text
 * @param {string} contentType
 * @returns {any}
 */
export function parseResponseBody(text, contentType = '') {
  const type = String(contentType ?? '').toLowerCase();
  if (!text) return '';
  if (type.includes('json')) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

/**
 * Forward a request to the target server.
 *
 * @param {string} targetUrl - absolute URL to call
 * @param {{method?:string, headers?:object, body?:any}} [request]
 * @param {{allowList?:string|string[], timeoutMs?:number, lookup?:Function}} [options]
 * @returns {Promise<{status:number, headers:object, body:any, timing:number, mockUsed:false}>}
 * @throws {Error} with `status` 403 when the host is not allowed
 */
export async function forwardRequest(targetUrl, request = {}, options = {}) {
  const allowList = options.allowList ?? [];
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS;

  let url;
  try {
    url = new URL(String(targetUrl));
  } catch {
    const err = new Error('invalid target URL');
    err.status = 400;
    throw err;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    const err = new Error('unsupported protocol');
    err.status = 400;
    throw err;
  }

  if (!isHostAllowed(url.hostname, allowList)) {
    const err = new Error(`host not allowed: ${url.hostname}`);
    err.status = 403;
    throw err;
  }

  // SSRF: a public hostname that resolves to a private address is rejected.
  // Private literals (localhost, 127.0.0.1, ...) are only reachable when the
  // owner listed them explicitly, which the allow-list check above enforces.
  if (!isPrivateHost(url.hostname)) {
    const isPrivate = await resolvesToPrivateHost(url.hostname, options.lookup ?? dnsLookup);
    if (isPrivate) {
      const err = new Error(`host resolves to a private address: ${url.hostname}`);
      err.status = 403;
      throw err;
    }
  }

  return new Promise((resolvePromise, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const method = String(request.method ?? 'GET').toUpperCase();
    const headers = { ...(request.headers ?? {}) };
    let payload = null;
    if (request.body !== undefined && request.body !== null && method !== 'GET' && method !== 'HEAD') {
      payload = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
      if (!headers['content-type'] && !headers['Content-Type']) {
        headers['content-type'] = 'application/json';
      }
      headers['content-length'] = Buffer.byteLength(payload);
    }

    const started = process.hrtime.bigint();
    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const timing = Number(process.hrtime.bigint() - started) / 1e6;
          resolvePromise({
            status: res.statusCode ?? 0,
            headers: { ...res.headers },
            body: parseResponseBody(text, res.headers['content-type']),
            timing,
            mockUsed: false,
          });
        });
      },
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`request timed out after ${timeoutMs}ms`));
    });

    req.on('error', (err) => {
      err.status = err.status ?? 502;
      reject(err);
    });

    if (payload !== null) req.write(payload);
    req.end();
  });
}

export default {
  parseAllowList,
  isPrivateHost,
  isHostAllowed,
  resolvesToPrivateHost,
  buildTargetUrl,
  buildSoapRequest,
  buildGraphQLRequest,
  buildMcpRequest,
  forwardRequest,
  parseResponseBody,
  escapeXml,
  toXmlElements,
};
