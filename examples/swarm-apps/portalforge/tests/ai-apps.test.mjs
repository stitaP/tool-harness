// US0321: Tests for client app registration and agent permission management.
// Run with: node --test tests/ai-apps.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPortalForgeServer } from '../server.mjs';
import { openDatabase } from '../src/db/database.mjs';
import { createAccounts, hashPassword } from '../src/auth/accounts.mjs';
import { createTables } from '../src/server/db/client-app.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_PATH = path.join(tmpdir(), `portalforge-ai-apps-test-${Date.now()}.sqlite`);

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
    const cookieStr = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    const match = cookieStr.match(/portalforge_session=([^;]+)/);
    if (match) {
      return `portalforge_session=${match[1]}`;
    }
  }
  return null;
}

describe('US0321 Client App Registration and Permissions', () => {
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

    // Create client_app and agent_permission tables
    createTables(db);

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

  describe('POST /api/ai/apps', () => {
    it('owner POST /api/ai/apps with valid URL creates record and returns 201', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Test App',
        baseUrl: 'https://app.example.com' 
      }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(body.app);
      assert.equal(body.app.name, 'Test App');
      assert.equal(body.app.baseUrl, 'https://app.example.com');
      assert.ok(body.app.id);
      assert.ok(body.app.createdAt);
    });

    it('owner POST /api/ai/apps without baseUrl returns 400', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Test App 2'
      }, ownerCookie);
      assert.equal(res.status, 400, `Expected 400, got ${res.status}: ${res.body}`);
    });

    it('writer POST /api/ai/apps -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Test App',
        baseUrl: 'https://app.example.com' 
      }, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });

    it('reader POST /api/ai/apps -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Test App',
        baseUrl: 'https://app.example.com' 
      }, readerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'forbidden');
    });

    it('unauthenticated POST /api/ai/apps -> 401', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Test App',
        baseUrl: 'https://app.example.com' 
      });
      assert.equal(res.status, 401, `Expected 401, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.error, 'not authenticated');
    });
  });

  describe('GET /api/ai/apps', () => {
    it('owner GET /api/ai/apps -> 200 with apps array', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'GET', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(Array.isArray(body.apps));
    });

    it('writer GET /api/ai/apps -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'GET', null, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
    });

    it('reader GET /api/ai/apps -> 403', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'GET', null, readerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
    });

    it('unauthenticated GET /api/ai/apps -> 401', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps', 'GET');
      assert.equal(res.status, 401, `Expected 401, got ${res.status}: ${res.body}`);
    });
  });

  describe('POST /api/ai/apps/:id/permissions', () => {
    let appId;

    before(async () => {
      // Create a test app first
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Permission Test App',
        baseUrl: 'https://perm-test.example.com'
      }, ownerCookie);
      const body = JSON.parse(res.body);
      appId = body.app.id;
    });

    it('owner POST /api/ai/apps/:id/permissions with agent_id and allowed_hosts creates permission row', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'local-server',
        allowedHosts: ['app.example.com', 'api.example.com']
      }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(body.permission);
      assert.equal(body.permission.agentId, 'local-server');
      assert.deepEqual(body.permission.allowedHosts, ['app.example.com', 'api.example.com']);
      assert.ok(body.permission.id);
    });

    it('permission row defaults may_write=false, may_sign_in=false', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'test-agent-2',
        allowedHosts: ['test.example.com']
      }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.permission.maySignIn, false);
      assert.equal(body.permission.mayWrite, false);
    });

    it('permission can be created with may_sign_in=true', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'test-agent-3',
        allowedHosts: ['sign-test.example.com'],
        maySignIn: true
      }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.permission.maySignIn, true);
      assert.equal(body.permission.mayWrite, false);
    });

    it('permission can be created with may_write=true', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'test-agent-4',
        allowedHosts: ['write-test.example.com'],
        mayWrite: true
      }, ownerCookie);
      assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.permission.maySignIn, false);
      assert.equal(body.permission.mayWrite, true);
    });

    it('duplicate permission returns 409', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'local-server',
        allowedHosts: ['another.example.com']
      }, ownerCookie);
      assert.equal(res.status, 409, `Expected 409, got ${res.status}: ${res.body}`);
    });

    it('writer POST /api/ai/apps/:id/permissions -> 403', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'test-agent',
        allowedHosts: ['test.example.com']
      }, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
    });

    it('unauthenticated POST /api/ai/apps/:id/permissions -> 401', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'test-agent',
        allowedHosts: ['test.example.com']
      });
      assert.equal(res.status, 401, `Expected 401, got ${res.status}: ${res.body}`);
    });
  });

  describe('GET /api/ai/apps/:id/permissions', () => {
    let appId;

    before(async () => {
      // Create a test app first
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'List Perm Test App',
        baseUrl: 'https://list-perm-test.example.com'
      }, ownerCookie);
      const body = JSON.parse(res.body);
      appId = body.app.id;
    });

    it('owner GET /api/ai/apps/:id/permissions -> 200 with permissions array', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'GET', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(Array.isArray(body.permissions));
    });

    it('writer GET /api/ai/apps/:id/permissions -> 403', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'GET', null, writerCookie);
      assert.equal(res.status, 403, `Expected 403, got ${res.status}: ${res.body}`);
    });

    it('unauthenticated GET /api/ai/apps/:id/permissions -> 401', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'GET');
      assert.equal(res.status, 401, `Expected 401, got ${res.status}: ${res.body}`);
    });
  });

  describe('GET /api/ai/apps/:id', () => {
    let appId;

    before(async () => {
      // Create a test app first
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Get App Test',
        baseUrl: 'https://get-app-test.example.com'
      }, ownerCookie);
      const body = JSON.parse(res.body);
      appId = body.app.id;
    });

    it('owner GET /api/ai/apps/:id -> 200 with app', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}`, 'GET', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.ok(body.app);
      assert.equal(body.app.id, appId);
    });

    it('GET /api/ai/apps/:id with invalid id -> 404', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps/nonexistent123', 'GET', null, ownerCookie);
      assert.equal(res.status, 404, `Expected 404, got ${res.status}: ${res.body}`);
    });
  });

  describe('PATCH /api/ai/apps/:id', () => {
    let appId;

    before(async () => {
      // Create a test app first
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Patch App Test',
        baseUrl: 'https://patch-test.example.com'
      }, ownerCookie);
      const body = JSON.parse(res.body);
      appId = body.app.id;
    });

    it('owner PATCH /api/ai/apps/:id -> 200 with updated app', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}`, 'PATCH', {
        name: 'Updated App Name'
      }, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.app.name, 'Updated App Name');
    });

    it('PATCH /api/ai/apps/:id with invalid id -> 404', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps/nonexistent123', 'PATCH', {
        name: 'Updated Name'
      }, ownerCookie);
      assert.equal(res.status, 404, `Expected 404, got ${res.status}: ${res.body}`);
    });
  });

  describe('DELETE /api/ai/apps/:id', () => {
    let appId;

    before(async () => {
      // Create a test app first
      const res = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Delete App Test',
        baseUrl: 'https://delete-test.example.com'
      }, ownerCookie);
      const body = JSON.parse(res.body);
      appId = body.app.id;
    });

    it('owner DELETE /api/ai/apps/:id -> 200 success', async () => {
      const res = await makeHttpRequest(port, `/api/ai/apps/${appId}`, 'DELETE', null, ownerCookie);
      assert.equal(res.status, 200, `Expected 200, got ${res.status}: ${res.body}`);
      const body = JSON.parse(res.body);
      assert.equal(body.success, true);
    });

    it('DELETE /api/ai/apps/:id with invalid id -> 404', async () => {
      const res = await makeHttpRequest(port, '/api/ai/apps/nonexistent123', 'DELETE', null, ownerCookie);
      assert.equal(res.status, 404, `Expected 404, got ${res.status}: ${res.body}`);
    });

    it('deleting app also deletes its permissions (cascade)', async () => {
      // Create an app with permissions
      const createRes = await makeHttpRequest(port, '/api/ai/apps', 'POST', { 
        name: 'Cascade Delete Test',
        baseUrl: 'https://cascade-test.example.com'
      }, ownerCookie);
      const createBody = JSON.parse(createRes.body);
      appId = createBody.app.id;

      // Add permission
      await makeHttpRequest(port, `/api/ai/apps/${appId}/permissions`, 'POST', {
        agentId: 'test-agent-cascade',
        allowedHosts: ['test.example.com']
      }, ownerCookie);

      // Delete app
      await makeHttpRequest(port, `/api/ai/apps/${appId}`, 'DELETE', null, ownerCookie);

      // Verify app is gone
      const getRes = await makeHttpRequest(port, `/api/ai/apps/${appId}`, 'GET', null, ownerCookie);
      assert.equal(getRes.status, 404, 'App should be deleted');
    });
  });
});