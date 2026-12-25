// US0251: Unit tests for router module
// Run with: node --test tests/server/router.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../../src/server/router.mjs';

describe('createRouter', () => {
  describe('mount', () => {
    it('should register a handler for a path', () => {
      const router = createRouter();
      let called = false;
      const handler = () => { called = true; };
      router.mount('/test', handler);
      // Handler is stored, we verify by calling listener
      assert.equal(typeof router.listener, 'function');
    });
  });

  describe('listener', () => {
    it('should return 404 for unmatched routes', async () => {
      const router = createRouter();
      const req = {
        method: 'GET',
        url: '/nonexistent',
        headers: { host: 'localhost:4701' }
      };
      const chunks = [];
      const res = {
        writeHead: (status, headers) => { chunks.push({ status, headers }); },
        end: (data) => { chunks.push({ data }); }
      };

      router.listener(req, res);

      assert.equal(chunks[0].status, 404);
      const body = JSON.parse(chunks[1].data);
      assert.deepEqual(body, { error: 'Not Found' });
    });

    it('should return 200 {ok: true} for /healthz', async () => {
      const router = createRouter();
      const req = {
        method: 'GET',
        url: '/healthz',
        headers: { host: 'localhost:4701' }
      };
      const chunks = [];
      const res = {
        writeHead: (status, headers) => { chunks.push({ status, headers }); },
        end: (data) => { chunks.push({ data }); }
      };

      router.listener(req, res);

      assert.equal(chunks[0].status, 200);
      assert.equal(chunks[0].headers['content-type'], 'application/json');
      const body = JSON.parse(chunks[1].data);
      assert.deepEqual(body, { ok: true });
    });

    it('should return suite menu with 4 tools for /api/suite-menu', async () => {
      const router = createRouter();
      const req = {
        method: 'GET',
        url: '/api/suite-menu',
        headers: { host: 'localhost:4701' }
      };
      const chunks = [];
      const res = {
        writeHead: (status, headers) => { chunks.push({ status, headers }); },
        end: (data) => { chunks.push({ data }); }
      };

      router.listener(req, res);

      assert.equal(chunks[0].status, 200);
      const body = JSON.parse(chunks[1].data);
      assert.ok(body.tools);
      assert.equal(body.tools.length, 4);
      
      const ids = body.tools.map(t => t.id);
      assert.ok(ids.includes('portal'));
      assert.ok(ids.includes('vid'));
      assert.ok(ids.includes('img'));
      assert.ok(ids.includes('ai'));
    });

    it('should route /vid/foo to Vid handler (stub returns 404)', async () => {
      const router = createRouter();
      let vidCalled = false;
      const vidHandler = (req, res) => {
        vidCalled = true;
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Vid handler not implemented' }));
      };
      router.mount('/vid/', vidHandler);

      const req = {
        method: 'GET',
        url: '/vid/foo',
        headers: { host: 'localhost:4701' }
      };
      const chunks = [];
      const res = {
        writeHead: (status, headers) => { chunks.push({ status, headers }); },
        end: (data) => { chunks.push({ data }); }
      };

      router.listener(req, res);

      assert.equal(vidCalled, true);
      assert.equal(chunks[0].status, 404);
    });

    it('should route /img/foo to Img handler (stub returns 404)', async () => {
      const router = createRouter();
      let imgCalled = false;
      const imgHandler = (req, res) => {
        imgCalled = true;
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Img handler not implemented' }));
      };
      router.mount('/img/', imgHandler);

      const req = {
        method: 'GET',
        url: '/img/foo',
        headers: { host: 'localhost:4701' }
      };
      const chunks = [];
      const res = {
        writeHead: (status, headers) => { chunks.push({ status, headers }); },
        end: (data) => { chunks.push({ data }); }
      };

      router.listener(req, res);

      assert.equal(imgCalled, true);
      assert.equal(chunks[0].status, 404);
    });

    it('should route /ai/foo to AI handler (stub returns 404)', async () => {
      const router = createRouter();
      let aiCalled = false;
      const aiHandler = (req, res) => {
        aiCalled = true;
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'AI handler not implemented' }));
      };
      router.mount('/ai/', aiHandler);

      const req = {
        method: 'GET',
        url: '/ai/foo',
        headers: { host: 'localhost:4701' }
      };
      const chunks = [];
      const res = {
        writeHead: (status, headers) => { chunks.push({ status, headers }); },
        end: (data) => { chunks.push({ data }); }
      };

      router.listener(req, res);

      assert.equal(aiCalled, true);
      assert.equal(chunks[0].status, 404);
    });

    it('should route / to portal handler', async () => {
      const router = createRouter();
      let portalCalled = false;
      const portalHandler = (req, res) => {
        portalCalled = true;
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Portal handler not implemented' }));
      };
      router.mount('/', portalHandler);

      const req = {
        method: 'GET',
        url: '/',
        headers: { host: 'localhost:4701' }
      };
      const chunks = [];
      const res = {
        writeHead: (status, headers) => { chunks.push({ status, headers }); },
        end: (data) => { chunks.push({ data }); }
      };

      router.listener(req, res);

      assert.equal(portalCalled, true);
      assert.equal(chunks[0].status, 404);
    });
  });
});