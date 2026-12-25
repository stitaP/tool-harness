// Integration tests for the share + comments workflows (US0096).
// Boots the real server on an ephemeral port with a throwaway SQLite database
// and drives the API over HTTP with fetch:
//   create workbook -> share -> access via link -> comment -> reply -> revoke
// Also checks the OpenAPI document documents every share/comments endpoint.

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Point the storage layer at a temp database BEFORE importing server.mjs.
const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0096-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');

const { createServer } = await import('../server.mjs');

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
  await new Promise((resolve) => server.close(resolve));
  rmSync(tmpDir, { recursive: true, force: true });
});

let ownerCounter = 0;

async function registerOwner() {
  ownerCounter += 1;
  const session = new Session();
  const res = await session.request('/api/auth/register', {
    method: 'POST',
    body: { email: `owner${ownerCounter}@example.com`, password: 'password123' },
  });
  assert.equal(res.status, 201, 'owner registration succeeds');
  return session;
}

async function createWorkbook(session, name) {
  const res = await session.request('/api/workbooks', { method: 'POST', body: { name } });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.ok(body.id, 'workbook has an id');
  return body;
}

describe('share + comments integration', () => {
  test('full workflow: create -> share -> access -> comment -> reply -> revoke', async () => {
    const owner = await registerOwner();
    const workbook = await createWorkbook(owner, 'Shared workbook');

    // 1. Owner creates a share link.
    const shareRes = await owner.request(`/api/workbooks/${workbook.id}/share`, {
      method: 'POST',
      body: {},
    });
    assert.equal(shareRes.status, 201, 'share link created');
    const share = await shareRes.json();
    assert.ok(share.token, 'share response contains a token');
    assert.ok(share.id, 'share response contains a share id');
    assert.equal(share.readOnly, true);

    // 2. The share link grants read access to the workbook.
    const linkRes = await fetch(`${base}/api/workbooks/${workbook.id}?share=${share.token}`);
    assert.equal(linkRes.status, 200, 'share link can read the workbook');
    const linked = await linkRes.json();
    assert.equal(linked.id, workbook.id);

    // 3. The share link is read-only: every mutating endpoint is blocked
    //    except POST /api/workbooks/:id/comments.
    const blocked = await fetch(`${base}/api/workbooks/${workbook.id}?share=${share.token}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed by share user' }),
    });
    assert.equal(blocked.status, 403, 'share link cannot rename the workbook');

    const blockedShare = await fetch(`${base}/api/workbooks/${workbook.id}/share?share=${share.token}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(blockedShare.status, 403, 'share link cannot create another share');

    // 4. A share user adds a comment through the share link.
    const commentRes = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sheet: 'Sheet1', cell: 'A1', content: 'Comment from share user' }),
      },
    );
    assert.equal(commentRes.status, 201, 'share user can create a comment');
    const comment = await commentRes.json();
    assert.equal(comment.content, 'Comment from share user');
    assert.equal(comment.cell_ref, 'A1');

    // 5. The comment appears in GET /comments for the share link.
    const listRes = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}&sheet=Sheet1&cell=A1`,
    );
    assert.equal(listRes.status, 200);
    const comments = await listRes.json();
    assert.equal(comments.length, 1);
    assert.equal(comments[0].id, comment.id);

    // 6. A reply is added through the share link and shows up too.
    const replyRes = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sheet: 'Sheet1', cell: 'A1', content: 'Reply from share user' }),
      },
    );
    assert.equal(replyRes.status, 201);
    const reply = await replyRes.json();

    const listAfter = await (
      await fetch(
        `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}&sheet=Sheet1&cell=A1`,
      )
    ).json();
    assert.equal(listAfter.length, 2, 'comment and reply are both listed');
    assert.deepEqual(
      listAfter.map((c) => c.content),
      ['Comment from share user', 'Reply from share user'],
    );

    // 7. The share user cannot edit the owner's comment.
    const ownerCommentRes = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { sheet: 'Sheet1', cell: 'B2', content: 'Owner comment' },
    });
    assert.equal(ownerCommentRes.status, 201);
    const ownerComment = await ownerCommentRes.json();

    const forbiddenEdit = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments/${ownerComment.id}?share=${share.token}`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: 'Hijacked' }),
      },
    );
    assert.equal(forbiddenEdit.status, 403, 'share user cannot edit the owner comment');

    const forbiddenDelete = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments/${ownerComment.id}?share=${share.token}`,
      { method: 'DELETE' },
    );
    assert.equal(forbiddenDelete.status, 403, 'share user cannot delete the owner comment');

    // 8. The owner edits and deletes their own comment through the session.
    const editRes = await owner.request(
      `/api/workbooks/${workbook.id}/comments/${ownerComment.id}`,
      { method: 'PUT', body: { content: 'Owner comment (edited)' } },
    );
    assert.equal(editRes.status, 200, 'owner can edit their comment');
    const edited = await editRes.json();
    assert.equal(edited.content, 'Owner comment (edited)');

    const deleteRes = await owner.request(
      `/api/workbooks/${workbook.id}/comments/${ownerComment.id}`,
      { method: 'DELETE' },
    );
    assert.equal(deleteRes.status, 200, 'owner can delete their comment');
    assert.deepEqual(await deleteRes.json(), { ok: true });

    // 9. The owner revokes the share; the link is rejected with 403.
    const revokeRes = await owner.request(`/api/workbooks/${workbook.id}/share`, {
      method: 'DELETE',
      body: { shareId: share.id },
    });
    assert.equal(revokeRes.status, 200, 'share revoked');

    const afterRevoke = await fetch(`${base}/api/workbooks/${workbook.id}?share=${share.token}`);
    assert.equal(afterRevoke.status, 403, 'revoked share link returns 403');

    const commentAfterRevoke = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sheet: 'Sheet1', cell: 'A1', content: 'After revoke' }),
      },
    );
    assert.equal(commentAfterRevoke.status, 403, 'revoked share link cannot comment');

    // The comments themselves are untouched by the revocation.
    const ownerList = await owner.request(
      `/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=A1`,
    );
    assert.equal(ownerList.status, 200);
    const ownerComments = await ownerList.json();
    assert.equal(ownerComments.length, 2);
    assert.ok(ownerComments.some((c) => c.id === reply.id));
  });

  test('share link cannot be used on another workbook', async () => {
    const owner = await registerOwner();
    const first = await createWorkbook(owner, 'First');
    const second = await createWorkbook(owner, 'Second');

    const shareRes = await owner.request(`/api/workbooks/${first.id}/share`, {
      method: 'POST',
      body: {},
    });
    assert.equal(shareRes.status, 201);
    const share = await shareRes.json();

    const res = await fetch(`${base}/api/workbooks/${second.id}?share=${share.token}`);
    assert.equal(res.status, 403, 'share token is scoped to its workbook');
  });

  test('an invalid share token is rejected with 403', async () => {
    const res = await fetch(`${base}/api/workbooks/whatever?share=not-a-real-token`);
    assert.equal(res.status, 403);
  });

  test('creating a share link requires an authenticated session', async () => {
    const owner = await registerOwner();
    const workbook = await createWorkbook(owner, 'Needs auth');
    const anonymous = new Session();
    const res = await anonymous.request(`/api/workbooks/${workbook.id}/share`, {
      method: 'POST',
      body: {},
    });
    assert.equal(res.status, 401);
  });
});

describe('OpenAPI document', () => {
  const spec = readFileSync(new URL('../docs/api.openapi.yaml', import.meta.url), 'utf8');

  test('documents the share endpoints', () => {
    assert.match(spec, /\/api\/workbooks\/\{id\}\/share:/);
    assert.match(spec, /^\s{4}post:/m);
    assert.match(spec, /^\s{4}delete:/m);
  });

  test('documents the comments endpoints', () => {
    assert.match(spec, /\/api\/workbooks\/\{id\}\/comments:/);
    assert.match(spec, /\/api\/workbooks\/\{id\}\/comments\/\{commentId\}:/);
  });

  test('declares cookie authentication and the share query parameter', () => {
    assert.match(spec, /cookieAuth:/);
    assert.match(spec, /in: cookie/);
    assert.match(spec, /name: gridsight_session/);
    assert.match(spec, /name: share/);
    assert.match(spec, /in: query/);
  });
});
