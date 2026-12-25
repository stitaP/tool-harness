import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Router, router as exportedRouter } from '../../src/http/router.mjs';

const servers = new Set();

afterEach(async () => {
  await Promise.all([...servers].map((server) => new Promise((resolve) => server.close(resolve))));
  servers.clear();
});

async function request(router, path, options) {
  const server = createServer(router.listener());
  servers.add(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return fetch(`http://127.0.0.1:${port}${path}`, options);
}

describe('Router', () => {
  test('exports a shared router instance', () => {
    assert.ok(exportedRouter instanceof Router);
  });

  test('matches typed route parameters and rejects values outside the regex', async () => {
    const router = new Router();
    router.get('/api/test/:id(\\d+)', (req, res) => res.json({ id: req.params.id, type: typeof req.params.id }));

    const response = await request(router, '/api/test/123');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { id: 123, type: 'number' });

    const invalid = await request(router, '/api/test/not-a-number');
    assert.equal(invalid.status, 404);
  });

  test('supports GET, POST, PUT and DELETE registration', async () => {
    const router = new Router();
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
      router.add(method, '/resource', (req, res) => res.json({ method: req.method }));
      const response = await request(router, '/resource', { method });
      assert.deepEqual(await response.json(), { method });
    }
  });

  test('parses JSON request bodies and rejects invalid JSON with 400', async () => {
    const router = new Router();
    router.post('/api/data', (req, res) => res.json(req.body));

    const response = await request(router, '/api/data', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'GridSight', rows: 3 }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { name: 'GridSight', rows: 3 });

    const invalid = await request(router, '/api/data', { method: 'POST', body: '{bad json' });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: 'invalid JSON' });
  });

  test('rejects bodies over the default 1MB limit with 413', async () => {
    const router = new Router();
    router.post('/api/data', (req, res) => res.json(req.body));
    const response = await request(router, '/api/data', {
      method: 'POST',
      body: JSON.stringify({ data: 'x'.repeat(1024 * 1024) }),
    });
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'request body too large' });
  });

  test('supports a configurable JSON body size limit', async () => {
    const router = new Router({ bodyLimit: 10 });
    router.post('/api/data', (req, res) => res.json(req.body));
    const response = await request(router, '/api/data', { method: 'POST', body: '{"a":12345}' });
    assert.equal(response.status, 413);
  });

  test('middleware executes in order and can modify req and res', async () => {
    const router = new Router();
    const order = [];
    router.use((req, res, next) => {
      order.push('first');
      req.context = { user: 'Ada' };
      res.setHeader('x-first', 'yes');
      next();
    });
    router.use(async (req, res, next) => {
      order.push('second');
      req.context.role = 'admin';
      await next();
    });
    router.get('/context', (req, res) => {
      order.push('handler');
      res.json(req.context);
    });

    const response = await request(router, '/context');
    assert.deepEqual(await response.json(), { user: 'Ada', role: 'admin' });
    assert.equal(response.headers.get('x-first'), 'yes');
    assert.deepEqual(order, ['first', 'second', 'handler']);
  });

  test('error middleware catches thrown errors and returns JSON', async () => {
    const router = new Router();
    router.get('/failure', () => { throw new Error('boom'); });
    router.use((error, req, res, next) => {
      assert.equal(error.message, 'boom');
      res.status(500).json({ error: error.message });
    });

    const response = await request(router, '/failure');
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'boom' });
  });

  test('unhandled errors return 500 JSON', async () => {
    const router = new Router();
    router.get('/failure', async () => { throw new Error('secret details'); });
    const response = await request(router, '/failure');
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Internal Server Error' });
  });

  test('unknown routes return 404 JSON', async () => {
    const response = await request(new Router(), '/missing');
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Not Found' });
  });

  test('CORS preflight and normal responses use configured headers', async () => {
    const cors = {
      origin: 'https://app.example.test',
      credentials: true,
      methods: 'GET, POST, OPTIONS',
      headers: 'Content-Type, Authorization',
    };
    const router = new Router({ cors });
    router.get('/api/test', (req, res) => res.json({ ok: true }));

    const preflight = await request(router, '/api/test', {
      method: 'OPTIONS',
      headers: { origin: cors.origin, 'access-control-request-method': 'GET' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), cors.origin);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(preflight.headers.get('access-control-allow-methods'), cors.methods);
    assert.equal(preflight.headers.get('access-control-allow-headers'), cors.headers);

    const notFound = await request(router, '/missing');
    assert.equal(notFound.status, 404);
    assert.equal(notFound.headers.get('access-control-allow-origin'), cors.origin);
    assert.equal(notFound.headers.get('access-control-allow-methods'), cors.methods);
  });

  test('CORS defaults to the local development server', async () => {
    const response = await request(new Router(), '/missing');
    assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:4700');
    assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  });
});
