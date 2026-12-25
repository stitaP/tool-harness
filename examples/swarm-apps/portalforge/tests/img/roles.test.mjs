// US0266: HTTP integration tests for Img role enforcement.
// Run with: node --test tests/img/roles.test.mjs

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createServer } from 'node:http';

import { openDatabase } from '../../src/db/database.mjs';
import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';
import { createImgRoutes } from '../../src/img/routes.mjs';

let db;
let store;
let server;
let baseUrl;
const tokens = {};

before(async () => {
  db = openDatabase(':memory:');
  store = createAccounts(db);
  const owner = store.signup('img-owner@example.com', 'secret-password');
  const writer = store.signup('img-writer@example.com', 'secret-password');
  const reader = store.signup('img-reader@example.com', 'secret-password');
  db.prepare("UPDATE accounts SET role = 'writer' WHERE id = ?").run(writer.id);
  tokens.owner = store.createSession(owner.id).token;
  tokens.writer = store.createSession(writer.id).token;
  tokens.reader = store.createSession(reader.id).token;

  const handler = createImgRoutes({ db, store });
  server = createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
});

async function request(method, path, role, body) {
  const headers = {};
  if (role) headers.cookie = `${SESSION_COOKIE}=${tokens[role]}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json();
  return { response, payload };
}

async function capture(role = 'writer', title = 'Guide screenshot') {
  const { response, payload } = await request('POST', '/img/captures', role, {
    path: `captures/${title.toLowerCase().replaceAll(' ', '-')}.png`,
    title,
    tags: ['guide'],
  });
  assert.equal(response.status, 201);
  return payload.media;
}

describe('US0266 Img capture roles', () => {
  test('writer POST /img/captures -> 201 and stores an image', async () => {
    const media = await capture('writer');
    assert.ok(media.id);
    assert.equal(media.type, 'image');
    assert.deepEqual(media.tags, ['guide']);
  });

  test('owner POST /img/captures -> 201', async () => {
    const media = await capture('owner', 'Owner screenshot');
    assert.ok(media.id);
  });

  test('reader POST /img/captures -> 403 and does not create media', async () => {
    const before = await request('GET', '/img/library', 'reader');
    const { response, payload } = await request('POST', '/img/captures', 'reader', {
      path: 'captures/forbidden.png',
      title: 'Forbidden',
    });
    assert.equal(response.status, 403);
    assert.equal(payload.error, 'forbidden');
    const after = await request('GET', '/img/library', 'reader');
    assert.equal(after.payload.total, before.payload.total);
  });

  test('missing session POST /img/captures -> 401', async () => {
    const { response } = await request('POST', '/img/captures', null, {
      path: 'captures/anonymous.png',
    });
    assert.equal(response.status, 401);
  });
});

describe('US0266 Img library and export roles', () => {
  test('reader GET /img/library?tag=guide -> 200 with matching images', async () => {
    const { response, payload } = await request('GET', '/img/library?tag=guide', 'reader');
    assert.equal(response.status, 200);
    assert.ok(payload.total >= 1);
    assert.ok(payload.media.every((item) => item.tags.includes('guide')));
  });

  test('writer and owner can search the library', async () => {
    for (const role of ['writer', 'owner']) {
      const { response } = await request('GET', '/img/library?tag=guide', role);
      assert.equal(response.status, 200, role);
    }
  });

  test('reader GET /img/exports -> 200 for docs insertion', async () => {
    const media = await capture('writer', 'Exportable screenshot');
    const { response, payload } = await request(
      'GET',
      `/img/exports?id=${encodeURIComponent(media.id)}`,
      'reader',
    );
    assert.equal(response.status, 200);
    assert.equal(payload.media.id, media.id);
  });

  test('reader cannot create, update or delete library media', async () => {
    const media = await capture('writer', 'Reader cannot mutate');
    const created = await request('POST', '/img/library', 'reader', {
      path: 'captures/no.png',
    });
    assert.equal(created.response.status, 403);
    const updated = await request('PUT', `/img/library/${media.id}`, 'reader', {
      title: 'Changed by reader',
    });
    assert.equal(updated.response.status, 403);
    const deleted = await request('DELETE', `/img/library/${media.id}`, 'reader');
    assert.equal(deleted.response.status, 403);
  });

  test('writer PUT /img/library/:id -> 200', async () => {
    const media = await capture('writer', 'Before annotation');
    const { response, payload } = await request('PUT', `/img/library/${media.id}`, 'writer', {
      title: 'After annotation',
      tags: ['guide', 'annotated'],
    });
    assert.equal(response.status, 200);
    assert.equal(payload.media.title, 'After annotation');
    assert.ok(payload.media.tags.includes('annotated'));
  });

  test('owner DELETE /img/library/:id -> 200 and purges it from library results', async () => {
    const media = await capture('writer', 'Purge this screenshot');
    const { response, payload } = await request('DELETE', `/img/library/${media.id}`, 'owner');
    assert.equal(response.status, 200);
    assert.equal(payload.media.id, media.id);
    assert.ok(payload.media.deleted_at);
    const list = await request('GET', '/img/library', 'reader');
    assert.equal(list.payload.media.some((item) => item.id === media.id), false);
  });
});

describe('US0266 Img editor roles', () => {
  test('writer can save an annotation and reader cannot', async () => {
    const media = await capture('writer', 'Editor source');
    const saved = await request('PUT', `/img/editor/${media.id}`, 'writer', {
      title: 'Annotated guide',
      tags: ['guide', 'arrow'],
    });
    assert.equal(saved.response.status, 200);
    assert.equal(saved.payload.media.title, 'Annotated guide');

    const forbidden = await request('PUT', `/img/editor/${media.id}`, 'reader', {
      title: 'Reader annotation',
    });
    assert.equal(forbidden.response.status, 403);
  });

  test('owner can create an editor image', async () => {
    const { response, payload } = await request('POST', '/img/editor', 'owner', {
      path: 'editor/owner.png',
      title: 'Owner annotation',
    });
    assert.equal(response.status, 201);
    assert.equal(payload.media.type, 'image');
  });
});
