// SourceMind accounts and opaque session store.
// Adapted from portalforge/src/auth/accounts.mjs (scrypt + sha256 session tokens).

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = 'sourcemind_session';

const KEY_LENGTH = 64;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(String(password), salt, KEY_LENGTH, SCRYPT_PARAMS).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored ?? '').split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(String(password), salt, KEY_LENGTH, SCRYPT_PARAMS);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

export function newSessionToken() {
  return randomBytes(32).toString('hex');
}

export function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isValidEmail(email) {
  return EMAIL_RE.test(normalizeEmail(email));
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Account and session store backed by SQLite.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createAccounts(db) {
  const selectByEmail = db.prepare('SELECT * FROM accounts WHERE email = ?');
  const selectById = db.prepare('SELECT * FROM accounts WHERE id = ?');
  const countAccounts = db.prepare('SELECT COUNT(*) AS n FROM accounts');
  const insertAccount = db.prepare(
    'INSERT INTO accounts (id, email, display_name, password_hash, role, is_guest) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insertSession = db.prepare(
    'INSERT INTO sessions (id, account_id, token_hash, expires_at, csrf_secret) VALUES (?, ?, ?, ?, ?)',
  );
  const selectSessionByHash = db.prepare('SELECT * FROM sessions WHERE token_hash = ?');
  const deleteSessionByHash = db.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');

  function publicAccount(row) {
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      displayName: row.display_name || row.email.split('@')[0],
      role: row.role,
      isGuest: Boolean(row.is_guest),
    };
  }

  return {
    db,

    signup(email, password, displayName = '') {
      const normalized = normalizeEmail(email);
      if (!isValidEmail(normalized)) {
        throw httpError(400, 'a valid email is required');
      }
      if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        throw httpError(400, `password must be at least ${MIN_PASSWORD_LENGTH} characters`);
      }
      if (selectByEmail.get(normalized)) {
        throw httpError(409, 'email already registered');
      }

      const id = randomBytes(12).toString('hex');
      const passwordHash = hashPassword(password);
      const name = String(displayName || normalized.split('@')[0]).trim();

      db.exec('BEGIN IMMEDIATE');
      try {
        const { n } = countAccounts.get();
        const role = Number(n) === 0 ? 'owner' : 'member';
        insertAccount.run(id, normalized, name, passwordHash, role, 0);
        db.exec('COMMIT');
        return { id, email: normalized, displayName: name, role, isGuest: false };
      } catch (err) {
        db.exec('ROLLBACK');
        if (String(err.message).includes('UNIQUE')) {
          throw httpError(409, 'email already registered');
        }
        throw err;
      }
    },

    createGuest(displayName = 'Researcher') {
      const id = randomBytes(12).toString('hex');
      const email = `guest-${id.slice(0, 10)}@local.sourcemind`;
      const passwordHash = hashPassword(randomBytes(24).toString('hex'));
      const name = String(displayName || 'Researcher').trim();
      insertAccount.run(id, email, name, passwordHash, 'member', 1);
      return { id, email, displayName: name, role: 'member', isGuest: true };
    },

    login(email, password) {
      const row = selectByEmail.get(normalizeEmail(email));
      if (!row || !verifyPassword(password, row.password_hash)) return null;
      return publicAccount(row);
    },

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

    getSession(token) {
      if (!token) return null;
      const tokenHash = hashToken(token);
      const session = selectSessionByHash.get(tokenHash);
      if (!session) return null;
      if (new Date(session.expires_at).getTime() <= Date.now()) {
        deleteSessionByHash.run(tokenHash);
        return null;
      }
      return publicAccount(selectById.get(session.account_id));
    },

    logout(token) {
      if (!token) return false;
      const info = deleteSessionByHash.run(hashToken(token));
      return Number(info.changes) > 0;
    },

    purgeExpiredSessions() {
      deleteExpiredSessions.run(new Date().toISOString());
    },
  };
}

export default createAccounts;
