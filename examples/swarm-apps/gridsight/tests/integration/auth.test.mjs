/**
 * Integration tests for authentication API
 * Tests the HTTP server, database drivers, and JSON API contracts
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { registerAuthRoutes, sessionMiddleware, csrfMiddleware } from '../../src/api/auth.mjs';
import { Router } from '../../src/http/router.mjs';
import { createAuthStore } from '../../src/auth/auth.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';

// Test database setup - use temp directory for isolation
const TEST_DB_DIR = join(tmpdir(), 'gridsight-test-auth-' + Date.now());
mkdirSync(TEST_DB_DIR, { recursive: true });
const TEST_DB_PATH = join(TEST_DB_DIR, 'test-auth.db');

let server;
let baseUrl;
let db;
let authStore;

function request(method, path, body = null, headers = {}, cookies = '') {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Cookie': cookies,
        ...headers,
      },
    };

    const req = httpRequest(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const parsed = data ? JSON.parse(data) : null;
          // Extract set-cookie headers
          const setCookie = res.headers['set-cookie'] || [];
          resolve({ status: res.statusCode, body: parsed, headers: res.headers, cookies: setCookie });
        } catch (e) {
          resolve({ status: res.statusCode, body: data, headers: res.headers, cookies: res.headers['set-cookie'] || [] });
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function extractCookies(setCookieHeaders) {
  const cookies = [];
  for (const header of setCookieHeaders) {
    const cookie = header.split(';')[0];
    cookies.push(cookie);
  }
  return cookies.join('; ');
}

describe('Authentication Integration Tests', () => {
  let router;

  before(async () => {
    // Initialize test database
    db = new DatabaseSync(TEST_DB_PATH);
    authStore = createAuthStore(db);

    // Create HTTP server with auth routes
    router = new Router();
    router.use(sessionMiddleware(authStore));
    router.use(csrfMiddleware());
    registerAuthRoutes(router, authStore);
    
    server = createServer((req, res) => {
      router.handle(req, res);
    });

    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  beforeEach(() => {
    // Clean up auth tables before each test - delete sessions first due to FK constraint
    db.exec('DELETE FROM auth_sessions');
    db.exec('DELETE FROM auth_users');
    // Recreate router to reset rate limiter
    router = new Router();
    router.use(sessionMiddleware(authStore));
    router.use(csrfMiddleware());
    registerAuthRoutes(router, authStore);
  });

  describe('POST /api/auth/register', () => {
    test('registers a new user and returns session cookies', async () => {
      const res = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      assert.equal(res.status, 201);
      assert.ok(res.body.id);
      assert.equal(res.body.email, 'test@example.com');
      // Check for session and CSRF cookies
      const cookies = extractCookies(res.cookies);
      assert.ok(cookies.includes('gridsight_session='));
      assert.ok(cookies.includes('gridsight_csrf='));
    });

    test('returns 400 for invalid email', async () => {
      const res = await request('POST', '/api/auth/register', {
        email: 'invalid-email',
        password: 'password123'
      });
      assert.equal(res.status, 400);
    });

    test('returns 400 for short password', async () => {
      const res = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'short'
      });
      assert.equal(res.status, 400);
    });

    test('returns 409 for duplicate email', async () => {
      await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      const res = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      assert.equal(res.status, 409);
    });

    test('rate limits registration attempts', async () => {
      // Make 10 requests (RATE_LIMIT_MAX = 10)
      for (let i = 0; i < 10; i++) {
        await request('POST', '/api/auth/register', {
          email: `test${i}@example.com`,
          password: 'password123'
        });
      }
      // 11th request should be rate limited
      const res = await request('POST', '/api/auth/register', {
        email: 'test11@example.com',
        password: 'password123'
      });
      assert.equal(res.status, 429);
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      // Create a test user
      await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
    });

    test('logs in with correct credentials and returns session cookies', async () => {
      const res = await request('POST', '/api/auth/login', {
        email: 'test@example.com',
        password: 'password123'
      });
      assert.equal(res.status, 200);
      assert.ok(res.body.id);
      assert.equal(res.body.email, 'test@example.com');
      const cookies = extractCookies(res.cookies);
      assert.ok(cookies.includes('gridsight_session='));
      assert.ok(cookies.includes('gridsight_csrf='));
    });

    test('returns 401 for wrong password', async () => {
      const res = await request('POST', '/api/auth/login', {
        email: 'test@example.com',
        password: 'wrongpassword'
      });
      assert.equal(res.status, 401);
    });

    test('returns 401 for non-existent user', async () => {
      const res = await request('POST', '/api/auth/login', {
        email: 'nonexistent@example.com',
        password: 'password123'
      });
      assert.equal(res.status, 401);
    });

    test('rate limits login attempts', async () => {
      for (let i = 0; i < 10; i++) {
        await request('POST', '/api/auth/login', {
          email: 'test@example.com',
          password: 'wrongpassword'
        });
      }
      const res = await request('POST', '/api/auth/login', {
        email: 'test@example.com',
        password: 'wrongpassword'
      });
      assert.equal(res.status, 429);
    });
  });

  describe('POST /api/auth/logout', () => {
    test('logs out and clears session cookie', async () => {
      // First register and login
      const regRes = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      const cookies = extractCookies(regRes.cookies);
      
      // Extract CSRF token from cookie
      const csrfCookie = regRes.cookies.find(c => c.startsWith('gridsight_csrf='));
      const csrfToken = csrfCookie.split('=')[1].split(';')[0];

      const res = await request('POST', '/api/auth/logout', null, {
        'x-csrf-token': csrfToken
      }, cookies);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, { ok: true });
      // Check that session cookie is cleared (Max-Age=0)
      const logoutCookies = extractCookies(res.cookies);
      // The cookie should be cleared with Max-Age=0
      assert.ok(res.cookies.some(c => c.includes('gridsight_session=') && c.includes('Max-Age=0')));
    });
  });

  describe('GET /api/auth/me', () => {
    test('returns user info when authenticated', async () => {
      const regRes = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      const cookies = extractCookies(regRes.cookies);

      const res = await request('GET', '/api/auth/me', null, {}, cookies);
      assert.equal(res.status, 200);
      assert.ok(res.body.id);
      assert.equal(res.body.email, 'test@example.com');
    });

    test('returns 401 when not authenticated', async () => {
      const res = await request('GET', '/api/auth/me');
      assert.equal(res.status, 401);
    });

    test('returns 401 for invalid session', async () => {
      const res = await request('GET', '/api/auth/me', null, {}, 'gridsight_session=invalid');
      assert.equal(res.status, 401);
    });
  });

  describe('CSRF Protection', () => {
    test('rejects state-changing requests without CSRF token', async () => {
      const regRes = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      const cookies = extractCookies(regRes.cookies);

      // Try to logout without CSRF header
      const res = await request('POST', '/api/auth/logout', null, {}, cookies);
      assert.equal(res.status, 403);
    });

    test('accepts state-changing requests with valid CSRF token', async () => {
      const regRes = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      const cookies = extractCookies(regRes.cookies);
      
      // Extract CSRF token from cookie
      const csrfCookie = regRes.cookies.find(c => c.startsWith('gridsight_csrf='));
      const csrfToken = csrfCookie.split('=')[1].split(';')[0];

      const res = await request('POST', '/api/auth/logout', null, {
        'x-csrf-token': csrfToken
      }, cookies);
      assert.equal(res.status, 200);
    });

    test('rejects state-changing requests with invalid CSRF token', async () => {
      const regRes = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      const cookies = extractCookies(regRes.cookies);

      const res = await request('POST', '/api/auth/logout', null, {
        'x-csrf-token': 'invalid-token'
      }, cookies);
      assert.equal(res.status, 403);
    });

    test('allows GET requests without CSRF token', async () => {
      const regRes = await request('POST', '/api/auth/register', {
        email: 'test@example.com',
        password: 'password123'
      });
      const cookies = extractCookies(regRes.cookies);

      const res = await request('GET', '/api/auth/me', null, {}, cookies);
      assert.equal(res.status, 200);
    });
  });
});