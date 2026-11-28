import { createServer as createHttpServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.argv.find(arg => arg.startsWith('--port='))?.split('=')[1] ?? 4700);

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
  const server = createHttpServer(async (req, res) => {
    logRequest(req, res, async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const pathname = url.pathname;

      try {
        if (req.method === 'GET' && pathname === '/health') {
          return json(res, 200, { status: 'ok' });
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