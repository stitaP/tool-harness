// US0276: Tests for API Catalog backend routes and version diff API
// Run with: node --test tests/portal/catalog-routes.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import path, { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';
import { applyApiKeysMigration, createKey } from '../../src/auth/api-keys.mjs';
import { upsertPlan } from '../../src/auth/rate-limits.mjs';
import { createRouter } from '../../src/server/router.mjs';
import { mountPortalRoutes } from '../../src/portal/routes.mjs';
import { initApiTables, createCatalog, importVersion } from '../../src/portal/api-storage.mjs';
import { createApiModel, addOperation, addType } from '../../src/portal/api-model.mjs';
import { mountCatalogRoutes } from '../../src/routes/portal/catalog.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RATE_LIMIT_MIGRATION = resolve(__dirname, '../../migrations/004_rate_limit_plans.sql');

// Helper to create an in-memory database with API tables and accounts
function createTestDb() {
  const db = new DatabaseSync(':memory:');
  
  // Create accounts and sessions tables (from core schema)
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('owner', 'writer', 'reader')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      csrf_secret TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    
    CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account_id);
  `);
  
  // Create API tables
  initApiTables(db);
  return db;
}

async function request(port, { path, method = 'GET', body, cookie, apiKey }) {
  return new Promise((resolvePromise, reject) => {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (cookie) headers.cookie = `${SESSION_COOKIE}=${cookie}`;
    if (apiKey) headers['x-api-key'] = apiKey;
    const req = http.request(
      { hostname: 'localhost', port, path, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch { /* not JSON */ }
          resolvePromise({ status: res.statusCode, headers: res.headers, body: text, json });
        });
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.end(JSON.stringify(body));
    else req.end();
  });
}

describe('US0276 API Catalog routes', () => {
  let db;
  let store;
  let server;
  let port;
  let sessions; // { owner, writer, reader } cookie tokens

  before(async () => {
    db = createTestDb();
    applyApiKeysMigration(db);
    db.exec(readFileSync(RATE_LIMIT_MIGRATION, 'utf8'));
    upsertPlan('free', 'Free', 2, 1000, db);

    store = createAccounts(db);
    const owner = store.signup('owner@example.com', 'password1');
    const writer = store.signup('writer@example.com', 'password2');
    const reader = store.signup('reader@example.com', 'password3');
    db.prepare('UPDATE accounts SET role = ? WHERE id = ?').run('writer', writer.id);
    db.prepare('UPDATE accounts SET role = ? WHERE id = ?').run('reader', reader.id);
    assert.equal(owner.role, 'owner', 'first signup is owner');

    sessions = {
      owner: store.createSession(owner.id).token,
      writer: store.createSession(writer.id).token,
      reader: store.createSession(reader.id).token,
    };

    // Create test catalog with versions
    const catalog = createCatalog('Test API', 'rest', db);
    
    // Create v1 model
    let v1Model = createApiModel('rest', { title: 'Test API', version: '1.0.0' });
    v1Model = addOperation(v1Model, { id: 'get_users_v1', method: 'GET', path: '/users', summary: 'Get users' });
    v1Model = addType(v1Model, { id: 'User_v1', name: 'User', kind: 'schema', schema: { type: 'object' } });
    importVersion(catalog.id, v1Model, 'hash-v1', db);

    // Create v2 model with one added operation and one changed response
    let v2Model = createApiModel('rest', { title: 'Test API', version: '2.0.0' });
    v2Model = addOperation(v2Model, { id: 'get_users_v2', method: 'GET', path: '/users', summary: 'Get all users' });
    v2Model = addOperation(v2Model, { id: 'get_products', method: 'GET', path: '/products', summary: 'Get products' });
    v2Model = addType(v2Model, { id: 'User_v2', name: 'User', kind: 'schema', schema: { type: 'object', properties: { name: { type: 'string' } } } });
    v2Model = addType(v2Model, { id: 'Product', name: 'Product', kind: 'schema', schema: { type: 'object' } });
    importVersion(catalog.id, v2Model, 'hash-v2', db);

    const router = createRouter();
    mountPortalRoutes(router, { db, store });
    mountCatalogRoutes(router, { db, store });
    server = http.createServer((req, res) => router.listener(req, res));
    await new Promise((r) => server.listen(0, 'localhost', r));
    port = server.address().port;
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (db) db.close();
  });

  it('GET /api/portal/catalogs returns expected shape', async () => {
    const res = await request(port, { path: '/api/portal/catalogs', cookie: sessions.reader });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.json), 'response is array');
    if (res.json.length > 0) {
      const catalog = res.json[0];
      assert.ok(catalog.id, 'has id');
      assert.ok(catalog.name, 'has name');
      assert.ok(catalog.style, 'has style');
      assert.ok(catalog.latestVersion, 'has latestVersion');
      assert.ok(catalog.updatedAt, 'has updatedAt');
    }
  });

  it('reader session can read catalog -> 200', async () => {
    const res = await request(port, { path: '/api/portal/catalogs', cookie: sessions.reader });
    assert.equal(res.status, 200);
  });

  it('unauthenticated request to catalog -> 401', async () => {
    const res = await request(port, { path: '/api/portal/catalogs' });
    assert.equal(res.status, 401);
  });

  it('GET /api/portal/catalogs/:id/versions returns array with spec_hash and imported_at', async () => {
    // First get a catalog ID
    const listRes = await request(port, { path: '/api/portal/catalogs', cookie: sessions.reader });
    const catalogId = listRes.json[0]?.id;
    assert.ok(catalogId, 'catalog exists');

    const res = await request(port, { 
      path: `/api/portal/catalogs/${catalogId}/versions`, 
      cookie: sessions.reader 
    });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.json), 'response is array');
    if (res.json.length > 0) {
      const version = res.json[0];
      assert.ok(version.version, 'has version');
      assert.ok(version.spec_hash, 'has spec_hash');
      assert.ok(version.imported_at, 'has imported_at');
    }
  });

  it('GET /api/portal/catalogs/:id/versions/:ver returns full ApiModel', async () => {
    const listRes = await request(port, { path: '/api/portal/catalogs', cookie: sessions.reader });
    const catalogId = listRes.json[0]?.id;

    const res = await request(port, { 
      path: `/api/portal/catalogs/${catalogId}/versions/1.0.0`, 
      cookie: sessions.reader 
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.version, '1.0.0');
    assert.ok(res.json.operations, 'has operations');
    assert.ok(res.json.types, 'has types');
  });

  it('GET /api/portal/catalogs/:id/changelog?from=v1&to=v2 returns diff object', async () => {
    const listRes = await request(port, { path: '/api/portal/catalogs', cookie: sessions.reader });
    const catalogId = listRes.json[0]?.id;

    const res = await request(port, { 
      path: `/api/portal/catalogs/${catalogId}/changelog?from=1.0.0&to=2.0.0`, 
      cookie: sessions.reader 
    });
    assert.equal(res.status, 200);
    
    const diff = res.json;
    assert.ok(Array.isArray(diff.addedOperations), 'has addedOperations');
    assert.ok(Array.isArray(diff.removedOperations), 'has removedOperations');
    assert.ok(Array.isArray(diff.changedOperations), 'has changedOperations');
    assert.ok(Array.isArray(diff.addedTypes), 'has addedTypes');
    assert.ok(Array.isArray(diff.removedTypes), 'has removedTypes');
    assert.ok(Array.isArray(diff.changedTypes), 'has changedTypes');
  });

  it('Changelog between v1 and v2 shows 1 added operation, 1 changed response', async () => {
    const listRes = await request(port, { path: '/api/portal/catalogs', cookie: sessions.reader });
    const catalogId = listRes.json[0]?.id;

    const res = await request(port, { 
      path: `/api/portal/catalogs/${catalogId}/changelog?from=1.0.0&to=2.0.0`, 
      cookie: sessions.reader 
    });
    assert.equal(res.status, 200);

    const diff = res.json;
    
    // v2 has get_products which is new
    assert.equal(diff.addedOperations.length, 1, '1 added operation');
    assert.equal(diff.addedOperations[0].id, 'get_products');
    
    // get_users changed (summary changed from "Get users" to "Get all users")
    assert.equal(diff.changedOperations.length, 1, '1 changed operation');
    assert.equal(diff.changedOperations[0].id, 'get_users');
    
    // Product type was added
    assert.equal(diff.addedTypes.length, 1, '1 added type');
    assert.equal(diff.addedTypes[0].name, 'Product');
    
    // User type changed (schema changed)
    assert.equal(diff.changedTypes.length, 1, '1 changed type');
    assert.equal(diff.changedTypes[0].name, 'User');
  });

  it('writer role can access all catalog routes', async () => {
    const res = await request(port, { path: '/api/portal/catalogs', cookie: sessions.writer });
    assert.equal(res.status, 200);
  });

  it('non-existent catalog returns 404', async () => {
    const res = await request(port, { 
      path: '/api/portal/catalogs/non-existent-id/versions', 
      cookie: sessions.reader 
    });
    assert.equal(res.status, 404);
  });

  it('non-existent version returns 404', async () => {
    const listRes = await request(port, { path: '/api/portal/catalogs', cookie: sessions.reader });
    const catalogId = listRes.json[0]?.id;

    const res = await request(port, { 
      path: `/api/portal/catalogs/${catalogId}/versions/non-existent`, 
      cookie: sessions.reader 
    });
    assert.equal(res.status, 404);
  });
});