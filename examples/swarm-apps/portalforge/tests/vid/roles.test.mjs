// US0265: Role enforcement on the Vid routes.
// Run with: node --test tests/vid/roles.test.mjs
//
// Real HTTP requests against a router with the Vid routes mounted, using
// session cookies for accounts with the owner / writer / reader roles.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { openDatabase } from '../../src/db/database.mjs';
import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';
import { createRouter } from '../../src/server/router.mjs';
import { mountVidRoutes } from '../../src/vid/routes.mjs';

/**
 * Make an HTTP request against the test server.
 * @param {number} port
 * @param {string} path
 * @param {{method?:string, body?:object, token?:string}} [options]
 */
async function request(port, path, options = {}) {
  const { method = 'GET', body = null, token = null } = options;
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.cookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}`;

  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: 'localhost', port, path, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, body: json, text });
      });
    });
    req.on('error', reject);
    if (body) req.end(JSON.stringify(body));
    else req.end();
  });
}

describe('US0265 Vid route role enforcement', () => {
  let db;
  let store;
  let server;
  let port;
  const tokens = {};

  before(async () => {
    db = openDatabase(':memory:');
    store = createAccounts(db);

    // Three accounts, one per role. signup() makes the first account owner
    // and later ones reader, so the roles are set explicitly afterwards.
    const owner = store.signup('owner@example.com', 'password123');
    const writer = store.signup('writer@example.com', 'password123');
    const reader = store.signup('reader@example.com', 'password123');
    db.prepare('UPDATE accounts SET role = ? WHERE id = ?').run('writer', writer.id);
    db.prepare('UPDATE accounts SET role = ? WHERE id = ?').run('reader', reader.id);

    tokens.owner = store.createSession(owner.id).token;
    tokens.writer = store.createSession(writer.id).token;
    tokens.reader = store.createSession(reader.id).token;

    const router = createRouter();
    mountVidRoutes(router, { db, store });
    server = http.createServer(router.listener);
    await new Promise((resolve) => server.listen(0, resolve));
    port = server.address().port;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) db.close();
  });

  it('writer POST /vid/projects -> 201', async () => {
    const res = await request(port, '/vid/projects', {
      method: 'POST',
      token: tokens.writer,
      body: { name: 'Writer Project', template: 'tutorial' },
    });
    assert.equal(res.status, 201);
    assert.ok(res.body?.project?.id);
    assert.equal(res.body.project.name, 'Writer Project');
  });

  it('reader POST /vid/projects -> 403', async () => {
    const res = await request(port, '/vid/projects', {
      method: 'POST',
      token: tokens.reader,
      body: { name: 'Reader Project' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.body?.error, 'forbidden');
  });

  it('reader GET /vid/exports -> 200', async () => {
    const res = await request(port, '/vid/exports', { token: tokens.reader });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body?.exports));
  });

  it('owner DELETE /vid/projects/:id -> 200', async () => {
    const created = await request(port, '/vid/projects', {
      method: 'POST',
      token: tokens.owner,
      body: { name: 'Owner Project' },
    });
    assert.equal(created.status, 201);
    const id = created.body.project.id;

    const res = await request(port, `/vid/projects/${id}`, {
      method: 'DELETE',
      token: tokens.owner,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body?.deleted, true);

    const gone = await request(port, `/vid/projects/${id}`, { token: tokens.owner });
    assert.equal(gone.status, 404);
  });

  it('reader GET /vid/projects -> 200', async () => {
    const res = await request(port, '/vid/projects', { token: tokens.reader });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body?.projects));
  });

  it('reader GET /vid/library -> 200', async () => {
    const res = await request(port, '/vid/library', { token: tokens.reader });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body?.media));
  });

  it('reader POST /vid/render -> 403', async () => {
    const res = await request(port, '/vid/render', {
      method: 'POST',
      token: tokens.reader,
      body: { projectId: 'whatever' },
    });
    assert.equal(res.status, 403);
  });

  it('reader POST /vid/library -> 403', async () => {
    const res = await request(port, '/vid/library', {
      method: 'POST',
      token: tokens.reader,
      body: { type: 'video', path: 'clip.mp4', title: 'Clip' },
    });
    assert.equal(res.status, 403);
  });

  it('reader PUT /vid/projects/:id -> 403', async () => {
    const created = await request(port, '/vid/projects', {
      method: 'POST',
      token: tokens.writer,
      body: { name: 'Guarded Project' },
    });
    const id = created.body.project.id;

    const res = await request(port, `/vid/projects/${id}`, {
      method: 'PUT',
      token: tokens.reader,
      body: { name: 'Renamed by reader' },
    });
    assert.equal(res.status, 403);
  });

  it('writer POST /vid/render -> 201 and the export becomes visible to readers', async () => {
    const created = await request(port, '/vid/projects', {
      method: 'POST',
      token: tokens.writer,
      body: { name: 'Render Project' },
    });
    const id = created.body.project.id;

    const render = await request(port, '/vid/render', {
      method: 'POST',
      token: tokens.writer,
      body: { projectId: id, published: true },
    });
    assert.equal(render.status, 201);

    const exportsRes = await request(port, '/vid/exports', { token: tokens.reader });
    assert.equal(exportsRes.status, 200);
    assert.ok(exportsRes.body.exports.some((item) => item.projectId === id));
  });

  it('unauthenticated request -> 401', async () => {
    const res = await request(port, '/vid/projects');
    assert.equal(res.status, 401);
  });
});
