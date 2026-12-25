// US0253: PortalForge account system.
// Signup, login, logout, session lookup and password hashing for the whole
// suite (portal, Vid, Img, AI share one identity system).
//
// Adapted from GridSight's local auth (gridsight/src/auth/auth.mjs, US0015) and
// PrakritTattva-v3's auth library (js/lib/auth.js, US0229): scrypt password
// hashing with a per-user salt, opaque random session tokens stored hashed in
// SQLite, and role-based access control.
//
// Reference: https://nodejs.org/api/crypto.html#cryptoscryptsyncpassword-salt-keylen-options

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

// Owner-provided scrypt cost parameters (card US0253 inputs).
export const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

// Session lifetime. TODO_OWNER: no session TTL was given in the card/spec;
// 12 hours matches the GridSight default.
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export const SESSION_COOKIE = 'portalforge_session';

export const ROLES = ['owner', 'writer', 'reader'];

const KEY_LENGTH = 64;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

/**
 * Hash a password with scrypt and a random salt.
 * @param {string} password
 * @param {string} [salt] hex salt; generated when omitted
 * @returns {string} `salt:hash` (hex)
 */
export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(String(password), salt, KEY_LENGTH, SCRYPT_PARAMS).toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Verify a password against a stored `salt:hash` value.
 * @param {string} password
 * @param {string} stored
 * @returns {boolean}
 */
export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored ?? '').split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(String(password), salt, KEY_LENGTH, SCRYPT_PARAMS);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

/** sha256 hex of a session token (only the hash is stored). */
export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

/** Random opaque session token. */
export function newSessionToken() {
  return randomBytes(32).toString('hex');
}

/** Normalise and validate an email address. */
export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/** True when the email looks like an email address. */
export function isValidEmail(email) {
  return EMAIL_RE.test(normalizeEmail(email));
}

/**
 * Create the account/session store bound to an open SQLite database.
 * Uses the `accounts` and `sessions` tables from src/db/schema.sql (US0252).
 *
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createAccounts(db) {
  const selectAccountByEmail = db.prepare('SELECT * FROM accounts WHERE email = ?');
  const selectAccountById = db.prepare('SELECT * FROM accounts WHERE id = ?');
  const countAccounts = db.prepare('SELECT COUNT(*) AS n FROM accounts');
  const insertAccount = db.prepare(
    'INSERT INTO accounts (id, email, password_hash, role) VALUES (?, ?, ?, ?)',
  );
  const insertSession = db.prepare(
    'INSERT INTO sessions (id, account_id, token_hash, expires_at, csrf_secret) VALUES (?, ?, ?, ?, ?)',
  );
  const selectSessionByHash = db.prepare('SELECT * FROM sessions WHERE token_hash = ?');
  const deleteSessionByHash = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

  function publicAccount(row) {
    if (!row) return null;
    return { id: row.id, email: row.email, role: row.role };
  }

  return {
    /**
     * Register an account. The first account in the database becomes 'owner',
     * every later one 'reader'. The owner decision and the insert run inside
     * one BEGIN IMMEDIATE transaction so two concurrent signups cannot both
     * become owner.
     *
     * @param {string} email
     * @param {string} password
     * @returns {{id:string,email:string,role:string}}
     */
    signup(email, password) {
      const normalized = normalizeEmail(email);
      if (!isValidEmail(normalized)) {
        const err = new Error('a valid email is required');
        err.status = 400;
        throw err;
      }
      if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        const err = new Error(`password must be at least ${MIN_PASSWORD_LENGTH} characters`);
        err.status = 400;
        throw err;
      }
      if (selectAccountByEmail.get(normalized)) {
        const err = new Error('email already registered');
        err.status = 409;
        throw err;
      }

      const id = randomBytes(12).toString('hex');
      const passwordHash = hashPassword(password);

      db.exec('BEGIN IMMEDIATE');
      try {
        const { n } = countAccounts.get();
        const role = Number(n) === 0 ? 'owner' : 'reader';
        insertAccount.run(id, normalized, passwordHash, role);
        db.exec('COMMIT');
        return { id, email: normalized, role };
      } catch (err) {
        db.exec('ROLLBACK');
        if (String(err.message).includes('UNIQUE')) {
          const conflict = new Error('email already registered');
          conflict.status = 409;
          throw conflict;
        }
        throw err;
      }
    },

    /**
     * Verify credentials.
     * @param {string} email
     * @param {string} password
     * @returns {{id:string,email:string,role:string}|null} null when invalid
     */
    login(email, password) {
      const row = selectAccountByEmail.get(normalizeEmail(email));
      if (!row) return null;
      if (!verifyPassword(password, row.password_hash)) return null;
      return publicAccount(row);
    },

    /**
     * Create a session row for an account and return the raw token.
     * @param {string} accountId
     * @returns {{token:string, expiresAt:string}}
     */
    createSession(accountId) {
      const token = newSessionToken();
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      insertSession.run(
        randomBytes(12).toString('hex'),
        accountId,
        hashToken(token),
        expiresAt,
        randomBytes(16).toString('hex'),
      );
      return { token, expiresAt };
    },

    /**
     * Resolve a session token to its account.
     * @param {string} token
     * @returns {{id:string,email:string,role:string}|null}
     */
    getSession(token) {
      if (!token) return null;
      const tokenHash = hashToken(token);
      const session = selectSessionByHash.get(tokenHash);
      if (!session) return null;
      if (new Date(session.expires_at).getTime() <= Date.now()) {
        deleteSessionByHash.run(tokenHash);
        return null;
      }
      return publicAccount(selectAccountById.get(session.account_id));
    },

    /**
     * Delete a session row (logout).
     * @param {string} token
     * @returns {boolean} true when a row was removed
     */
    logout(token) {
      if (!token) return false;
      const info = deleteSessionByHash.run(hashToken(token));
      return Number(info.changes) > 0;
    },

    /** Remove expired sessions (housekeeping). */
    purgeExpiredSessions() {
      deleteExpiredSessions.run(new Date().toISOString());
    },
  };
}

export default createAccounts;
