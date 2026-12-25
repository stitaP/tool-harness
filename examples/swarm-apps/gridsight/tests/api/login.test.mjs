import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../../server.mjs';
import { registerLoginRoute } from '../../src/server/routes/auth.mjs';
import { Router } from '../../src/http/router.mjs';
import {
  createAuthStore,
  SESSION_COOKIE,
  RATE_LIMIT_MAX,
} from '../../src/auth/auth.mjs';

describe('POST /api/login (US00115)', () => {
  let server;
  let baseUrl;
  let store;

  before(async () => {
    store = createAuthStore(new DatabaseSync(':memory:'));
    store.register('alice@example.com', 'correct-horse-battery');
    server = createServer();
    // Re-register the login route against the in-memory store so tests are isolated.
    const router = new Router();
    registerLoginRoute(router, store);
    // Replace the server's API router with our test router
    server._testRouter = router;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  async function login(body, headers = {}) {
    return fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  // Helper to make requests using the test router
  async function testRequest(body, headers = {}) {
    const { createServer: httpCreate } = await import('node:http');
    const srv = httpCreate((req, res) => server._testRouter.handle(req, res));
    await new Promise((r) => srv.listen(0, r));
    const base = `http://localhost:${srv.address().port}`;
    try {
      const res = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
      return res;
    } finally {
      await new Promise((r) => srv.close(r));
    }
  }

  test('valid login returns 200, user profile, and sets session cookie', async () => {
    const res = await testRequest({ email: 'alice@example.com', password: 'correct-horse-battery' });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.user.email, 'alice@example.com');
    assert.ok(body.user.id);
    assert.ok(body.user.name);
    const cookies = res.headers.getSetCookie();
    assert.ok(cookies.some((c) => c.startsWith(`${SESSION_COOKIE}=`)));
  });

  test('invalid password returns 401 with generic message', async () => {
    const res = await testRequest({ email: 'alice@example.com', password: 'wrong-password' });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.match(body.error, /invalid/i);
  });

  test('unknown email returns 401', async () => {
    const res = await testRequest({ email: 'nobody@example.com', password: 'whatever1' });
    assert.equal(res.status, 401);
  });

  test('missing fields returns 400', async () => {
    assert.equal((await testRequest({ password: 'x' })).status, 400);
    assert.equal((await testRequest({ email: 'alice@example.com' })).status, 400);
    assert.equal((await testRequest({})).status, 400);
  });

  test('session cookie is HttpOnly, Secure, SameSite=Lax', async () => {
    const res = await testRequest({ email: 'alice@example.com', password: 'correct-horse-battery' });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    assert.ok(cookie, 'session cookie set');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Lax/i);
  });

  test('rate limit triggers 429 after RATE_LIMIT_MAX attempts per minute', async () => {
    // Use a fresh server+store so the shared limiter starts clean.
    const freshStore = createAuthStore(new DatabaseSync(':memory:'));
    freshStore.register('rl@example.com', 'password-123');
    const { Router } = await import('../../src/http/router.mjs');
    const router = new Router();
    registerLoginRoute(router, freshStore);
    const { createServer: httpCreate } = await import('node:http');
    const srv = httpCreate((req, res) => router.handle(req, res));
    await new Promise((r) => srv.listen(0, r));
    const base = `http://localhost:${srv.address().port}`;
    try {
      let last;
      for (let i = 0; i <= RATE_LIMIT_MAX; i++) {
        last = await fetch(`${base}/api/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'rl@example.com', password: 'bad' }),
        });
      }
      assert.equal(last.status, 429);
    } finally {
      await new Promise((r) => srv.close(r));
    }
  });

  test('subsequent authenticated request works with the cookie', async () => {
    const res = await testRequest({ email: 'alice@example.com', password: 'correct-horse-battery' });
    assert.equal(res.status, 200);
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`)).split(';')[0];
    const token = cookie.split('=')[1];
    assert.ok(store.userForSession(token), 'session exists in store');
    assert.equal(store.userForSession(token).email, 'alice@example.com');
  });
});
