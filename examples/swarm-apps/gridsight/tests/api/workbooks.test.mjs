// Integration tests for the workbook CRUD API (US0014).
// Boots the real server from server.mjs on an ephemeral port with a throwaway
// SQLite database and exercises the endpoints over HTTP with fetch.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Point the storage layer at a temp database BEFORE importing server.mjs
// (src/db/sqlite.mjs opens the default instance at import time).
const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0014-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');

const { createServer } = await import('../../server.mjs');
const { createWorkbookHandlers } = await import('../../src/api/workbooks.mjs');

let server;
let base;

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(tmpDir, { recursive: true, force: true });
});

test('POST /api/workbooks creates a workbook and returns 201 with id', async () => {
  const res = await fetch(`${base}/api/workbooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test' }),
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.name, 'Test');
  assert.ok(typeof body.id === 'string' && body.id.length > 0, 'response has an id');
  assert.ok(body.created_at, 'response has created_at');
});

test('POST /api/workbooks without a name returns 400', async () => {
  const res = await fetch(`${base}/api/workbooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
});

test('GET /api/workbooks returns an array containing the created workbook', async () => {
  const created = await (
    await fetch(`${base}/api/workbooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Listed' }),
    })
  ).json();

  const res = await fetch(`${base}/api/workbooks`);
  assert.equal(res.status, 200);
  const list = await res.json();
  assert.ok(Array.isArray(list), 'response is an array');
  const found = list.find((w) => w.id === created.id);
  assert.ok(found, 'list contains the created workbook');
  assert.equal(found.name, 'Listed');
});

test('GET /api/workbooks/:id returns the single workbook', async () => {
  const created = await (
    await fetch(`${base}/api/workbooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Single' }),
    })
  ).json();

  const res = await fetch(`${base}/api/workbooks/${created.id}`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.id, created.id);
  assert.equal(body.name, 'Single');
});

test('PUT /api/workbooks/:id updates the name and returns 200', async () => {
  const created = await (
    await fetch(`${base}/api/workbooks`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Before' }),
    })
  ).json();

  const res = await fetch(`${base}/api/workbooks/${created.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'After' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.id, created.id);
  assert.equal(body.name, 'After');

  const check = await (await fetch(`${base}/api/workbooks/${created.id}`)).json();
  assert.equal(check.name, 'After', 'update is persisted');
});

test('GET /api/workbooks/:id for a missing workbook returns 404', async () => {
  const res = await fetch(`${base}/api/workbooks/does-not-exist`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.ok(body.error, 'error payload present');
});

test('PUT /api/workbooks/:id for a missing workbook returns 404', async () => {
  const res = await fetch(`${base}/api/workbooks/does-not-exist`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Nope' }),
  });
  assert.equal(res.status, 404);
});
