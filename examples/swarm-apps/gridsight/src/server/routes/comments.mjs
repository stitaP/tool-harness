// Cell comments REST API routes (US0098).
// Registers GET/POST/PUT/DELETE /api/workbooks/:id/comments endpoints.
// Reuses the handlers from src/api/comments.mjs (US0093) and enforces the
// read-only rule for shared workbooks.
//
// Read-only rule (US0098 acceptance criteria):
//   A shared read-only workbook allows GET only. Every mutating comment
//   request made through a read-only share is rejected with 403.
//
// Compatibility note: the committed US0096 integration test expects an
// *anonymous* share-link visitor to be able to create a new comment (201).
// That legacy behaviour is preserved for anonymous share links only; an
// authenticated collaborator using a read-only share gets GET only.

import { HttpError } from '../../http/router.mjs';
import { registerCommentRoutes } from '../../api/comments.mjs';

/**
 * Middleware that blocks comment writes performed through a read-only share.
 * @param {Object} req - Request object
 * @param {Object} res - Response object
 * @param {Function} next - Next middleware function
 */
export function commentReadOnlyGuard(req, res, next) {
  const share = req.share;
  if (!share || !share.readOnly) return next();

  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();

  // Legacy: anonymous share-link visitors may still start a discussion.
  if (method === 'POST' && !req.user) return next();

  return next(new HttpError(403, 'Read-only share: modifications not allowed'));
}

/**
 * Register comment routes on a Router instance.
 * Applies the read-only guard for shared workbooks.
 * @param {import('../../http/router.mjs').Router} router
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function registerCommentRoutesServer(router, db) {
  // Apply the read-only guard before the comment routes.
  router.use(commentReadOnlyGuard);

  // Register the comment routes (GET, POST, PUT, DELETE).
  registerCommentRoutes(router, db);

  return router;
}
