// US0261: Read-only guard for the PortalForge suite.
// Adapted from GridSight's read-only guard (gridsight/src/auth/readonly-guard.mjs,
// US0095): the same "block mutating operations for read-only users" idea, but
// keyed on the PortalForge account role ('reader') instead of a share flag.
//
// The GridSight version imported HttpError from '../http/router.mjs'; PortalForge
// has no such router module, so the equivalent HttpError lives in
// src/auth/http-error.mjs.

import { HttpError } from './http-error.mjs';

/**
 * Checks if an HTTP method is a mutating method.
 * @param {string} method HTTP method
 * @returns {boolean} true for POST, PUT, PATCH, DELETE
 */
export function mutatingMethod(method) {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(method ?? '').toUpperCase());
}

/**
 * Checks if a path is a mutating path that should be blocked for read-only users.
 * @param {string} path Request path
 * @returns {boolean} true when the path mutates content
 */
export function mutatingPath(path) {
  const exceptions = [
    /^\/api\/auth\/login$/,
    /^\/api\/auth\/signup$/,
    /^\/api\/auth\/logout$/,
    /^\/healthz$/,
  ];
  for (const pattern of exceptions) {
    if (pattern.test(path)) return false;
  }

  const mutatingPatterns = [
    /^\/api\/pages(\/.*)?$/,
    /^\/api\/media(\/.*)?$/,
    /^\/api\/projects(\/.*)?$/,
    /^\/api\/apis(\/.*)?$/,
    /^\/api\/agents(\/.*)?$/,
  ];
  for (const pattern of mutatingPatterns) {
    if (pattern.test(path)) return true;
  }
  return false;
}

/**
 * Read-only guard middleware: a 'reader' account may not mutate content.
 * @param {Object} req Request object (req.method, req.path, req.account)
 * @param {Object} res Response object
 * @param {Function} next Next middleware function
 */
export function readOnlyGuard(req, res, next) {
  const account = req?.account ?? req?.session?.account ?? req?.user ?? null;
  if (!account || account.role !== 'reader') {
    return next();
  }
  if (!mutatingMethod(req?.method)) {
    return next();
  }
  if (!mutatingPath(req?.path ?? '')) {
    return next();
  }
  return next(new HttpError(403, 'Read-only role: modifications not allowed'));
}

export { HttpError };
export default readOnlyGuard;
