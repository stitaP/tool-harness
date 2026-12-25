import http from 'node:http';
import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

// Parse --port argument
const args = process.argv.slice(2);
let port = 4702;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--port' && i + 1 < args.length) {
    port = parseInt(args[i + 1], 10);
    i++;
  }
}

// CONTENT_TYPES mapping for static file serving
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
 * @param {{maxAgeHashed?:number, maxAgeHtml?}} [options]
 * @returns {string}
 */
export function cacheControlFor(
  filePath,
  { maxAgeHashed = 31536000, maxAgeHtml = 0 } = {},
) {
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
 * Serves files from public/ with correct MIME types, ETag, and Cache-Control.
 * Missing files call next() so the request falls through to the router.
 * Falls back to index.html for client-side SPA routes.
 *
 * @param {{publicRoot:string, maxAgeHashed?, maxAgeHtml?}} options
 * @returns {(req:import('node:http').IncomingMessage, res:import('node:http').ServerResponse, next:()=>void)=>Promise<void>}
 */
export function createStaticMiddleware({
  publicRoot,
  maxAgeHashed = 31536000,
  maxAgeHtml = 0,
} = {}) {
  if (!publicRoot) throw new Error('createStaticMiddleware needs a publicRoot');
  const root = path.resolve(publicRoot);

  return async function staticMiddleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let pathname;
    try {
      pathname = decodeURIComponent(
        new URL(req.url ?? '/', 'http://localhost').pathname,
      );
      // Remove leading slash for file resolution; keep empty for root
    } catch {
      return next();
    }

    // For root path, serve index.html from root; otherwise strip leading slash
    let relPath = pathname;
    if (relPath === '/') relPath = 'index.html';
    else if (relPath.startsWith('/')) relPath = relPath.slice(1);

    let filePath = path.resolve(root, relPath);
    // Path traversal protection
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
    const cacheControl = cacheControlFor(filePath, {
      maxAgeHashed,
      maxAgeHtml,
    });

    if (req.headers?.['if-none-match'] === etag) {
      res.writeHead(304, { etag, 'cache-control': cacheControl });
      res.end();
      return;
    }

    res.writeHead(200, {
      'content-type':
        CONTENT_TYPES[path.extname(filePath).toLowerCase()] ??
        'application/octet-stream',
      'content-length': body.length,
      'cache-control': cacheControl,
      etag,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}

// Default static middleware pointing to ./public (relative to cwd)
const staticMiddleware = createStaticMiddleware({ publicRoot: './public' });

// Merged: /health and / kept from US0361 branch; /api/* and static middleware from main.
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  // API routes pass through - not intercepted by static handler
  if (url.pathname.startsWith('/api/')) {
    // Simple API handling - could be replaced with real router later
    if (req.method === 'GET' && url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('QuillDeck server running');
    return;
  }

  // Static file handling
  await staticMiddleware(req, res, () => {
    // Fall through - let other handlers deal with it
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  });
});

server.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
