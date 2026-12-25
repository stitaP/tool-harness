import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createServer, startServer } from '../../server.mjs';
import {
  createAuthStore,
  hashPassword,
  verifyPassword,
  createRateLimiter,
  csrfMatches,
  parseCookies,
  sessionCookie,
  clearSessionCookie,
  csrfCookie,
  SESSION_COOKIE,
  CSRF_COOKIE,
  CSRF_HEADER,
  SESSION_TTL_MS,
  RATE_LIMIT_MAX,
} from '../../src/auth/auth.mjs';

describe('auth core (scrypt, sessions, rate limit, CSRF)', () => {
  test('hashPassword/verifyPassword: correct password verifies, wrong one does not', () => {
    const stored = hashPassword('s3cret-pass');
    assert.match(stored, /^[0-9a-f]{32}:[0-9a-f]{128}$/);
    assert.equal(verifyPassword('s3cret-pass', stored), true);
    assert.equal(verifyPassword('wrong', stored), false);
    assert.equal(verifyPassword('s3cret-pass', 'garbage'), false);
  });

  test('each hash uses a unique salt', () => {
    assert.notEqual(hashPassword('same'), hashPassword('same'));
  });

  test('rate limiter allows up to max then blocks within the window', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3 });
    assert.equal(limiter.check('ip'), true);
    assert.equal(limiter.check('ip'), true);
    assert.equal(limiter.check('ip'), true);
    assert.equal(limiter.check('ip'), false); // 4th request blocked
    assert.equal(limiter.check('other-ip'), true); // other keys unaffected
  });

  test('rate limiter resets after the window', () => {
    const limiter = createRateLimiter({ windowMs: 50, max: 1 });
    assert.equal(limiter.check('ip'), true);
    assert.equal(limiter.check('ip'), false);
    return new Promise((resolve) => setTimeout(() => {
      assert.equal(limiter.check('ip'), true);
      resolve();
    }, 60));
  });

  test('csrfMatches: matching tokens pass, mismatched/missing fail', () => {
    const token = 'a'.repeat(64);
    assert.equal(csrfMatches(token, token), true);
    assert.equal(csrfMatches(token, 'b'.repeat(64)), false);
    assert.equal(csrfMatches(token, undefined), false);
    assert.equal(csrfMatches(undefined, token), false);
  });

  test('parseCookies parses a Cookie header', () => {
    assert.deepEqual(parseCookies('a=1; b=two%20words'), { a: '1', b: 'two words' });
    assert.deepEqual(parseCookies(undefined), {});
  });

  test('session cookie is HttpOnly + SameSite=Strict; CSRF cookie is readable by JS', () => {
    const sc = sessionCookie('tok123');
    assert.ok(sc.startsWith(`${SESSION_COOKIE}=tok123`));
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Strict/);
    assert.match(sc, new RegExp(`Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`));
    assert.match(clearSessionCookie(), /Max-Age=0/);
    const cc = csrfCookie('tok123');
    assert.ok(cc.startsWith(`${CSRF_COOKIE}=tok123`));
    assert.ok(!/HttpOnly/.test(cc));
  });

  test('auth store: register, duplicate rejection, login, sessions', () => {
    const store = createAuthStore(new DatabaseSync(':memory:'));
    const user = store.register('Alice@Example.com', 'pw-one');
    assert.equal(user.email, 'alice@example.com');
    assert.throws(() => store.register('alice@example.com', 'pw-two'), /already registered/);

    assert.equal(store.login('alice@example.com', 'wrong'), null);
    const logged = store.login('alice@example.com', 'pw-one');
    assert.equal(logged.id, user.id);

    const token = store.createSession(user.id);
    assert.deepEqual(store.userForSession(token), { id: user.id, email: 'alice@example.com' });
    store.destroySession(token);
    assert.equal(store.userForSession(token), null);
    assert.equal(store.userForSession('nope'), null);
  });
});

describe('auth HTTP API', () => {
  let server;
  let baseUrl;

  before(async () => {
    process.env.GRIDSIGHT_DB_PATH = ':memory:';
    server = await startServer(0);
    baseUrl = `http://localhost:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    delete process.env.GRIDSIGHT_DB_PATH;
  });

  test('POST /api/auth/register creates a user and sets session + CSRF cookies', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'hunter2pw' }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.email, 'bob@example.com');
    const cookies = res.headers.getSetCookie();
    assert.ok(cookies.some((c) => c.startsWith(`${SESSION_COOKIE}=`) && /HttpOnly/.test(c)));
    assert.ok(cookies.some((c) => c.startsWith(`${CSRF_COOKIE}=`)));
  });

  test('POST /api/auth/register rejects duplicate email with 409', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'whatever1' }),
    });
    assert.equal(res.status, 409);
  });

  test('POST /api/auth/login with wrong password returns 401', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'nope-nope' }),
    });
    assert.equal(res.status, 401);
  });

  test('POST /api/auth/login with correct password returns session cookie; GET /api/auth/me works', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'hunter2pw' }),
    });
    assert.equal(res.status, 200);
    const sessionCookieHeader = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    const token = sessionCookieHeader.split(';')[0];

    const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie: token } });
    assert.equal(me.status, 200);
    assert.deepEqual(await me.json(), { id: 1, email: 'bob@example.com' });

    const anon = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(anon.status, 401);
  });

  test('POST /api/auth/logout destroys the session', async () => {
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com', password: 'hunter2pw' }),
    });
    const token = login.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`)).split(';')[0];

    const out = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: { cookie: token } });
    assert.equal(out.status, 200);
    assert.ok(out.headers.getSetCookie().some((c) => c.includes('Max-Age=0')));

    const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie: token } });
    assert.equal(me.status, 401);
  });

  test('CSRF: state-changing request with CSRF cookie but missing header is 403', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `${CSRF_COOKIE}=${'c'.repeat(64)}` },
      body: JSON.stringify({ email: 'csrf@example.com', password: 'password1' }),
    });
    assert.equal(res.status, 403);
  });

  test('CSRF: matching cookie + header passes', async () => {
    const token = 'd'.repeat(64);
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${CSRF_COOKIE}=${token}`,
        [CSRF_HEADER]: token,
      },
      body: JSON.stringify({ email: 'csrf2@example.com', password: 'password1' }),
    });
    assert.equal(res.status, 201);
  });

  test('rate limiting: auth endpoints return 429 after too many attempts', async () => {
    // RATE_LIMIT_MAX requests are allowed; the next one is limited.
    let last;
    for (let i = 0; i <= RATE_LIMIT_MAX; i++) {
      last = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'bob@example.com', password: 'bad' }),
      });
    }
    assert.equal(last.status, 429);
    const body = await last.json();
    assert.match(body.message, /too many/i);
  });
});
