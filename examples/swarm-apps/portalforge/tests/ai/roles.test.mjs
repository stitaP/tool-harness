// US0267: Integration tests for owner-only enforcement on AI routes.
// Run with: node --test tests/ai/roles.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPortalForgeServer } from '../../server.mjs';
import { openDatabase } from '../../src/db/database.mjs';
import { createAccounts } from '../../src/auth/accounts.mjs';
import { hashPassword } from '../../src/auth/accounts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_PATH = path.join(tmpdir(), `portalforge-ai-test-${Date.now()}.sqlite`);

// Helper function to make HTTP requests with optional cookie
async function makeHttpRequest(port, path, method = 'GET', body = null, cookie = null) {
  return new Promise((resolve, reject) => {
    const headers = body ? { 'content-type': 'application/json' } : {};
    if (cookie) {
      headers.cookie = cookie;
    }
    const req = http.request({
      hostname: 'localhost',
      port: port,
      path: path,
      method: method,
      headers: headers,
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

// Helper to login and get session cookie
async function loginAndGetCookie(port, email, password) {
  const res = await makeHttpRequest(port, '/api/auth/login', 'POST', { email, password });
  const setCookie = res.headers['set-cookie'];
  if (setCookie) {
    // Extract the session cookie value
    const cookieStr = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    const match = cookieStr.match(/portalforge_session=([^;]+)/);
    if (match) {
      return `portalforge_session=${match[1]}`;
    }
  }
  return null;
}

describe('US0267 AI Routes Owner-Only Enforcement', () => {
  let server;
  let port;
  let db;
  let store;
  let ownerCookie;
  let writerCookie;
  let readerCookie;

  before(async () => {
    // Create test database
    db = openDatabase(TEST_DB_PATH);
    store = createAccounts(db);

    // Create test accounts with different roles
    const ownerHash = await hashPassword('ownerpass');
    const writerHash = await hashPassword('writerpass');
    const readerHash = await hashPassword('readerpass');

    db.prepare('INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('owner-1', 'owner@test.com', ownerHash, 'owner');
    db.prepare('INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('writer-1', 'writer@test.com', writerHash, 'writer');
    db.prepare('INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
      .run('reader-1', 'reader@test.com', readerHash, 'reader');

    // Create server with test database
    server = createPortalForgeServer({
      db: db,
    });

    await new Promise(resolve => {
      server.listen(0, resolve);
    });

    port = server.address().port;

    // Login as each role to get cookies
    ownerCookie = await loginAndGetCookie(port, 'owner@test.com', 'ownerpass');
    writerCookie = await loginAndGetCookie(port, 'writer@test.com', 'writerpass');
    readerCookie = await loginAndGetCookie(port, 'reader@test.com', 'readerpass');

    assert.ok(ownerCookie, 'Owner should be able to login');
    assert.ok(writerCookie, 'Writer should be able to login');
    assert.ok(readerCookie, 'Reader should be able to login');
  });

  after(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    if (db) {
      db.close();
    }
    await rm(TEST_DB_PATH, { force: true });
  });

  describe('POST /api/ai/agents', () => {
    it('owner POST /api/ai/agents -> 201', async () => {
      const res = await makeHttpRequest(port, '/api/ai/agents', 'POST', { name: 'Test Agent' }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(body.agent);
      assert.equal(body.agent.name, 'Test Agent');
    });

    it('writer POST /api/ai/agents -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/agents', 'POST', { name: 'Test Agent' }, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });

    it('reader POST /api/ai/agents -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/agents', 'POST', { name: 'Test Agent' }, readerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });

    it('unauthenticated POST /api/ai/agents -> 401', async () => {
      const res = await makeHttpRequest(port, '/api/ai/agents', 'POST', { name: 'Test Agent' });
      assert.equal(res.status, 401, `Expected 401, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'not authenticated');
    });
  });

  describe('GET /api/ai/agents', () => {
    it('owner GET /api/ai/agents -> 200', async () => {
      const res = await makeHttpRequest(port, '/api/ai/agents', 'GET', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(Array.isArray(body.agents));
    });

    it('writer GET /api/ai/agents -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/agents', 'GET', null, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });

    it('reader GET /api/ai/agents -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/agents', 'GET', null, readerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });
  });

  describe('GET /api/ai/models', () => {
    it('owner GET /api/ai/models -> 200', async () => {
      const res = await makeHttpRequest(port, '/api/ai/models', 'GET', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(Array.isArray(body.models));
    });

    it('writer GET /api/ai/models -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/models', 'GET', null, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });

    it('reader GET /api/ai/models -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/models', 'GET', null, readerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });
  });

  describe('POST /api/ai/runs', () => {
    it('owner POST /api/ai/runs -> 201', async () => {
      const res = await makeHttpRequest(port, '/api/ai/runs', 'POST', { agentId: 'test-agent', input: 'test' }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(body.run);
      assert.equal(body.run.status, 'pending');
    });

    it('writer POST /api/ai/runs -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/runs', 'POST', { agentId: 'test-agent', input: 'test' }, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });

    it('reader POST /api/ai/runs -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/runs', 'POST', { agentId: 'test-agent', input: 'test' }, readerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });
  });

  describe('Other AI endpoints', () => {
    it('owner GET /api/ai/permissions -> 200', async () => {
      const res = await makeHttpRequest(port, '/api/ai/permissions', 'GET', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
    });

    it('writer GET /api/ai/permissions -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/permissions', 'GET', null, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
    });

    it('owner GET /api/ai/settings -> 200', async () => {
      const res = await makeHttpRequest(port, '/api/ai/settings', 'GET', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
    });

    it('writer GET /api/ai/settings -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/settings', 'GET', null, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
    });

    it('owner POST /api/ai/models -> 201', async () => {
      const res = await makeHttpRequest(port, '/api/ai/models', 'POST', { name: 'Test Model' }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
    });

    it('writer POST /api/ai/models -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/models', 'POST', { name: 'Test Model' }, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
    });
  });
});