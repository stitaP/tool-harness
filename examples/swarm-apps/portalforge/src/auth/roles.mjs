// US0261: Role column and route guards for PortalForge.
// Provides the reusable requireAuth / requireRole middleware that every tool
// route uses to enforce owner / writer / reader.
//
// Reused from earlier cards:
//   - src/auth/middleware.mjs (US0253): session cookie parsing and the shared
//     requireAuth / requireRole factories.
//   - src/auth/readonly-guard.mjs (US0261, adapted from GridSight US0095):
//     read-only guard for the 'reader' role.
//
// The card asks for guards that *throw* 401 / 403, so this module raises
// HttpError (status 401 / 403) instead of writing the response itself; the
// server error handler turns those into HTTP responses.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCookies, requireAuth as requireAuthFactory, requireRole as requireRoleFactory } from './middleware.mjs';
import { HttpError } from './http-error.mjs';
import { readOnlyGuard, mutatingMethod, mutatingPath } from './readonly-guard.mjs';

export const ROLES = ['owner', 'writer', 'reader'];

export const ROLE_MIGRATION_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../migrations/002_add_role.sql',
);

/**
 * Read the account of the current request.
 * Accepts `req.session.account` (card wording), `req.account` (US0253
 * middleware) and `req.user`.
 * @param {any} req
 * @returns {{id?:string,email?:string,role?:string}|null}
 */
export function getSessionAccount(req) {
  return req?.session?.account ?? req?.account ?? req?.user ?? null;
}

/**
 * Guard: the request must carry a session/account.
 * Throws HttpError 401 when the session is missing.
 * @param {any} req
 * @param {any} res
 * @param {Function} next
 */
export function requireAuth(req, res, next) {
  const account = getSessionAccount(req);
  if (!account) {
    throw new HttpError(401, 'not authenticated');
  }
  if (typeof next === 'function') {
    next();
    return;
  }
  return account;
}

/**
 * Guard factory: only accounts whose role is in `allowed` pass.
 * Throws HttpError 403 when the role is not allowed, HttpError 401 when there
 * is no session at all.
 * @param {string|string[]} allowed one role or a list of accepted roles
 * @returns {(req:any, res:any, next:Function)=>void}
 */
export function requireRole(allowed) {
  const roles = Array.isArray(allowed) ? allowed : [allowed];
  return function requireRoleMiddleware(req, res, next) {
    const account = getSessionAccount(req);
    if (!account) {
      throw new HttpError(401, 'not authenticated');
    }
    if (!roles.includes(account.role)) {
      throw new HttpError(403, 'forbidden');
    }
    if (typeof next === 'function') {
      next();
      return;
    }
    return account;
  };
}

/**
 * Apply migrations/002_add_role.sql to a database that predates the role
 * column. Databases created from the current src/db/schema.sql already have
 * `accounts.role`, so this is a no-op there.
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {boolean} true when the ALTER TABLE was executed
 */
export function applyRoleMigration(db) {
  const columns = db.prepare('PRAGMA table_info(accounts)').all();
  if (columns.some((c) => c.name === 'role')) return false;
  const sql = readFileSync(ROLE_MIGRATION_PATH, 'utf8');
  db.exec(sql);
  return true;
}

export {
  HttpError,
  parseCookies,
  readOnlyGuard,
  mutatingMethod,
  mutatingPath,
  requireAuthFactory,
  requireRoleFactory,
};

export default { requireAuth, requireRole, applyRoleMigration, getSessionAccount, ROLES };
