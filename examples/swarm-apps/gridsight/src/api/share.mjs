// GridSight workbook share API (US0096).
// Routes:
//   POST   /api/workbooks/:id/share   -> 201 { id, token, url, expires_at }
//   DELETE /api/workbooks/:id/share   -> 200 { ok: true } | 404
//
// Share links are read-only. A share token is passed as the `share` query
// parameter; the share middleware turns it into `req.share` and the read-only
// guard (src/auth/readonly-guard.mjs) blocks every mutating request except
// POST /api/workbooks/:id/comments.

import { HttpError } from '../http/router.mjs';
import {
  createShareToken,
  createShareRecord,
  getShareById,
  revokeShare,
  verifyShareToken,
} from '../auth/share.mjs';

const SHARE_QUERY_PARAM = 'share';

/**
 * Middleware that resolves the `share` query parameter into `req.share`.
 * Invalid, revoked or expired tokens are rejected with 403.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function shareMiddleware(db) {
  return (req, res, next) => {
    const token = req.query?.[SHARE_QUERY_PARAM];
    if (!token) return next();

    const share = verifyShareToken(token, db);
    if (!share) {
      return next(new HttpError(403, 'invalid or revoked share link'));
    }

    // A share link only grants access to the workbook it was created for.
    const requestedId = req.params?.id;
    if (requestedId && requestedId !== share.workbookId) {
      return next(new HttpError(403, 'share link does not grant access to this workbook'));
    }

    req.share = { ...share, token };
    return next();
  };
}

/**
 * Build the share handlers bound to a database.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createShareHandlers(db) {
  return {
    /** POST /api/workbooks/:id/share — create a read-only share link. */
    async createShare(req, res) {
      if (!req.user) throw new HttpError(401, 'authentication required');

      const workbookId = req.params.id;
      const workbook = db.prepare('SELECT id FROM workbooks WHERE id = ?').get(workbookId);
      if (!workbook) throw new HttpError(404, 'workbook not found');

      const expiresAt = req.body?.expiresAt ?? null;
      if (expiresAt !== null && typeof expiresAt !== 'string') {
        throw new HttpError(400, 'expiresAt must be an ISO timestamp string or omitted');
      }

      const { token, tokenHash } = createShareToken();
      const shareId = createShareRecord(workbookId, tokenHash, expiresAt, db);

      res.status(201).json({
        id: shareId,
        token,
        url: `/api/workbooks/${workbookId}?${SHARE_QUERY_PARAM}=${token}`,
        expires_at: expiresAt,
        readOnly: true,
      });
    },

    /** DELETE /api/workbooks/:id/share — revoke a share link. */
    async deleteShare(req, res) {
      if (!req.user) throw new HttpError(401, 'authentication required');

      const workbookId = req.params.id;
      const shareId = req.body?.shareId ?? req.query?.shareId;
      if (!shareId) throw new HttpError(400, 'shareId is required');

      const share = getShareById(shareId, db);
      if (!share || share.workbook_id !== workbookId) {
        throw new HttpError(404, 'share not found');
      }

      revokeShare(shareId, db);
      res.json({ ok: true });
    },
  };
}

/**
 * Register the share routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function registerShareRoutes(router, db) {
  const handlers = createShareHandlers(db);
  router.post('/api/workbooks/:id/share', handlers.createShare);
  router.delete('/api/workbooks/:id/share', handlers.deleteShare);
  return router;
}

export { SHARE_QUERY_PARAM };
