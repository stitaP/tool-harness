// US0258: Static file middleware for the PortalForge suite.
// Serves files from public/ with ETag and Cache-Control:
//   - hashed filename (a hash segment in the name) -> public, max-age=31536000, immutable
//   - HTML                                          -> no-cache
//   - everything else                               -> no-cache
// A missing file calls next() so the request falls through to the router.

import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_MAX_AGE_HASHED = 31536000; // 1 year, for content-hashed assets
export const DEFAULT_MAX_AGE_HTML = 0; // HTML is always revalidated

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

// A filename "has a hash" when its basename carries a hex segment of 8-64
// chars, e.g. app.0123456789abcdef.js or styles-a1b2c3d4.css.
const HASH_SEGMENT_RE = /[-_.][0-9a-f]{8,64}(?:\.[^.]+)?$/i;

/**
 * True when the filename contains a content-hash segment.
 * @param {string} filename
 * @returns {boolean}
 */
export function hasHashedName(filename) {
  return HASH_SEGMENT_RE.test(path.basename(filename));
}

/**
 * Cache-Control value for a served file.
 * @param {string} filePath
 * @param {{maxAgeHashed?:number, maxAgeHtml?:number}} [options]
 * @returns {string}
 */
export function cacheControlFor(filePath, { maxAgeHashed = DEFAULT_MAX_AGE_HASHED, maxAgeHtml = DEFAULT_MAX_AGE_HTML } = {}) {
  const base = path.basename(filePath);
  if (path.extname(base).toLowerCase() === '.html') {
    return maxAgeHtml > 0 ? `public, max-age=${maxAgeHtml}` : 'no-cache';
  }
  if (hasHashedName(base)) {
    return `public, max-age=${maxAgeHashed}, immutable`;
  }
  return 'no-cache';
}

/**
 * Create the static file middleware.
 *
 * @param {{publicRoot:string, maxAgeHashed?:number, maxAgeHtml?:number}} options
 * @returns {(req:import('node:http').IncomingMessage, res:import('node:http').ServerResponse, next:()=>void)=>Promise<void>}
 */
export function createStaticMiddleware({ publicRoot, maxAgeHashed = DEFAULT_MAX_AGE_HASHED, maxAgeHtml = DEFAULT_MAX_AGE_HTML } = {}) {
  if (!publicRoot) throw new Error('createStaticMiddleware needs a publicRoot');
  const root = path.resolve(publicRoot);

  return async function staticMiddleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      return next();
    }

    let filePath = path.resolve(root, `.${pathname}`);
    if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden' }));
      return;
    }

    let body;
    try {
      if ((await stat(filePath)).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      body = await readFile(filePath);
    } catch (error) {
      if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return next(); // fall through to the router
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal Server Error' }));
      return;
    }

    const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
    const cacheControl = cacheControlFor(filePath, { maxAgeHashed, maxAgeHtml });

    if (req.headers?.['if-none-match'] === etag) {
      res.writeHead(304, { etag, 'cache-control': cacheControl });
      res.end();
      return;
    }

    res.writeHead(200, {
      'content-type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'content-length': body.length,
      'cache-control': cacheControl,
      etag,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}

export default createStaticMiddleware;
