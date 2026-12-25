// Static file middleware with ETag and Cache-Control headers.
// Adapted from portalforge/src/server/static.mjs.

import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

export function createStaticMiddleware({ publicRoot }) {
  const root = path.resolve(publicRoot);

  return async function staticMiddleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      return next();
    }

    if (pathname.startsWith('/api/') || pathname === '/healthz') return next();

    let filePath = path.resolve(root, `.${pathname}`);
    if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden' }));
      return;
    }

    let body;
    try {
      const st = await stat(filePath);
      if (st.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
      body = await readFile(filePath);
    } catch (err) {
      if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') {
        // SPA fallback for /shared/<token> clean links if needed
        if (pathname.startsWith('/shared/')) {
          try {
            const indexBody = await readFile(path.join(root, 'index.html'));
            res.writeHead(200, {
              'content-type': 'text/html; charset=utf-8',
              'content-length': indexBody.length,
              'cache-control': 'no-cache',
            });
            res.end(req.method === 'HEAD' ? undefined : indexBody);
            return;
          } catch {
            return next();
          }
        }
        return next();
      }
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Internal Server Error' }));
      return;
    }

    const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
    if (req.headers?.['if-none-match'] === etag) {
      res.writeHead(304, { etag, 'cache-control': 'no-cache' });
      res.end();
      return;
    }

    res.writeHead(200, {
      'content-type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'content-length': body.length,
      'cache-control': 'no-cache',
      etag,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
}

export default createStaticMiddleware;
