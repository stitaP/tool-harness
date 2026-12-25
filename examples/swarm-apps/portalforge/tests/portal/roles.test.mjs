// US0264: Integration tests for role enforcement on Portal routes.
// Run with: node --test tests/portal/roles.test.mjs
//
// Spins up a real HTTP server with the portal routes mounted on the shared
// router, signs in one account per role (owner/writer/reader) to get cookie
// sessions, creates a real API key for the try-it console, and asserts the
// role matrix from the card:
//   writer POST /api/catalog -> 201, reader POST /api/catalog -> 403,
//   reader + valid API key POST /api/try-it -> 200 (rate limited),
//   owner DELETE /api/catalog/:id -> 200, try-it without key -> 401.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import path, { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { openDatabase } from '../../src/db/database.mjs';
import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';
import { applyApiKeysMigration, createKey } from '../../src/auth/api-keys.mjs';
import { upsertPlan } from '../../src/auth/rate-limits.mjs';
import { createRouter } from '../../src/server/router.mjs';
import { mountPortalRoutes } from '../../src/portal/routes.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RATE_LIMIT_MIGRATION = resolve(__dirname, '../../migrations/004_rate_limit_plans.sql');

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

describe('US0264 Portal role enforcement', () => {
  let db;
  let store;
  let server;
  let port;
  let sessions; // { owner, writer, reader } cookie tokens
  let apiKey;   // plain API key for try-it

  before(async () => {
    db = openDatabase(':memory:');
    applyApiKeysMigration(db);
    db.exec(readFileSync(RATE_LIMIT_MIGRATION, 'utf8'));
    // Tiny plan so the rate-limit path is exercised deterministically.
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

    apiKey = createKey(reader.id, 'try-it key', db).key;

    const router = createRouter();
    mountPortalRoutes(router, { db, store });
    server = http.createServer((req, res) => router.listener(req, res));
    await new Promise((r) => server.listen(0, 'localhost', r));
    port = server.address().port;
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    if (db) db.close();
  });

  it('writer session creates an API catalog entry -> 201', async () => {
    const res = await request(port, {
      path: '/api/catalog',
      method: 'POST',
      cookie: sessions.writer,
      body: { name: 'Payments API', kind: 'rest' },
    });
    assert.equal(res.status, 201);
    assert.ok(res.json.entry.id);
    assert.equal(res.json.entry.name, 'Payments API');
  });

  it('reader session creates an API catalog entry -> 403', async () => {
    const res = await request(port, {
      path: '/api/catalog',
      method: 'POST',
      cookie: sessions.reader,
      body: { name: 'Forbidden API', kind: 'rest' },
    });
    assert.equal(res.status, 403);
  });

  it('reader session can read the catalog -> 200', async () => {
    const res = await request(port, { path: '/api/catalog', cookie: sessions.reader });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.json.entries));
  });

  it('unauthenticated request to the catalog -> 401', async () => {
    const res = await request(port, { path: '/api/catalog' });
    assert.equal(res.status, 401);
  });

  it('reader session with a valid API key calls try-it -> 200', async () => {
    const res = await request(port, {
      path: '/api/try-it',
      method: 'POST',
      apiKey,
      body: { api: 'payments', call: 'listCharges' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.plan, 'free');
    assert.ok(Number.isInteger(res.json.usageCount) && res.json.usageCount >= 1);
  });

  it('try-it without an API key -> 401', async () => {
    const res = await request(port, {
      path: '/api/try-it',
      method: 'POST',
      body: { api: 'payments' },
    });
    assert.equal(res.status, 401);
  });

  it('try-it with an invalid API key -> 401', async () => {
    const res = await request(port, {
      path: '/api/try-it',
      method: 'POST',
      apiKey: 'pfx_invalidkeyinvalidkeyinvalidkeyinvalid',
      body: {},
    });
    assert.equal(res.status, 401);
  });

  it('try-it is rate limited after the plan limit -> 429', async () => {
    // free plan here is 2 rpm; the earlier try-it already used 1.
    const second = await request(port, { path: '/api/try-it', method: 'POST', apiKey, body: {} });
    assert.equal(second.status, 200);
    const third = await request(port, { path: '/api/try-it', method: 'POST', apiKey, body: {} });
    assert.equal(third.status, 429);
  });

  it('owner session deletes an API catalog entry -> 200', async () => {
    const created = await request(port, {
      path: '/api/catalog',
      method: 'POST',
      cookie: sessions.owner,
      body: { name: 'ToDelete', kind: 'graphql' },
    });
    assert.equal(created.status, 201);
    const id = created.json.entry.id;
    const res = await request(port, {
      path: `/api/catalog/${id}`,
      method: 'DELETE',
      cookie: sessions.owner,
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.deleted, id);
  });

  it('reader session cannot delete a catalog entry -> 403', async () => {
    const created = await request(port, {
      path: '/api/catalog',
      method: 'POST',
      cookie: sessions.writer,
      body: { name: 'Protected', kind: 'rest' },
    });
    const res = await request(port, {
      path: `/api/catalog/${created.json.entry.id}`,
      method: 'DELETE',
      cookie: sessions.reader,
    });
    assert.equal(res.status, 403);
  });

  it('writer can edit docs and pages; reader gets 403 on writes', async () => {
    const doc = await request(port, {
      path: '/api/docs',
      method: 'POST',
      cookie: sessions.writer,
      body: { title: 'Getting started' },
    });
    assert.equal(doc.status, 201);
    const page = await request(port, {
      path: '/api/pages',
      method: 'POST',
      cookie: sessions.writer,
      body: { title: 'Home' },
    });
    assert.equal(page.status, 201);
    const docWrite = await request(port, {
      path: '/api/docs',
      method: 'POST',
      cookie: sessions.reader,
      body: { title: 'Nope' },
    });
    assert.equal(docWrite.status, 403);
    const pageWrite = await request(port, {
      path: '/api/pages',
      method: 'POST',
      cookie: sessions.reader,
      body: { title: 'Nope' },
    });
    assert.equal(pageWrite.status, 403);
    const docRead = await request(port, { path: '/api/docs', cookie: sessions.reader });
    assert.equal(docRead.status, 200);
    const pageRead = await request(port, { path: '/api/pages', cookie: sessions.reader });
    assert.equal(pageRead.status, 200);
  });

  it('writer can update a catalog entry (PUT) -> 200', async () => {
    const created = await request(port, {
      path: '/api/catalog',
      method: 'POST',
      cookie: sessions.writer,
      body: { name: 'Before', kind: 'rest' },
    });
    const id = created.json.entry.id;
    const res = await request(port, {
      path: `/api/catalog/${id}`,
      method: 'PUT',
      cookie: sessions.writer,
      body: { name: 'After' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.entry.name, 'After');
  });
});
