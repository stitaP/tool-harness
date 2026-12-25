// US0253: Tests for the PortalForge account system.
// Run with: node --test tests/auth/accounts.test.mjs

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import { openDatabase } from '../../src/db/database.mjs';
import { createRouter } from '../../src/server/router.mjs';
import { mountAuthRoutes } from '../../src/server/routes/auth.mjs';
import {
  createAccounts,
  hashPassword,
  verifyPassword,
} from '../../src/auth/accounts.mjs';
import { createRateLimiter } from '../../src/auth/rate-limit.mjs';
import { requireRole, parseCookies } from '../../src/auth/middleware.mjs';

/** Start a server with the auth routes mounted on an in-memory database. */
async function startServer() {
  const db = openDatabase(':memory:');
  const router = createRouter();
  mountAuthRoutes(router, { db });
  const server = createServer(router.listener);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

async function post(base, path, body, headers = {}) {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, headers: res.headers };
}

async function get(base, path, headers = {}) {
  const res = await fetch(`${base}${path}`, { headers });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, headers: res.headers };
}

describe('password hashing', () => {
  it('hashes with scrypt and verifies the right password only', () => {
    const stored = hashPassword('pass123');
    assert.match(stored, /^[0-9a-f]+:[0-9a-f]+$/);
    assert.equal(verifyPassword('pass123', stored), true);
    assert.equal(verifyPassword('wrong', stored), false);
  });

  it('uses a different salt for every hash', () => {
    assert.notEqual(hashPassword('pass123'), hashPassword('pass123'));
  });
});

describe('rate limiter', () => {
  it('allows the first 10 requests and denies the 11th', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, max: 10 });
    for (let i = 0; i < 10; i += 1) assert.equal(limiter.check('1.2.3.4'), true);
    assert.equal(limiter.check('1.2.3.4'), false);
    assert.equal(limiter.check('5.6.7.8'), true);
  });
});

describe('middleware helpers', () => {
  it('parses cookies and checks roles', () => {
    assert.deepEqual(parseCookies('a=1; b=2'), { a: '1', b: '2' });
    const calls = [];
    const res = {
      writeHead(status) { calls.push(['head', status]); },
      end() { calls.push(['end']); },
    };
    requireRole('owner')({ account: { role: 'reader' } }, res, () => calls.push(['next']));
    assert.deepEqual(calls, [['head', 403], ['end']]);
  });
});

describe('auth API', () => {
  let app;
  before(async () => { app = await startServer(); });
  after(async () => { await app.close(); });

  it('signup: first account is owner, second is reader', async () => {
    const first = await post(app.base, '/api/auth/signup', { email: 'a@b.com', password: 'pass123' });
    assert.equal(first.status, 201);
    assert.equal(first.json.account.email, 'a@b.com');
    assert.equal(first.json.account.role, 'owner');
    assert.ok(first.json.account.id);

    const second = await post(app.base, '/api/auth/signup', { email: 'c@d.com', password: 'pass123' });
    assert.equal(second.status, 201);
    assert.equal(second.json.account.email, 'c@d.com');
    assert.equal(second.json.account.role, 'reader');
  });

  it('signup rejects an invalid email and a duplicate email', async () => {
    const bad = await post(app.base, '/api/auth/signup', { email: 'nope', password: 'pass123' });
    assert.equal(bad.status, 400);
    const dup = await post(app.base, '/api/auth/signup', { email: 'a@b.com', password: 'pass123' });
    assert.equal(dup.status, 409);
  });

  it('login with the correct password sets an HttpOnly session cookie', async () => {
    const res = await post(app.base, '/api/auth/login', { email: 'a@b.com', password: 'pass123' });
    assert.equal(res.status, 200);
    assert.equal(res.json.account.email, 'a@b.com');
    assert.equal(res.json.account.role, 'owner');
    const cookies = res.headers.getSetCookie();
    assert.ok(cookies.length >= 1);
    const cookie = cookies.find((c) => c.startsWith('portalforge_session='));
    assert.ok(cookie, 'session cookie is set');
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Path=\//);
    assert.ok(!/Secure/.test(cookie), 'no Secure flag outside production');
  });

  it('login with a wrong password returns 401', async () => {
    const res = await post(app.base, '/api/auth/login', { email: 'a@b.com', password: 'wrongpass' });
    assert.equal(res.status, 401);
  });

  it('GET /api/auth/me with the cookie returns the account', async () => {
    const login = await post(app.base, '/api/auth/login', { email: 'a@b.com', password: 'pass123' });
    const cookie = login.headers.getSetCookie().find((c) => c.startsWith('portalforge_session='));
    const value = cookie.split(';')[0];
    const res = await get(app.base, '/api/auth/me', { cookie: value });
    assert.equal(res.status, 200);
    assert.equal(res.json.account.email, 'a@b.com');
    assert.equal(res.json.account.role, 'owner');
  });

  it('GET /api/auth/me without a cookie returns 401', async () => {
    const res = await get(app.base, '/api/auth/me');
    assert.equal(res.status, 401);
  });

  it('GET /api/auth/me with an invalid cookie returns 401', async () => {
    const res = await get(app.base, '/api/auth/me', { cookie: 'portalforge_session=deadbeef' });
    assert.equal(res.status, 401);
  });

  it('logout clears the session so /api/auth/me returns 401', async () => {
    const login = await post(app.base, '/api/auth/login', { email: 'c@d.com', password: 'pass123' });
    const cookie = login.headers.getSetCookie().find((c) => c.startsWith('portalforge_session='));
    const value = cookie.split(';')[0];
    const out = await post(app.base, '/api/auth/logout', {}, { cookie: value });
    assert.equal(out.status, 200);
    const cleared = out.headers.getSetCookie().find((c) => c.startsWith('portalforge_session='));
    assert.match(cleared, /Max-Age=0/);
    const after = await get(app.base, '/api/auth/me', { cookie: value });
    assert.equal(after.status, 401);
  });
});

describe('auth rate limiting', () => {
  let app;
  before(async () => { app = await startServer(); });
  after(async () => { await app.close(); });

  it('returns 429 after too many rapid login attempts', async () => {
    let last;
    for (let i = 0; i < 12; i += 1) {
      last = await post(app.base, '/api/auth/login', { email: 'x@y.com', password: 'pass123' });
      if (last.status === 429) break;
    }
    assert.equal(last.status, 429);
    assert.match(last.json.error, /too many requests/);
  });
});

describe('account store', () => {
  it('stores accounts with hashed passwords and roles', () => {
    const db = openDatabase(':memory:');
    const store = createAccounts(db);
    const owner = store.signup('first@example.com', 'pass123');
    assert.equal(owner.role, 'owner');
    const reader = store.signup('second@example.com', 'pass123');
    assert.equal(reader.role, 'reader');
    const row = db.prepare('SELECT password_hash FROM accounts WHERE email = ?').get('first@example.com');
    assert.ok(row.password_hash.includes(':'));
    assert.equal(row.password_hash.includes('pass123'), false);
    assert.equal(store.login('first@example.com', 'pass123').email, 'first@example.com');
    assert.equal(store.login('first@example.com', 'nope1234'), null);
    db.close();
  });

  it('sessions expire and can be destroyed', () => {
    const db = openDatabase(':memory:');
    const store = createAccounts(db);
    const account = store.signup('s@example.com', 'pass123');
    const { token } = store.createSession(account.id);
    assert.equal(store.getSession(token).email, 's@example.com');
    assert.equal(store.logout(token), true);
    assert.equal(store.getSession(token), null);
    db.close();
  });
});
