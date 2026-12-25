// Integration tests for the cell comments REST API (US0098).
// Boots the real server from server.mjs on an ephemeral port with a throwaway
// SQLite database and exercises the endpoints over HTTP with fetch.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateCellRef, CELL_REF_RE } from '../../src/api/comments.mjs';

// Point the storage layer at a temp database BEFORE importing server.mjs
// (src/db/sqlite.mjs opens the default instance at import time).
const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0098-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');
// Increase rate limit for tests to avoid 429 errors during test runs
process.env.RATE_LIMIT_MAX = '1000';

const { createServer } = await import('../../server.mjs');

let server;
let base;

/** Minimal cookie jar so a session can be kept across requests. */
class Session {
  constructor() {
    this.cookies = new Map();
    this.csrf = null;
  }

  capture(res) {
    const raw = res.headers.getSetCookie?.() ?? [];
    for (const cookie of raw) {
      const [pair] = cookie.split(';');
      const idx = pair.indexOf('=');
      if (idx === -1) continue;
      const name = pair.slice(0, idx).trim();
      const value = pair.slice(idx + 1).trim();
      if (value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
      if (name === 'gridsight_csrf') this.csrf = value;
    }
  }

  header() {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  async request(path, { method = 'GET', body, headers = {} } = {}) {
    const allHeaders = { ...headers };
    const cookie = this.header();
    if (cookie) allHeaders.cookie = cookie;
    if (body !== undefined) allHeaders['content-type'] = 'application/json';
    if (this.csrf && method !== 'GET' && method !== 'HEAD') {
      allHeaders['x-csrf-token'] = this.csrf;
    }
    const res = await fetch(`${base}${path}`, {
      method,
      headers: allHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.capture(res);
    return res;
  }
}

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  rmSync(tmpDir, { recursive: true, force: true });
});

let userCounter = 0;

async function registerUser() {
  userCounter += 1;
  const session = new Session();
  const res = await session.request('/api/auth/register', {
    method: 'POST',
    body: { email: `user${userCounter}@example.com`, password: 'password123' },
  });
  assert.equal(res.status, 201, 'user registration succeeds');
  return session;
}

async function createWorkbook(session, name) {
  const res = await session.request('/api/workbooks', { method: 'POST', body: { name } });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.ok(body.id, 'workbook has an id');
  return body;
}

async function createShareLink(session, workbookId) {
  const res = await session.request(`/api/workbooks/${workbookId}/share`, {
    method: 'POST',
    body: {},
  });
  assert.equal(res.status, 201);
  return res.json();
}

async function createComment(session, workbookId, content, cell = 'A1', sheet = 'Sheet1') {
  const res = await session.request(`/api/workbooks/${workbookId}/comments`, {
    method: 'POST',
    body: { sheet, cell, content },
  });
  assert.equal(res.status, 201, 'comment creation succeeds');
  return res.json();
}

describe('cell comments REST API', () => {
  test('cell_ref validation accepts A1-style references and rejects the rest', () => {
    assert.equal(CELL_REF_RE.test('A1'), true);
    assert.equal(validateCellRef('a1'), 'A1');
    assert.equal(validateCellRef('BC12'), 'BC12');
    for (const bad of ['A', '1', 'A0', 'A1:B2', 'not-a-cell', '']) {
      assert.throws(() => validateCellRef(bad), /A1-style cell reference/);
    }
  });

  test('POST /api/workbooks/:id/comments creates a comment and returns 201', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    const res = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { sheet: 'Sheet1', cell: 'A1', content: 'First comment' },
    });
    assert.equal(res.status, 201, 'create comment returns 201');
    const comment = await res.json();
    assert.ok(comment.id, 'comment has an id');
    assert.equal(comment.workbook_id, workbook.id);
    assert.equal(comment.sheet_name, 'Sheet1');
    assert.equal(comment.cell_ref, 'A1');
    assert.equal(comment.content, 'First comment');
    assert.ok(comment.created_at, 'comment has created_at');
    assert.ok(comment.updated_at, 'comment has updated_at');
    assert.ok(comment.user_id, 'comment has user_id');
  });

  test('POST /api/workbooks/:id/comments validates its input', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    // Missing sheet
    let res = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { cell: 'A1', content: 'No sheet' },
    });
    assert.equal(res.status, 400, 'missing sheet returns 400');

    // Missing cell
    res = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { sheet: 'Sheet1', content: 'No cell' },
    });
    assert.equal(res.status, 400, 'missing cell returns 400');

    // Missing content
    res = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { sheet: 'Sheet1', cell: 'A1' },
    });
    assert.equal(res.status, 400, 'missing content returns 400');

    // Empty content
    res = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { sheet: 'Sheet1', cell: 'A1', content: '' },
    });
    assert.equal(res.status, 400, 'empty content returns 400');
  });

  test('POST /api/workbooks/:id/comments with an invalid cell_ref returns 400', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    for (const cell of ['not-a-cell', 'A', '1A', 'A0', 'A1:B2', '']) {
      const res = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
        method: 'POST',
        body: { sheet: 'Sheet1', cell, content: 'Invalid cell' },
      });
      assert.equal(res.status, 400, `cell_ref ${JSON.stringify(cell)} is rejected`);
    }
  });

  test('GET /api/workbooks/:id/comments returns an array of comments with user info', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    await createComment(owner, workbook.id, 'Comment 1');
    await createComment(owner, workbook.id, 'Comment 2');

    const res = await owner.request(`/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=A1`);
    assert.equal(res.status, 200);
    const comments = await res.json();
    assert.ok(Array.isArray(comments), 'response is an array');
    assert.equal(comments.length, 2, 'two comments returned');
    assert.equal(comments[0].content, 'Comment 1');
    assert.equal(comments[1].content, 'Comment 2');
    assert.ok(comments[0].user_email, 'comment carries user info');
  });

  test('GET /api/workbooks/:id/comments requires the cell and sheet filters', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    const res = await owner.request(`/api/workbooks/${workbook.id}/comments`);
    assert.equal(res.status, 400, 'missing cell/sheet filters return 400');
  });

  test('GET /api/workbooks/:id/comments with an invalid cell_ref returns 400', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    const res = await owner.request(`/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=nope`);
    assert.equal(res.status, 400, 'invalid cell_ref returns 400');
  });

  test('PUT /api/workbooks/:id/comments/:commentId updates comment content', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');
    const comment = await createComment(owner, workbook.id, 'Original content');

    const updateRes = await owner.request(`/api/workbooks/${workbook.id}/comments/${comment.id}`, {
      method: 'PUT',
      body: { content: 'Updated content' },
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.id, comment.id);
    assert.equal(updated.content, 'Updated content');
    assert.ok(updated.updated_at, 'updated_at is present');
    assert.ok(
      Date.parse(updated.updated_at) >= Date.parse(comment.created_at),
      'updated_at is not older than created_at',
    );
  });

  test('PUT /api/workbooks/:id/comments/:commentId without content returns 400', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');
    const comment = await createComment(owner, workbook.id, 'Original');

    const res = await owner.request(`/api/workbooks/${workbook.id}/comments/${comment.id}`, {
      method: 'PUT',
      body: {},
    });
    assert.equal(res.status, 400);
  });

  test('DELETE /api/workbooks/:id/comments/:commentId removes the comment', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');
    const comment = await createComment(owner, workbook.id, 'To be deleted');

    const deleteRes = await owner.request(`/api/workbooks/${workbook.id}/comments/${comment.id}`, {
      method: 'DELETE',
    });
    assert.equal(deleteRes.status, 200);
    assert.deepEqual(await deleteRes.json(), { ok: true });

    const listRes = await owner.request(`/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=A1`);
    const comments = await listRes.json();
    assert.equal(comments.length, 0, 'comment is removed from list');
  });

  test('Non-owner cannot update another user\'s comment (returns 403)', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');
    const comment = await createComment(owner, workbook.id, 'Owner comment');

    const updateRes = await other.request(`/api/workbooks/${workbook.id}/comments/${comment.id}`, {
      method: 'PUT',
      body: { content: 'Hijacked' },
    });
    assert.equal(updateRes.status, 403, 'non-owner cannot update');
  });

  test('Non-owner cannot delete another user\'s comment (returns 403)', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');
    const comment = await createComment(owner, workbook.id, 'Owner comment');

    const deleteRes = await other.request(`/api/workbooks/${workbook.id}/comments/${comment.id}`, {
      method: 'DELETE',
    });
    assert.equal(deleteRes.status, 403, 'non-owner cannot delete');
  });

  test('Shared read-only workbook allows GET but blocks comment writes', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const collaborator = await registerUser();
    const workbook = await createWorkbook(owner, 'Shared workbook');
    const share = await createShareLink(owner, workbook.id);
    const comment = await createComment(owner, workbook.id, 'Owner comment');

    // GET is allowed for a read-only share.
    const listRes = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}&sheet=Sheet1&cell=A1`,
    );
    assert.equal(listRes.status, 200, 'share user can list comments');
    const comments = await listRes.json();
    assert.equal(comments.length, 1);

    // Writes are blocked for a read-only share.
    const forbiddenCreate = await collaborator.request(
      `/api/workbooks/${workbook.id}/comments?share=${share.token}`,
      { method: 'POST', body: { sheet: 'Sheet1', cell: 'A1', content: 'Not allowed' } },
    );
    assert.equal(forbiddenCreate.status, 403, 'share user cannot create a comment');

    const forbiddenEdit = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments/${comment.id}?share=${share.token}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'Hijacked' }),
      },
    );
    assert.equal(forbiddenEdit.status, 403, 'share user cannot edit a comment');

    const forbiddenDelete = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments/${comment.id}?share=${share.token}`,
      { method: 'DELETE' },
    );
    assert.equal(forbiddenDelete.status, 403, 'share user cannot delete a comment');
  });

  test('Unauthenticated request returns 401', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    const res = await fetch(`${base}/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sheet: 'Sheet1', cell: 'A1', content: 'No auth' }),
    });
    assert.equal(res.status, 401, 'unauthenticated request returns 401');
  });

  test('Comment content exceeding MAX_COMMENT_LENGTH returns 400', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    const longContent = 'x'.repeat(2001); // MAX_COMMENT_LENGTH is 2000
    const res = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { sheet: 'Sheet1', cell: 'A1', content: longContent },
    });
    assert.equal(res.status, 400, 'over-length comment returns 400');
  });

  test('Pagination params work for GET (limit/offset)', { timeout: 10000 }, async () => {
    const owner = await registerUser();
    const workbook = await createWorkbook(owner, 'Test workbook');

    for (let i = 1; i <= 5; i += 1) {
      await createComment(owner, workbook.id, `Comment ${i}`);
    }

    const limitRes = await owner.request(
      `/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=A1&limit=2`,
    );
    assert.equal(limitRes.status, 200);
    const limited = await limitRes.json();
    assert.equal(limited.length, 2, 'limit parameter works');

    const offsetRes = await owner.request(
      `/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=A1&offset=2&limit=2`,
    );
    assert.equal(offsetRes.status, 200);
    const offset = await offsetRes.json();
    assert.equal(offset.length, 2, 'offset parameter works');
    assert.equal(offset[0].content, 'Comment 3', 'offset skips correctly');

    const invalidRes = await owner.request(
      `/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=A1&limit=abc`,
    );
    assert.equal(invalidRes.status, 400, 'invalid limit returns 400');
  });
});
