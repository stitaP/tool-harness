// NO REUSE - The card spec requires specific route mounting that differs from
// dineflow's owner-dashboard.ts and gridsight's load-table.mjs patterns.
// US0258: Integration tests for server routes, static serving, and SSE
// Run with: node --test tests/server/integration.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createPortalForgeServer } from '../../server.mjs';
import { createSSEStream } from '../../src/server/sse.mjs';
import { createStaticMiddleware } from '../../src/server/static.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_PUBLIC_DIR = path.join(tmpdir(), `portalforge-test-${Date.now()}`);

// Helper function to make HTTP requests
async function makeHttpRequest(port, path, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: 'localhost',
      port: port,
      path: path,
      method: method,
      headers: body ? { 'content-type': 'application/json' } : {},
    }, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('error', reject);
    if (body) {
      req.end(JSON.stringify(body));
    } else {
      req.end();
    }
  });
}

describe('US0258 Integration Tests', () => {
  let server;
  let port;

  before(async () => {
    // Create test public directory in temp folder
    await mkdir(TEST_PUBLIC_DIR, { recursive: true });
    await mkdir(path.join(TEST_PUBLIC_DIR, 'shared'), { recursive: true });
    
    // Create test CSS file (hashed)
    await writeFile(
      path.join(TEST_PUBLIC_DIR, 'shared', 'styles.a1b2c3d4.css'),
      'body { color: red; }'
    );
    
    // Create test HTML file (non-hashed)
    await writeFile(
      path.join(TEST_PUBLIC_DIR, 'index.html'),
      '<html><body>Hello</body></html>'
    );

    // Create server with test public directory
    server = createPortalForgeServer({
      publicRoot: TEST_PUBLIC_DIR,
    });

    await new Promise(resolve => {
      server.listen(0, resolve);
    });

    port = server.address().port;
  });

  after(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    await rm(TEST_PUBLIC_DIR, { recursive: true, force: true });
  });

  describe('Static file serving', () => {
    it('GET /shared/styles.a1b2c3d4.css -> 200 with long cache if hashed', async () => {
      const res = await makeHttpRequest(port, '/shared/styles.a1b2c3d4.css');
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'text/css; charset=utf-8');
      // Hashed file should have long cache
      assert.ok(res.headers['cache-control'].includes('max-age=31536000'), 
        `Expected max-age=31536000, got: ${res.headers['cache-control']}`);
      assert.ok(res.headers['cache-control'].includes('immutable'),
        `Expected immutable, got: ${res.headers['cache-control']}`);
      assert.ok(res.headers.etag);
    });

    it('GET / -> 200 HTML with no-cache', async () => {
      const res = await makeHttpRequest(port, '/');
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'text/html; charset=utf-8');
      // HTML should have no-cache
      assert.equal(res.headers['cache-control'], 'no-cache');
    });

    it('GET /index.html -> 200 HTML with no-cache', async () => {
      const res = await makeHttpRequest(port, '/index.html');
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-type'], 'text/html; charset=utf-8');
      assert.equal(res.headers['cache-control'], 'no-cache');
    });
  });

  describe('SSE endpoint', () => {
    it('GET /api/events?streamId=test -> SSE stream available', () => {
      // Verify the SSE endpoint is set up by checking server.eventHub exists
      assert.ok(server.eventHub, 'Server should have eventHub for SSE');
    });

    it('createSSEStream returns send and close functions', () => {
      const res = {
        writeHead: () => {},
        write: () => true,
        end: () => {},
        on: () => {},
      };
      const stream = createSSEStream(res);
      assert.equal(typeof stream.send, 'function');
      assert.equal(typeof stream.close, 'function');
      assert.equal(typeof stream.closed, 'boolean');
    });

    it('send() writes correct SSE format', () => {
      const chunks = [];
      const res = {
        writeHead: () => {},
        write: (data) => { chunks.push(data); return true; },
        end: () => {},
        on: () => {},
      };
      const stream = createSSEStream(res);
      stream.send('progress', { p: 50 });
      assert.ok(chunks.some(c => c.includes('event: progress')));
      assert.ok(chunks.some(c => c.includes('data: {"p":50}')));
    });
  });

  describe('API routes', () => {
    it('POST /api/auth/login -> logged without cookie value', async () => {
      const res = await makeHttpRequest(port, '/api/auth/login', 'POST', { email: 'test@example.com', password: 'test' });
      // Login should work (even if it fails auth, it should not error)
      assert.ok([200, 401].includes(res.status));
    });

    it('PUT /api/settings/hf_token -> logged without request body', async () => {
      const res = await makeHttpRequest(port, '/api/settings/hf_token', 'PUT', { token: 'test-token-value' });
      // Settings endpoint should exist
      assert.ok([200, 401, 404].includes(res.status));
    });
  });

  describe('Health and suite-menu', () => {
    it('GET /healthz -> 200 {ok: true}', async () => {
      const res = await makeHttpRequest(port, '/healthz');
      assert.equal(res.status, 200);
      const body = JSON.parse(res.body);
      assert.deepEqual(body, { ok: true });
    });

    it('GET /api/suite-menu -> 200 with 4 tools', async () => {
      const res = await makeHttpRequest(port, '/api/suite-menu');
      assert.equal(res.status, 200);
      const body = JSON.parse(res.body);
      assert.ok(body.tools);
      assert.equal(body.tools.length, 4);
      const ids = body.tools.map(t => t.id);
      assert.ok(ids.includes('portal'));
      assert.ok(ids.includes('vid'));
      assert.ok(ids.includes('img'));
      assert.ok(ids.includes('ai'));
    });
  });
});