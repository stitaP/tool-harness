// US0254: Tests for the shared media library service and its HTTP routes.
// Covers the card's acceptance criteria:
//   - POST /api/media with valid data -> 201 media row
//   - GET /api/media?q=arrow&tag=guide -> filtered results using FTS
//   - recordUsage adds page_url to used_in array atomically
//   - deleteMedia marks deleted_at but keeps file, list excludes deleted
//   - Role enforcement: reader POST -> 403
// and the card's test cases (image+tag search, video usage on two pages,
// soft delete, concurrent recordUsage with no lost updates).

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';

import { openDatabase } from '../../src/db/sqlite.mjs';
import { createLibrary, buildFtsQuery } from '../../src/media/library.mjs';
import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';
import { createMediaRoutes } from '../../src/server/routes/media.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

let tmpDir;
let dbPath;
let mediaRoot;
let db;
let library;
let store;
let server;
let baseUrl;

// Accounts and their session tokens.
let ownerToken;
let writerToken;
let readerToken;

before(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'portalforge-media-'));
  dbPath = join(tmpDir, 'media-test.sqlite');
  mediaRoot = join(tmpDir, 'media-files');
  mkdirSync(mediaRoot, { recursive: true });

  db = openDatabase(dbPath);
  library = createLibrary(db, { mediaRoot });
  store = createAccounts(db);

  // owner (first signup), writer (promoted), reader.
  const owner = store.signup('owner@example.com', 'secret-password');
  const writer = store.signup('writer@example.com', 'secret-password');
  const reader = store.signup('reader@example.com', 'secret-password');
  db.prepare("UPDATE accounts SET role = 'writer' WHERE id = ?").run(writer.id);
  ownerToken = store.createSession(owner.id).token;
  writerToken = store.createSession(writer.id).token;
  readerToken = store.createSession(reader.id).token;

  const handler = createMediaRoutes({ db, store });
  server = createServer((req, res) => handler(req, res));
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((done) => server.close(done));
  db.close();
  rmSync(tmpDir, { recursive: true, force: true });
});

/**
 * Minimal HTTP helper: JSON in/out with an optional session cookie.
 * @param {string} method
 * @param {string} path
 * @param {{body?:object, token?:string}} [options]
 */
function request(method, path, options = {}) {
  const headers = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.cookie = `${SESSION_COOKIE}=${options.token}`;
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

describe('media library service (unit)', () => {
  test('createMedia stores an image row with tags and empty used_in', () => {
    const row = library.createMedia({
      project_id: 'proj-1',
      type: 'image',
      path: 'diagrams/blue-arrow.png',
      title: 'Blue arrow diagram',
      tags: ['guide', 'diagram'],
    });
    assert.ok(row.id, 'row has an id');
    assert.equal(row.type, 'image');
    assert.equal(row.project_id, 'proj-1');
    assert.equal(row.title, 'Blue arrow diagram');
    assert.deepEqual(row.tags, ['guide', 'diagram']);
    assert.deepEqual(row.used_in, []);
    assert.equal(row.deleted_at, null);
    assert.ok(row.created_at);
  });

  test('createMedia validates type and path', () => {
    assert.throws(() => library.createMedia({ type: 'hologram', path: 'x.png' }), /type must be one of/);
    assert.throws(() => library.createMedia({ type: 'image', path: '   ' }), /path is required/);
  });

  test('search by tag returns the image (card test case 1)', () => {
    const rows = library.listMedia({ tag: 'guide' });
    assert.ok(rows.some((r) => r.title === 'Blue arrow diagram'));
    assert.ok(rows.every((r) => r.tags.includes('guide')));
  });

  test('full-text search finds media by title and tag words', () => {
    library.createMedia({ type: 'video', path: 'clips/onboarding.mp4', title: 'Onboarding walkthrough', tags: ['tutorial'] });
    const byTitle = library.listMedia({ q: 'onboarding' });
    assert.ok(byTitle.some((r) => r.title === 'Onboarding walkthrough'));
    const byTag = library.listMedia({ q: 'tutorial' });
    assert.ok(byTag.some((r) => r.title === 'Onboarding walkthrough'));
    assert.equal(library.listMedia({ q: 'nonexistent-thing' }).length, 0);
  });

  test('listMedia filters by project_id and type and paginates', () => {
    const proj = library.listMedia({ project_id: 'proj-1' });
    assert.ok(proj.length > 0);
    assert.ok(proj.every((r) => r.project_id === 'proj-1'));
    const videos = library.listMedia({ type: 'video' });
    assert.ok(videos.length > 0);
    assert.ok(videos.every((r) => r.type === 'video'));
    const page = library.listMedia({ limit: 1, offset: 0 });
    assert.equal(page.length, 1);
  });

  test('getMedia returns one row; unknown id -> null', () => {
    const created = library.createMedia({ type: 'file', path: 'docs/spec.pdf', title: 'Spec' });
    assert.equal(library.getMedia(created.id).title, 'Spec');
    assert.equal(library.getMedia('no-such-id'), null);
  });

  test('updateMedia changes title/tags and keeps FTS in sync', () => {
    const created = library.createMedia({ type: 'image', path: 'shots/old-name.png', title: 'Old name', tags: ['old'] });
    const updated = library.updateMedia(created.id, { title: 'New name', tags: ['new-tag'] });
    assert.equal(updated.title, 'New name');
    assert.deepEqual(updated.tags, ['new-tag']);
    assert.equal(library.listMedia({ q: 'old name' }).length, 0);
    assert.ok(library.listMedia({ q: 'new name' }).some((r) => r.id === created.id));
    assert.ok(library.listMedia({ tag: 'new-tag' }).some((r) => r.id === created.id));
    assert.equal(library.listMedia({ tag: 'old' }).length, 0);
  });

  test('recordUsage on two pages -> used_in has both (card test case 2)', () => {
    const video = library.createMedia({ type: 'video', path: 'clips/demo.mp4', title: 'Demo clip', tags: ['demo'] });
    const after1 = library.recordUsage(video.id, '/docs/getting-started');
    assert.deepEqual(after1.used_in, ['/docs/getting-started']);
    const after2 = library.recordUsage(video.id, '/docs/advanced');
    assert.deepEqual(after2.used_in, ['/docs/getting-started', '/docs/advanced']);
    // Recording the same page twice does not duplicate it.
    const dedup = library.recordUsage(video.id, '/docs/getting-started');
    assert.equal(dedup.used_in.filter((u) => u === '/docs/getting-started').length, 1);
    // unrecordUsage removes one page again.
    const removed = library.unrecordUsage(video.id, '/docs/advanced');
    assert.deepEqual(removed.used_in, ['/docs/getting-started']);
    assert.throws(() => library.recordUsage(video.id, '   '), /page_url is required/);
    assert.throws(() => library.recordUsage('no-such-id', '/x'), (err) => err.status === 404);
  });

  test('deleteMedia soft-deletes: deleted_at set, file kept, GET returns, list excludes (card test case 3)', () => {
    const filePath = join(mediaRoot, 'doomed.png');
    writeFileSync(filePath, 'png-bytes');
    const created = library.createMedia({ type: 'image', path: 'doomed.png', title: 'Doomed image', tags: ['temp'] });
    const deleted = library.deleteMedia(created.id);
    assert.ok(deleted.deleted_at, 'deleted_at is set');
    assert.ok(existsSync(filePath), 'the file is kept on disk');
    const fetched = library.getMedia(created.id);
    assert.ok(fetched, 'GET still returns the row');
    assert.ok(fetched.deleted_at);
    assert.equal(library.listMedia({}).some((r) => r.id === created.id), false, 'list excludes deleted');
    assert.equal(library.listMedia({ tag: 'temp' }).length, 0, 'tag search excludes deleted');
    assert.equal(library.listMedia({ q: 'doomed' }).length, 0, 'FTS excludes deleted');
    // Deleting again is idempotent.
    assert.ok(library.deleteMedia(created.id).deleted_at);
  });

  test('concurrent recordUsage from worker threads loses no updates (card test case 4)', async () => {
    const shared = library.createMedia({ type: 'image', path: 'shared.png', title: 'Shared', tags: [] });
    const workers = 4;
    const perWorker = 10;
    const workerCode = `
      const { parentPort, workerData } = require('node:worker_threads');
      (async () => {
        const { openDatabase } = await import(workerData.sqliteUrl);
        const { createLibrary } = await import(workerData.libraryUrl);
        const lib = createLibrary(openDatabase(workerData.dbPath), { mediaRoot: workerData.mediaRoot });
        for (let i = 0; i < workerData.count; i++) {
          lib.recordUsage(workerData.mediaId, workerData.prefix + '-' + i);
        }
        parentPort.postMessage({ ok: true });
      })().catch((err) => parentPort.postMessage({ ok: false, error: err.message }));
    `;
    const results = await Promise.all(
      Array.from({ length: workers }, (_, w) =>
        new Promise((done) => {
          const worker = new Worker(workerCode, {
            eval: true,
            workerData: {
              dbPath,
              mediaRoot,
              mediaId: shared.id,
              count: perWorker,
              prefix: `worker-${w}`,
              sqliteUrl: pathToFileURL(join(projectRoot, 'src', 'db', 'sqlite.mjs')).href,
              libraryUrl: pathToFileURL(join(projectRoot, 'src', 'media', 'library.mjs')).href,
            },
          });
          worker.on('message', (msg) => { worker.terminate(); done(msg); });
          worker.on('error', (err) => done({ ok: false, error: err.message }));
        }),
      ),
    );
    for (const msg of results) {
      assert.equal(msg.ok, true, `worker failed: ${msg.error ?? ''}`);
    }
    const final = library.getMedia(shared.id);
    assert.equal(final.used_in.length, workers * perWorker, 'every usage recorded (no lost updates)');
    assert.equal(new Set(final.used_in).size, workers * perWorker, 'all page urls distinct');
  });

  test('resolvePath joins mediaRoot and rejects traversal', () => {
    assert.equal(library.resolvePath('a/b.png'), join(mediaRoot, 'a/b.png'));
    assert.equal(library.resolvePath('/etc/passwd'), '/etc/passwd');
    assert.throws(() => library.resolvePath('../outside.png'), /escapes the media root/);
  });

  test('buildFtsQuery quotes tokens so FTS syntax cannot be injected', () => {
    assert.equal(buildFtsQuery('blue arrow'), '"blue" "arrow"');
    assert.equal(buildFtsQuery('arr*'), '"arr"*');
    assert.equal(buildFtsQuery('   '), '');
    // An FTS-syntax injection attempt is treated as plain words, not as OR:
    // it matches nothing instead of returning every row.
    library.createMedia({ type: 'image', path: 'safe.png', title: 'Safe image', tags: ['safe'] });
    assert.equal(library.listMedia({ q: 'safe" OR tags MATCH "safe' }).length, 0);
  });
});

describe('media HTTP routes', () => {
  test('requires authentication: no cookie -> 401', async () => {
    const res = await request('GET', '/api/media');
    assert.equal(res.status, 401);
  });

  test('POST /api/media with valid data -> 201 media row (acceptance 1)', async () => {
    const res = await request('POST', '/api/media', {
      token: writerToken,
      body: { type: 'image', path: 'shots/hero.png', title: 'Hero shot', tags: ['marketing'], project_id: 'proj-9' },
    });
    assert.equal(res.status, 201);
    const { media } = await res.json();
    assert.ok(media.id);
    assert.equal(media.type, 'image');
    assert.equal(media.title, 'Hero shot');
    assert.deepEqual(media.tags, ['marketing']);
    assert.deepEqual(media.used_in, []);
  });

  test('POST /api/media with invalid data -> 400', async () => {
    const res = await request('POST', '/api/media', { token: writerToken, body: { type: 'image' } });
    assert.equal(res.status, 400);
  });

  test('reader POST -> 403 (acceptance 5)', async () => {
    const res = await request('POST', '/api/media', {
      token: readerToken,
      body: { type: 'image', path: 'nope.png', title: 'Nope' },
    });
    assert.equal(res.status, 403);
  });

  test('GET /api/media?q=arrow&tag=guide -> filtered results using FTS (acceptance 2)', async () => {
    // Fixtures: A matches both q and tag, B only the tag, C only the query.
    // Fixtures: A matches both q and tag, B only the tag, C only the query.
    // (Distinct titles: the unit tests above already created a
    // 'Blue arrow diagram' row with the same tags.)
    const a = library.createMedia({ type: 'image', path: 'a.png', title: 'Purple arrow chart', tags: ['guide', 'diagram'] });
    library.createMedia({ type: 'image', path: 'b.png', title: 'Login flow', tags: ['guide'] });
    library.createMedia({ type: 'video', path: 'c.mp4', title: 'Arrow animation', tags: ['demo'] });

    const byQuery = await request('GET', '/api/media?q=arrow', { token: readerToken });
    const { media: queryRows } = await byQuery.json();
    assert.equal(queryRows.length, 3, 'q=arrow matches image and video rows');

    const byTag = await request('GET', '/api/media?tag=guide', { token: readerToken });
    const { media: tagRows } = await byTag.json();
    assert.equal(tagRows.length, 3, 'tag=guide matches every guide row');
    assert.ok(tagRows.every((r) => r.tags.includes('guide')));

    // Combined filter = intersection of the two single-filter result sets
    // (the unit tests above also created an 'arrow'+guide row, so compute
    // the expectation instead of hard-coding ids).
    const queryIds = new Set(queryRows.map((r) => r.id));
    const expectedIds = tagRows.map((r) => r.id).filter((id) => queryIds.has(id));
    assert.ok(expectedIds.includes(a.id), 'fixture A is in the intersection');

    const both = await request('GET', '/api/media?q=arrow&tag=guide', { token: readerToken });
    assert.equal(both.status, 200);
    const { media: bothRows } = await both.json();
    assert.deepEqual(
      [...bothRows.map((r) => r.id)].sort(),
      [...expectedIds].sort(),
      'only rows matching q AND tag',
    );
    assert.ok(bothRows.every((r) => r.tags.includes('guide')));
  });

  test('GET /api/media/:id returns the row; unknown id -> 404', async () => {
    const created = library.createMedia({ type: 'audio', path: 'clips/beep.wav', title: 'Beep' });
    const res = await request('GET', `/api/media/${created.id}`, { token: readerToken });
    assert.equal(res.status, 200);
    const { media } = await res.json();
    assert.equal(media.id, created.id);
    assert.deepEqual(media.tags, []);

    const missing = await request('GET', '/api/media/does-not-exist', { token: readerToken });
    assert.equal(missing.status, 404);
  });

  test('PATCH /api/media/:id updates title/tags (writer only)', async () => {
    const created = library.createMedia({ type: 'image', path: 'patch.png', title: 'Before', tags: [] });
    const ok = await request('PATCH', `/api/media/${created.id}`, {
      token: writerToken,
      body: { title: 'After', tags: ['renamed'] },
    });
    assert.equal(ok.status, 200);
    const { media } = await ok.json();
    assert.equal(media.title, 'After');
    assert.deepEqual(media.tags, ['renamed']);

    const forbidden = await request('PATCH', `/api/media/${created.id}`, {
      token: readerToken,
      body: { title: 'Hacked' },
    });
    assert.equal(forbidden.status, 403);
  });

  test('DELETE /api/media/:id soft-deletes; GET still returns, list excludes', async () => {
    const created = library.createMedia({ type: 'image', path: 'delete-me.png', title: 'Delete me', tags: ['gone'] });
    const del = await request('DELETE', `/api/media/${created.id}`, { token: writerToken });
    assert.equal(del.status, 200);
    const { media } = await del.json();
    assert.ok(media.deleted_at);

    const get = await request('GET', `/api/media/${created.id}`, { token: readerToken });
    assert.equal(get.status, 200, 'GET still returns the soft-deleted row');
    assert.ok((await get.json()).media.deleted_at);

    const list = await request('GET', '/api/media', { token: readerToken });
    const rows = (await list.json()).media;
    assert.equal(rows.some((r) => r.id === created.id), false, 'list excludes deleted');

    const readerDel = await request('DELETE', `/api/media/${created.id}`, { token: readerToken });
    assert.equal(readerDel.status, 403, 'reader cannot delete');
  });

  test('POST /api/media/:id/usage records and removes page usage', async () => {
    const created = library.createMedia({ type: 'video', path: 'usage.mp4', title: 'Usage clip', tags: [] });

    const add = await request('POST', `/api/media/${created.id}/usage`, {
      token: writerToken,
      body: { page_url: '/docs/home' },
    });
    assert.equal(add.status, 200);
    assert.deepEqual((await add.json()).media.used_in, ['/docs/home']);

    const add2 = await request('POST', `/api/media/${created.id}/usage`, {
      token: writerToken,
      body: { page_url: '/docs/setup' },
    });
    assert.deepEqual((await add2.json()).media.used_in, ['/docs/home', '/docs/setup']);

    const remove = await request('POST', `/api/media/${created.id}/usage`, {
      token: writerToken,
      body: { page_url: '/docs/setup', action: 'remove' },
    });
    assert.deepEqual((await remove.json()).media.used_in, ['/docs/home']);

    const readerUsage = await request('POST', `/api/media/${created.id}/usage`, {
      token: readerToken,
      body: { page_url: '/docs/home' },
    });
    assert.equal(readerUsage.status, 403, 'reader cannot record usage');

    const missing = await request('POST', '/api/media/does-not-exist/usage', {
      token: writerToken,
      body: { page_url: '/x' },
    });
    assert.equal(missing.status, 404);
  });
});
