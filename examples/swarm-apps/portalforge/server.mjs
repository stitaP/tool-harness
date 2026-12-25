// NO REUSE: The card spec requires createSSEStream(res) returning {send, close}, which is incompatible with dineflow's SSEManager class pattern. The spec requires a per-connection helper, not a broadcast manager.
// US0251: ES module server entry point for PortalForge suite.
// US0258: Wire all routes (auth, media, projects, settings), static serving
//         with cache headers, the SSE endpoint and request logging.
// US0256: Serve the PWA and tool shells from public/ on the existing router.
// US0258: Wire all routes (auth, media, projects, settings), static serving
//         with cache headers, the SSE endpoint and request logging.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouter } from './src/server/router.mjs';
import { mountAllRoutes } from './src/server/routes/index.mjs';
import { createStaticMiddleware } from './src/server/static.mjs';
import { createEventHub } from './src/server/sse.mjs';
import { getDb } from './src/db/database.mjs';

const PUBLIC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'public');
const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'src');
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/**
 * Legacy static handler (kept for compatibility; US0258 static serving goes
 * through createStaticMiddleware, which adds ETag + cache headers and falls
 * through to the router on 404).
 */
export async function serveStatic(req, res, publicRoot = PUBLIC_ROOT) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'content-type': 'application/json', allow: 'GET, HEAD' });
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Bad Request' }));
    return;
  }

  let filePath = path.resolve(publicRoot, `.${pathname}`);
  if (filePath !== publicRoot && !filePath.startsWith(`${publicRoot}${path.sep}`)) {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Forbidden' }));
    return;
  }

  try {
    if ((await stat(filePath)).isDirectory()) filePath = path.join(filePath, 'index.html');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[path.extname(filePath)] ?? 'application/octet-stream',
      'content-length': body.length,
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error;
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  }
}

/**
 * Request logging middleware: one line per request with method, path, status
 * and duration. Never logs cookie values, authorization headers or request
 * bodies (in particular nothing from /api/settings).
 *
 * @param {(req:any, res:any, next:()=>void)=>void} nextHandler
 * @param {{log?:(line:string)=>void}} [options]
 * @returns {(req:any, res:any, next:()=>void)=>void}
 */
export function createRequestLogger(nextHandler, { log = console.log } = {}) {
  return function loggingMiddleware(req, res, next) {
    const started = process.hrtime.bigint();
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    let status = 200;
    const originalWriteHead = res.writeHead.bind(res);
    res.writeHead = (code, ...rest) => {
      status = Number(code) || status;
      return originalWriteHead(code, ...rest);
    };
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
      // Only method + path + status + duration: no cookies, no auth headers,
      // no request bodies (secrets live in /api/settings bodies).
      log(`${req.method ?? 'GET'} ${url.pathname} ${status} ${durationMs.toFixed(1)}ms`);
    });
    nextHandler(req, res, next);
  };
}

/**
 * Serve files from the uploads/ folder (screenshots and captures saved by the
 * Img tool) so the editor and the library can show the real images.
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} [uploadsRoot]
 * @returns {Promise<boolean>} true when the request was handled
 */
export async function serveUpload(req, res, uploadsRoot = path.resolve(process.cwd(), 'uploads')) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  if (!pathname.startsWith('/uploads/')) return false;
  const filePath = path.resolve(uploadsRoot, `.${pathname.slice('/uploads'.length)}`);
  if (filePath !== uploadsRoot && !filePath.startsWith(uploadsRoot + path.sep)) {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Forbidden' }));
    return true;
  }
  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'content-length': body.length,
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  }
  return true;
}

/**
 * Serve ES modules from src/ so browser pages can import shared modules
 * (e.g. the portal reference generators used by /portal/reference.html).
 *
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} [srcRoot]
 * @returns {Promise<boolean>} true when the request was handled
 */
export async function serveSourceModule(req, res, srcRoot = SRC_ROOT) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    return false;
  }
  if (!pathname.startsWith('/src/')) return false;

  const filePath = path.resolve(srcRoot, `.${pathname.slice('/src'.length)}`);
  if (filePath !== srcRoot && !filePath.startsWith(`${srcRoot}${path.sep}`)) {
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Forbidden' }));
    return true;
  }
  try {
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'content-length': body.length,
      'cache-control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error;
    return false;
  }
  return true;
}

/**
 * Build the PortalForge HTTP server: request logging -> SSE endpoint ->
 * static files (fall through on 404) -> router with all mounted API routes.
 *
 * @param {{db?:object, publicRoot?:string, log?:(line:string)=>void, eventHub?:object}} [options]
 * @returns {import('node:http').Server}
 */
export function createPortalForgeServer(options = {}) {
  const router = createRouter();
  const db = options.db ?? getDb();
  mountAllRoutes(router, { ...options, db });

  const staticMiddleware = createStaticMiddleware({
    publicRoot: options.publicRoot ?? PUBLIC_ROOT,
  });
  const eventHub = options.eventHub ?? createEventHub();

  const listener = createRequestLogger(async (req, res, next) => {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    // SSE endpoint: GET /api/events?streamId=:streamId
    if (req.method === 'GET' && url.pathname === '/api/events') {
      eventHub.handleRequest(req, res);
      return;
    }
    // src/ modules are served for browser pages that import shared modules.
    const handled = await serveSourceModule(req, res, options.srcRoot ?? SRC_ROOT);
    if (handled) return;
    // uploads/ holds the screenshots the Img tool captured.
    const servedUpload = await serveUpload(req, res, options.uploadsRoot);
    if (servedUpload) return;
    // Static files first; a miss falls through to the API router.
    staticMiddleware(req, res, () => router.listener(req, res));
  }, { log: options.log });

  const server = createServer(listener);
  server.eventHub = eventHub;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portArg = process.argv.find((arg) => arg.startsWith('--port='));
  const portIndex = process.argv.indexOf('--port');
  const portValue = portArg ? portArg.split('=')[1] : (portIndex >= 0 ? process.argv[portIndex + 1] : null);
  const port = Number(portValue ?? 4701);
  const server = createPortalForgeServer();
  server.listen(port, () => console.log(`PortalForge server listening on http://localhost:${port}`));
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}