// GridSight read-only guard middleware (US0095).
// Enforces read-only mode for shared workbooks by blocking mutating operations
// while allowing comments and other exceptions.

import { HttpError } from '../http/router.mjs';

/**
 * Checks if an HTTP method is a mutating method.
 * @param {string} method - HTTP method
 * @returns {boolean} true if method is POST, PUT, PATCH, or DELETE
 */
export function mutatingMethod(method) {
  return ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method.toUpperCase());
}

/**
 * Checks if a path is a mutating path that should be blocked for read-only shares.
 * @param {string} path - Request path
 * @returns {boolean} true if path should be blocked for read-only shares
 */
export function mutatingPath(path) {
  // Exceptions that are always allowed
  const exceptions = [
    // Comment paths are handled by the comment-specific read-only guard
    // (src/server/routes/comments.mjs), which knows the share rules.
    /^\/api\/workbooks\/[^/]+\/comments(\/.*)?$/,
    /^\/api\/auth\/login$/,
    /^\/api\/login$/,
    /^\/health$/,
  ];
  
  // Check exceptions first
  for (const pattern of exceptions) {
    if (pattern.test(path)) {
      return false;
    }
  }
  
  // Mutating paths (with wildcards) - includes base paths like /api/workbooks/:id
  const mutatingPatterns = [
    /^\/api\/workbooks\/[^/]+(\/.*)?$/,
    /^\/api\/dashboards\/[^/]+(\/.*)?$/,
    /^\/api\/ml(\/.*)?$/,
    /^\/api\/insights(\/.*)?$/,
    /^\/api\/connections(\/.*)?$/,
  ];
  
  for (const pattern of mutatingPatterns) {
    if (pattern.test(path)) {
      return true;
    }
  }
  
  return false;
}

/**
 * Read-only guard middleware.
 * Checks if the request has a read-only share and blocks mutating operations.
 * @param {Object} req - Request object (must have req.method, req.path, req.share)
 * @param {Object} res - Response object
 * @param {Function} next - Next middleware function
 */
export function readOnlyGuard(req, res, next) {
  // If no share or share is not read-only, allow the request
  if (!req.share || !req.share.readOnly) {
    return next();
  }
  
  // If method is not mutating, allow the request
  if (!mutatingMethod(req.method)) {
    return next();
  }
  
  // If path is not a mutating path, allow the request
  if (!mutatingPath(req.path)) {
    return next();
  }
  
  // Block the request - read-only share trying to mutate
  const error = new HttpError(403, 'Read-only share: modifications not allowed');
  return next(error);
}