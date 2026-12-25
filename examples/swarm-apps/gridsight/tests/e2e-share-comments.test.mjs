// End-to-end test for the sharing and comments workflow (US0097).
//
// Drives the real HTTP API (node:test + fetch) through the complete flow:
//   1. POST /api/login                     -> session cookie
//   2. POST /api/workbooks                 -> create workbook
//   3. POST /api/workbooks/:id/import      -> import CSV, verify data loaded
//   4. PUT  /api/workbooks/:id             -> write formulas, verify recalc
//   5. POST /api/workbooks/:id/share       -> share token
//   6. GET  /api/workbooks/:id?share=      -> read-only data + formulas
//   7. POST /api/workbooks/:id/comments?share= -> comment via share link
//   8. GET  /api/workbooks/:id/comments?share= -> comment visible
//   9. GET  /api/workbooks/:id/export?format=xlsx&share= -> export
//  10. DELETE /api/workbooks/:id/share     -> revoke
//  11. GET  /api/workbooks/:id?share=      -> 403
//
// Plus: the owner adds a comment through the session and the share user adds
// one through the share link; both appear in the comment list.

import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Point the storage layer at a temp database BEFORE importing server.mjs.
const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0097-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');

const { createServer } = await import('../server.mjs');

const FIXTURE_PATH = fileURLToPath(new URL('../test/fixtures/sample.csv', import.meta.url));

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

function cellValue(sheet, ref) {
  const match = /^([A-Z]+)([0-9]+)$/.exec(ref);
  assert.ok(match, `bad cell ref ${ref}`);
  const col = match[1].split('').reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0);
  const row = Number(match[2]);
  const cell = sheet.cells.find((c) => c.row === row && c.col === col);
  return cell?.value;
}

describe('E2E: share + comments workflow', () => {
  test('steps 1-11: full share and comments workflow', async () => {
    const owner = await registerOwner();
    const email = `owner${ownerCounter}@example.com`;

    // ---- Step 1: POST /api/login -> session cookie -----------------------
    const loginSession = new Session();
    const loginRes = await loginSession.request('/api/login', {
      method: 'POST',
      body: { email, password: 'password123' },
    });
    assert.equal(loginRes.status, 200, 'login succeeds');
    const loginBody = await loginRes.json();
    assert.ok(loginBody.user?.id, 'login response contains the user');
    assert.equal(loginBody.user.email, email);
    const setCookies = loginRes.headers.getSetCookie?.() ?? [];
    assert.ok(
      setCookies.some((c) => c.startsWith('gridsight_session=')),
      'login sets the session cookie',
    );
    const meRes = await loginSession.request('/api/auth/me');
    assert.equal(meRes.status, 200, 'session cookie authenticates the owner');

    // ---- Step 2: POST /api/workbooks -> create workbook ------------------
    const createRes = await owner.request('/api/workbooks', {
      method: 'POST',
      body: { name: 'E2E Share Workbook' },
    });
    assert.equal(createRes.status, 201, 'workbook created');
    const workbook = await createRes.json();
    assert.ok(workbook.id, 'workbook has an id');
    const workbookId = workbook.id;

    // ---- Step 3: POST /api/workbooks/:id/import with CSV -----------------
    const csv = readFileSync(FIXTURE_PATH, 'utf8');
    const csvLines = csv.trim().split('\n');
    assert.equal(csvLines.length, 11, 'fixture has a header plus 10 data rows');
    assert.equal(csvLines[0].split(',').length, 5, 'fixture has 5 columns');

    const importRes = await owner.request(`/api/workbooks/${workbookId}/import`, {
      method: 'POST',
      body: { csv, sheet: 'Sheet1' },
    });
    assert.equal(importRes.status, 200, 'CSV import succeeds');
    const importBody = await importRes.json();
    assert.equal(importBody.rows, 11, 'all CSV rows were imported');
    assert.equal(importBody.cols, 5, 'all CSV columns were imported');

    const dataRes = await owner.request(`/api/workbooks/${workbookId}/data`);
    assert.equal(dataRes.status, 200);
    const data = await dataRes.json();
    assert.equal(data.sheets.length, 1);
    const sheet = data.sheets[0];
    assert.equal(sheet.name, 'Sheet1');
    assert.equal(sheet.cells.length, 55, '11 rows x 5 columns of cells are loaded');
    assert.equal(cellValue(sheet, 'A1'), 'Name');
    assert.equal(cellValue(sheet, 'A2'), 'John Doe');
    assert.equal(cellValue(sheet, 'D2'), '75000');

    // ---- Step 4: PUT /api/workbooks/:id with formulas -> recalc ----------
    const putRes = await owner.request(`/api/workbooks/${workbookId}`, {
      method: 'PUT',
      body: {
        name: 'E2E Share Workbook',
        sheet: 'Sheet1',
        cells: [
          { cell: 'G1', formula: '=SUM(D2:D11)' },
          { cell: 'G2', formula: '=AVERAGE(D2:D11)' },
          { cell: 'G3', formula: '=MAX(D2:D11)' },
          { cell: 'G4', formula: '=COUNT(D2:D11)' },
          { cell: 'G5', formula: '=D2*2' },
        ],
      },
    });
    assert.equal(putRes.status, 200, 'formula update succeeds');
    const putBody = await putRes.json();
    const putSheet = putBody.sheets.find((s) => s.name === 'Sheet1');
    assert.ok(putSheet, 'updated workbook contains the sheet');
    assert.equal(cellValue(putSheet, 'G1'), 704000, 'SUM recalculated');
    assert.equal(cellValue(putSheet, 'G2'), 70400, 'AVERAGE recalculated');
    assert.equal(cellValue(putSheet, 'G3'), 85000, 'MAX recalculated');
    assert.equal(cellValue(putSheet, 'G4'), 10, 'COUNT recalculated');
    assert.equal(cellValue(putSheet, 'G5'), 150000, 'arithmetic recalculated');

    // ---- Step 5: POST /api/workbooks/:id/share -> share token ------------
    const shareRes = await owner.request(`/api/workbooks/${workbookId}/share`, {
      method: 'POST',
      body: {},
    });
    assert.equal(shareRes.status, 201, 'share link created');
    const share = await shareRes.json();
    assert.ok(share.token, 'share response contains a token');
    assert.ok(share.id, 'share response contains a share id');
    assert.equal(share.readOnly, true);
    const shareToken = share.token;

    // ---- Step 6: GET /api/workbooks/:id?share=token -> read-only data ---
    const sharedRes = await fetch(`${base}/api/workbooks/${workbookId}?share=${shareToken}`);
    assert.equal(sharedRes.status, 200, 'share link can read the workbook');
    const shared = await sharedRes.json();
    assert.equal(shared.id, workbookId);
    const sharedSheet = shared.sheets.find((s) => s.name === 'Sheet1');
    assert.ok(sharedSheet, 'share link exposes the sheet data');
    assert.equal(cellValue(sharedSheet, 'A2'), 'John Doe', 'share link exposes imported data');
    assert.equal(cellValue(sharedSheet, 'G1'), 704000, 'share link exposes recalculated formulas');

    // The share link is read-only: renaming through it is rejected.
    const blocked = await fetch(`${base}/api/workbooks/${workbookId}?share=${shareToken}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed by share user' }),
    });
    assert.equal(blocked.status, 403, 'share link cannot modify the workbook');

    // ---- Step 7: POST /api/workbooks/:id/comments?share=token -----------
    const commentRes = await fetch(
      `${base}/api/workbooks/${workbookId}/comments?share=${shareToken}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sheet: 'Sheet1', cell: 'A2', content: 'Comment from share user' }),
      },
    );
    assert.equal(commentRes.status, 201, 'share user can add a comment');
    const comment = await commentRes.json();
    assert.ok(comment.id, 'comment has an id');
    assert.equal(comment.content, 'Comment from share user');
    assert.equal(comment.sheet_name, 'Sheet1');
    assert.equal(comment.cell_ref, 'A2');
    assert.equal(comment.workbook_id, workbookId);

    // ---- Step 8: GET /api/workbooks/:id/comments?share=token -------------
    const listRes = await fetch(
      `${base}/api/workbooks/${workbookId}/comments?share=${shareToken}&sheet=Sheet1&cell=A2`,
    );
    assert.equal(listRes.status, 200, 'share user can list comments');
    const comments = await listRes.json();
    assert.ok(Array.isArray(comments));
    assert.equal(comments.length, 1);
    assert.equal(comments[0].id, comment.id);
    assert.equal(comments[0].content, 'Comment from share user');

    // ---- Step 9: GET /api/workbooks/:id/export?format=xlsx&share=token --
    const exportRes = await fetch(
      `${base}/api/workbooks/${workbookId}/export?format=xlsx&share=${shareToken}`,
    );
    assert.equal(exportRes.status, 200, 'export works through the share link');
    assert.match(
      exportRes.headers.get('content-type') ?? '',
      /spreadsheetml\.sheet/,
      'export returns an xlsx content type',
    );
    const xlsx = Buffer.from(await exportRes.arrayBuffer());
    assert.ok(xlsx.length > 0, 'export returns bytes');
    assert.equal(xlsx.subarray(0, 2).toString('latin1'), 'PK', 'export is a zip archive');

    // ---- Step 10: DELETE /api/workbooks/:id/share -> revoke --------------
    const revokeRes = await owner.request(`/api/workbooks/${workbookId}/share`, {
      method: 'DELETE',
      body: { shareId: share.id },
    });
    assert.equal(revokeRes.status, 200, 'share revoked');
    assert.deepEqual(await revokeRes.json(), { ok: true });

    // ---- Step 11: GET /api/workbooks/:id?share=token -> 403 --------------
    const revokedRes = await fetch(`${base}/api/workbooks/${workbookId}?share=${shareToken}`);
    assert.equal(revokedRes.status, 403, 'revoked share link returns 403');
    const revokedBody = await revokedRes.json();
    assert.match(revokedBody.error ?? '', /revoked|share/i);
  });

  test('owner and share user comments both appear', async () => {
    const owner = await registerOwner();

    const createRes = await owner.request('/api/workbooks', {
      method: 'POST',
      body: { name: 'Comments Workbook' },
    });
    assert.equal(createRes.status, 201);
    const workbook = await createRes.json();

    const shareRes = await owner.request(`/api/workbooks/${workbook.id}/share`, {
      method: 'POST',
      body: {},
    });
    assert.equal(shareRes.status, 201);
    const share = await shareRes.json();

    // Owner adds a comment through the session.
    const ownerCommentRes = await owner.request(`/api/workbooks/${workbook.id}/comments`, {
      method: 'POST',
      body: { sheet: 'Sheet1', cell: 'B2', content: 'Owner comment' },
    });
    assert.equal(ownerCommentRes.status, 201, 'owner can add a comment');

    // Share user adds a comment through the share link.
    const shareCommentRes = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sheet: 'Sheet1', cell: 'B2', content: 'Share user comment' }),
      },
    );
    assert.equal(shareCommentRes.status, 201, 'share user can add a comment');

    // Both comments are visible to the owner.
    const ownerListRes = await owner.request(
      `/api/workbooks/${workbook.id}/comments?sheet=Sheet1&cell=B2`,
    );
    assert.equal(ownerListRes.status, 200);
    const ownerComments = await ownerListRes.json();
    assert.equal(ownerComments.length, 2, 'both comments are listed');
    assert.ok(ownerComments.some((c) => c.content === 'Owner comment'));
    assert.ok(ownerComments.some((c) => c.content === 'Share user comment'));

    // Both comments are visible through the share link too.
    const shareListRes = await fetch(
      `${base}/api/workbooks/${workbook.id}/comments?share=${share.token}&sheet=Sheet1&cell=B2`,
    );
    assert.equal(shareListRes.status, 200);
    const shareComments = await shareListRes.json();
    assert.equal(shareComments.length, 2, 'both comments are visible via the share link');
    assert.ok(shareComments.some((c) => c.content === 'Owner comment'));
    assert.ok(shareComments.some((c) => c.content === 'Share user comment'));
  });
});
