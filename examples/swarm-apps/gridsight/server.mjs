import { createServer as createHttpServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { Router } from './src/http/router.mjs';
import { db } from './src/db/sqlite.mjs';
import { registerWorkbookRoutes } from './src/api/workbooks.mjs';
import { registerWorkbookDataRoutes } from './src/api/workbook-data.mjs';
import { registerWorkbookVersionRoutes } from './src/api/workbooks-versions.mjs';
import { registerAuthRoutes, sessionMiddleware, csrfMiddleware } from './src/api/auth.mjs';
import { registerLoginRoute } from './src/server/routes/auth.mjs';
import { getAuthStore } from './src/auth/auth.mjs';
import { registerConnectionRoutes } from './src/api/connections.mjs';
import { registerCommentRoutesServer } from './src/server/routes/comments.mjs';
import { registerShareRoutes, shareMiddleware } from './src/api/share.mjs';
import { registerInsightsRoutes } from './src/api/insights.mjs';
import { registerAnalyzeRoutes } from './src/api/analyze.mjs';
import { readOnlyGuard } from './src/auth/readonly-guard.mjs';

const PORT = Number(process.argv.find(arg => arg.startsWith('--port='))?.split('=')[1] ?? 4700);
const PUBLIC_DIR = fileURLToPath(new URL('./public', import.meta.url));
const ROOT_DIR = fileURLToPath(new URL('.', import.meta.url));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/manifest+json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.ts': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function serveStatic(res, pathname) {
  // Resolve inside public/ only; reject path traversal.
  // /src/... is served from the project root so browser ES modules can import
  // shared modules (e.g. /src/offline/workbook-cache.mjs) without a build step.
  const rel = normalize(pathname).replace(/^([/\\])+/, '');
  const base = rel.startsWith('src/') ? ROOT_DIR : PUBLIC_DIR;
  const filePath = join(base, rel);
  if (!filePath.startsWith(base) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    return false;
  }
  let body = readFileSync(filePath);
  // browsers cannot run TypeScript: shared src/*.ts modules are sent with their types stripped (Node's own stripper)
  if (extname(filePath).toLowerCase() === '.ts') body = Buffer.from(stripTypeScriptTypes(body.toString('utf8')));
  res.writeHead(200, {
    'content-type': MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'content-length': body.length,
  });
  res.end(body);
  return true;
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function logRequest(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.url} ${res.statusCode} ${duration}ms`);
  });
  next();
}

export function createServer() {
   const apiRouter = new Router();
   const authStore = getAuthStore();
   apiRouter.use(sessionMiddleware(authStore));
   apiRouter.use(csrfMiddleware());
   apiRouter.use(shareMiddleware(db));
   apiRouter.use(readOnlyGuard);
    registerWorkbookDataRoutes(apiRouter, db);
    registerWorkbookRoutes(apiRouter, db);
    registerWorkbookVersionRoutes(apiRouter, db);
   registerAuthRoutes(apiRouter, authStore);
   registerLoginRoute(apiRouter, authStore);
    registerConnectionRoutes(apiRouter);
    registerCommentRoutesServer(apiRouter, db);
       registerShareRoutes(apiRouter, db);
        registerInsightsRoutes(apiRouter);
        registerAnalyzeRoutes(apiRouter);

  const server = createHttpServer(async (req, res) => {
    logRequest(req, res, async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const pathname = url.pathname;

      try {
        if (pathname.startsWith('/api/')) {
          return await apiRouter.handle(req, res);
        }

        if (req.method === 'GET' && pathname === '/health') {
          return json(res, 200, { status: 'ok' });
        }

        if (req.method === 'GET' && serveStatic(res, pathname === '/' ? '/index.html' : pathname)) {
          return;
        }

        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status: 'error', message: 'not found' }));
      } catch (e) {
        if (!res.headersSent) {
          json(res, 500, { status: 'error', message: e.message });
        } else {
          res.end();
        }
      }
    });
  });
  return server;
}

export function startServer(port = PORT) {
  const server = createServer();
  return new Promise((resolve) => {
    server.listen(port, () => {
      const addr = server.address();
      console.log(`gridsight listening on http://localhost:${addr.port}`);
      resolve(server);
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = await startServer();
  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}