// US0291: Unit tests for OS screen capture command builders.
// Run with: node --test tests/img/capture.test.mjs

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildFullScreenCmd } from '../../src/img/capture.mjs';
import { createImgRoutes } from '../../src/img/routes.mjs';
import { openDatabase } from '../../src/db/database.mjs';
import { createAccounts, SESSION_COOKIE } from '../../src/auth/accounts.mjs';

describe('US0291 buildFullScreenCmd', () => {
  test('darwin with 2s delay returns correct argv', () => {
    const cmd = buildFullScreenCmd('darwin', 2);
    assert.deepEqual(cmd, [
      'screencapture',
      '-x',
      '-T',
      '2',
      '-t',
      'png',
      '-',
    ]);
  });

  test('darwin with 0 delay returns correct argv', () => {
    const cmd = buildFullScreenCmd('darwin', 0);
    assert.deepEqual(cmd, [
      'screencapture',
      '-x',
      '-T',
      '0',
      '-t',
      'png',
      '-',
    ]);
  });

  test('darwin with delay >10 clamps to 10', () => {
    const cmd = buildFullScreenCmd('darwin', 15);
    assert.deepEqual(cmd, [
      'screencapture',
      '-x',
      '-T',
      '10',
      '-t',
      'png',
      '-',
    ]);
  });

  test('darwin with negative delay clamps to 0', () => {
    const cmd = buildFullScreenCmd('darwin', -3);
    assert.deepEqual(cmd, [
      'screencapture',
      '-x',
      '-T',
      '0',
      '-t',
      'png',
      '-',
    ]);
  });

  test('win32 with 2s delay returns PowerShell command array', () => {
    const cmd = buildFullScreenCmd('win32', 2);
    assert.ok(Array.isArray(cmd));
    assert.equal(cmd[0], 'powershell');
    assert.equal(cmd[1], '-NoProfile');
    assert.equal(cmd[2], '-Command');
    assert.ok(cmd[3].includes('Start-Sleep -Seconds 2'));
    assert.ok(cmd[3].includes('CopyFromScreen'));
    assert.ok(cmd[3].includes('ImageFormat]::Png'));
  });

  test('win32 with 0 delay returns PowerShell command array', () => {
    const cmd = buildFullScreenCmd('win32', 0);
    assert.ok(Array.isArray(cmd));
    assert.equal(cmd[0], 'powershell');
    assert.ok(cmd[3].includes('Start-Sleep -Seconds 0'));
  });

  test('win32 with delay >10 clamps to 10', () => {
    const cmd = buildFullScreenCmd('win32', 15);
    assert.ok(cmd[3].includes('Start-Sleep -Seconds 10'));
  });

  test('linux with 2s delay returns correct argv', () => {
    const cmd = buildFullScreenCmd('linux', 2);
    assert.deepEqual(cmd, [
      'gnome-screenshot',
      '-d',
      '2',
      '-f',
      '-',
    ]);
  });

  test('linux with 0 delay returns correct argv', () => {
    const cmd = buildFullScreenCmd('linux', 0);
    assert.deepEqual(cmd, [
      'gnome-screenshot',
      '-d',
      '0',
      '-f',
      '-',
    ]);
  });

  test('linux with delay >10 clamps to 10', () => {
    const cmd = buildFullScreenCmd('linux', 15);
    assert.deepEqual(cmd, [
      'gnome-screenshot',
      '-d',
      '10',
      '-f',
      '-',
    ]);
  });

  test('unsupported platform throws error', () => {
    assert.throws(
      () => buildFullScreenCmd('freebsd', 2),
      /Unsupported platform: freebsd/
    );
  });

  test('delay is floored to integer', () => {
    const cmd = buildFullScreenCmd('darwin', 2.9);
    assert.equal(cmd[3], '2');
  });
});

// US0291: POST /api/img/capture route — delay validation (400 on delay > 10).
function mockRes() {
  return {
    statusCode: null,
    body: null,
    writeHead(status) { this.statusCode = status; },
    end(payload) { this.body = payload ? JSON.parse(payload) : null; },
  };
}

function mockReq({ url = '/capture?delay=2', method = 'POST', headers = {} } = {}) {
  return { url, method, headers: { host: 'localhost', ...headers } };
}

describe('US0291 POST /api/img/capture route', () => {
  let db;
  let store;
  let writerCookie;
  let handler;

  // Real in-memory accounts store so requireAuth/requireRole pass (as in
  // tests/img/roles.test.mjs); the capture command itself is never spawned
  // here because invalid delays are rejected before spawning.
  const setup = () => {
    db = openDatabase(':memory:');
    store = createAccounts(db);
    const writer = store.signup('capture-writer@example.com', 'secret-password');
    db.prepare("UPDATE accounts SET role = 'writer' WHERE id = ?").run(writer.id);
    writerCookie = `${SESSION_COOKIE}=${store.createSession(writer.id).token}`;
    handler = createImgRoutes({ db, store });
  };

  test('rejects delay > 10 with 400', async () => {
    setup();
    const res = mockRes();
    await handler(mockReq({ url: '/capture?delay=11', headers: { cookie: writerCookie } }), res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /delay/);
    db.close();
  });

  test('rejects negative delay with 400', async () => {
    setup();
    const res = mockRes();
    await handler(mockReq({ url: '/capture?delay=-1', headers: { cookie: writerCookie } }), res);
    assert.equal(res.statusCode, 400);
    db.close();
  });

  test('rejects non-numeric delay with 400', async () => {
    setup();
    const res = mockRes();
    await handler(mockReq({ url: '/capture?delay=abc', headers: { cookie: writerCookie } }), res);
    assert.equal(res.statusCode, 400);
    db.close();
  });

  test('rejects unauthenticated request with 401', async () => {
    setup();
    const res = mockRes();
    await handler(mockReq({ url: '/capture?delay=2' }), res);
    assert.equal(res.statusCode, 401);
    db.close();
  });
});