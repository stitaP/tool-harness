// Local authentication for GridSight (US0015).
// scrypt password hashing, cookie-based sessions stored in SQLite,
// per-IP rate limiting on auth endpoints, and double-submit CSRF tokens.
//
// Owner-provided parameters are not yet supplied; the values below are
// safe defaults marked TODO_OWNER (see card US0015 inputs):
//   - scrypt cost parameters (N, r, p)
//   - session TTL (ms)
//   - rate limit window and max requests
//   - CSRF token header name
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

// TODO_OWNER: scrypt cost parameters (N, r, p) — defaults are Node's recommended values.
export const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
// TODO_OWNER: session TTL in ms — default 12 hours.
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
// TODO_OWNER: rate limit window (ms) and max requests per window per key.
export const RATE_LIMIT_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000;
export const RATE_LIMIT_MAX = Number(process.env.RATE_LIMIT_MAX) || 10;
// TODO_OWNER: CSRF token header name.
export const CSRF_HEADER = 'x-csrf-token';

export const SESSION_COOKIE = 'gridsight_session';
export const CSRF_COOKIE = 'gridsight_csrf';

const keyLength = 64;

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(String(password), salt, keyLength, SCRYPT_PARAMS).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(String(password), salt, keyLength, SCRYPT_PARAMS);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export function newToken() {
  return randomBytes(32).toString('hex');
}

// In-memory rate limiter: fixed window per key.
export function createRateLimiter({ windowMs = RATE_LIMIT_WINDOW_MS, max = RATE_LIMIT_MAX } = {}) {
  const hits = new Map(); // key -> { count, resetAt }
  return {
    windowMs,
    max,
    // Returns true when the request is allowed, false when limited.
    check(key) {
      const now = Date.now();
      let entry = hits.get(key);
      if (!entry || now >= entry.resetAt) {
        entry = { count: 0, resetAt: now + windowMs };
        hits.set(key, entry);
      }
      entry.count += 1;
      if (entry.count > max) {
        // opportunistic cleanup
        for (const [k, v] of hits) if (now >= v.resetAt) hits.delete(k);
        return false;
      }
      return true;
    },
  };
}

// Double-submit CSRF: a random token is set as a (non-HttpOnly) cookie and
// must be echoed back in the CSRF header on state-changing requests.
export function issueCsrfToken() {
  return newToken();
}

export function csrfMatches(headerValue, cookieValue) {
  if (!headerValue || !cookieValue) return false;
  const a = Buffer.from(String(headerValue));
  const b = Buffer.from(String(cookieValue));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name) out[name] = decodeURIComponent(value);
  }
  return out;
}

export function sessionCookie(token, { maxAgeMs = SESSION_TTL_MS } = {}) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAgeMs / 1000)}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export function csrfCookie(token) {
  return `${CSRF_COOKIE}=${token}; Path=/; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

// Auth store backed by SQLite. Creates the users and sessions tables if missing.
export function createAuthStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES auth_users(id),
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);

  const insertUser = db.prepare('INSERT INTO auth_users (email, password_hash) VALUES (?, ?)');
  const findUserByEmail = db.prepare('SELECT * FROM auth_users WHERE email = ?');
  const findUserById = db.prepare('SELECT * FROM auth_users WHERE id = ?');
  const insertSession = db.prepare('INSERT INTO auth_sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)');
  const findSession = db.prepare('SELECT * FROM auth_sessions WHERE token = ?');
  const deleteSession = db.prepare('DELETE FROM auth_sessions WHERE token = ?');
  const purgeExpired = db.prepare('DELETE FROM auth_sessions WHERE expires_at <= ?');

  return {
    register(email, password) {
      const existing = findUserByEmail.get(String(email).toLowerCase());
      if (existing) {
        const err = new Error('email already registered');
        err.status = 409;
        throw err;
      }
      const passwordHash = hashPassword(password);
      const info = insertUser.run(String(email).toLowerCase(), passwordHash);
      return { id: Number(info.lastInsertRowid), email: String(email).toLowerCase() };
    },

    login(email, password) {
      const user = findUserByEmail.get(String(email).toLowerCase());
      if (!user || !verifyPassword(password, user.password_hash)) return null;
      return { id: user.id, email: user.email };
    },

    createSession(userId) {
      const token = newToken();
      const now = Date.now();
      insertSession.run(token, userId, now, now + SESSION_TTL_MS);
      return token;
    },

    userForSession(token) {
      if (!token) return null;
      purgeExpired.run(Date.now());
      const session = findSession.get(token);
      if (!session || session.expires_at <= Date.now()) return null;
      const user = findUserById.get(session.user_id);
      if (!user) return null;
      return { id: user.id, email: user.email };
    },

    destroySession(token) {
      if (token) deleteSession.run(token);
    },
  };
}

// Default store bound to the project database file (same env var as src/db/sqlite.mjs).
let defaultStore = null;
export function getAuthStore() {
  if (!defaultStore) {
    const dbPath = process.env.GRIDSIGHT_DB_PATH || join(process.cwd(), 'data', 'gridsight.db');
    mkdirSync(dirname(dbPath), { recursive: true });
    defaultStore = createAuthStore(new DatabaseSync(dbPath));
  }
  return defaultStore;
}

// Convenience: sha256 hex of a string (used for stable rate-limit keys if needed).
export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}
