// GridSight cell comments API (US0093, extended by US0098).
// REST endpoints for cell comments:
//   GET  /api/workbooks/:id/comments[?sheet=&cell=&limit=&offset=] -> 200 [comment, ...]
//   POST /api/workbooks/:id/comments  { sheet, cell, content } -> 201 comment
//   PUT  /api/workbooks/:id/comments/:commentId  { content } -> 200 comment | 403 | 404
//   DELETE /api/workbooks/:id/comments/:commentId -> 200 { ok: true } | 403 | 404
//
// Authorization:
//   - Any authenticated user (session or share) can create comments
//   - Only comment author or workbook owner can edit/delete
//   - Soft delete with deleted_at filtered out in GET

import { HttpError } from '../http/router.mjs';
import {
  listComments,
  addComment,
  updateComment,
  deleteComment,
  getWorkbookCommentById,
  isWorkbookOwner,
  MAX_COMMENT_LENGTH,
} from '../comments/comments.mjs';

/** A1-style cell reference: one to three letters followed by a positive row number. */
export const CELL_REF_RE = /^[A-Za-z]{1,3}[1-9][0-9]{0,6}$/;

/**
 * Validate an A1-style cell reference.
 * @param {unknown} cellRef
 * @returns {string} the normalised (upper-case) cell reference
 */
export function validateCellRef(cellRef) {
  if (typeof cellRef !== 'string' || !CELL_REF_RE.test(cellRef.trim())) {
    throw new HttpError(400, 'cell must be a valid A1-style cell reference (e.g. A1)');
  }
  return cellRef.trim().toUpperCase();
}

/**
 * Extract user ID from request (session or share).
 * @param {Object} req - Request object
 * @returns {number|null} User ID or null if not authenticated
 */
function getUserId(req) {
  // Check for session user
  if (req.user && req.user.id) {
    return req.user.id;
  }
  // Check for share user (read-only share users can comment)
  if (req.share && req.share.userId) {
    return req.share.userId;
  }
  // For share users without a specific userId, we need a way to identify them
  // For now, we'll use a placeholder - in a real implementation, share users
  // would have a user_id associated with their share token
  if (req.share && req.share.workbookId) {
    // Use a special ID for share users (negative to distinguish from regular users)
    return -1; // Placeholder for share user
  }
  return null;
}

/**
 * Check if user is workbook owner.
 * @param {import('node:sqlite').DatabaseSync} db - Database connection
 * @param {string} workbookId - Workbook ID
 * @param {number} userId - User ID
 * @returns {boolean}
 */
function checkWorkbookOwner(db, workbookId, userId) {
  if (userId < 0) return false; // Share users are not owners
  return isWorkbookOwner(db, workbookId, userId);
}

/**
 * Parse a non-negative integer query parameter.
 * @param {string|undefined} value
 * @param {string} name
 * @returns {number|undefined}
 */
function parseCount(value, name) {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new HttpError(400, `${name} must be a non-negative integer`);
  }
  return parsed;
}

/**
 * Attach author information (email) to comments when the auth_users table exists.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Array<Object>} comments
 * @returns {Array<Object>}
 */
function withUserInfo(db, comments) {
  if (comments.length === 0) return comments;
  const hasUsers = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'auth_users'")
    .get();
  if (!hasUsers) return comments;
  const findUser = db.prepare('SELECT id, email FROM auth_users WHERE id = ?');
  return comments.map((comment) => {
    const user = findUser.get(comment.user_id);
    return user ? { ...comment, user_email: user.email } : comment;
  });
}

/**
 * Create comment handlers bound to a database.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createCommentHandlers(db) {
  return {
    /**
     * GET /api/workbooks/:id/comments?cell=<A1>&sheet=<name>&limit=&offset=
     * List comments for a workbook (optionally filtered by sheet and cell).
     */
    async listComments(req, res) {
      const workbookId = req.params.id;
      const { cell, sheet, limit, offset } = req.query;

      if (!req.user && !req.share) {
        throw new HttpError(401, 'authentication required');
      }

      if (!cell || !sheet) {
        throw new HttpError(400, 'cell and sheet query parameters are required');
      }

      const options = {};
      const parsedLimit = parseCount(limit, 'limit');
      const parsedOffset = parseCount(offset, 'offset');
      if (parsedLimit !== undefined) options.limit = parsedLimit;
      if (parsedOffset !== undefined) options.offset = parsedOffset;

      const cellRef = validateCellRef(cell);
      if (typeof sheet !== 'string' || sheet.trim().length === 0) {
        throw new HttpError(400, 'sheet must be a non-empty string');
      }
      const sheetName = sheet.trim();

      const comments = listComments(db, workbookId, sheetName, cellRef, options);
      res.json(withUserInfo(db, comments));
    },

    /**
     * POST /api/workbooks/:id/comments
     * Create a new comment on a cell.
     * Body: { sheet, cell, content }
     * Any authenticated user (session or share) can create comments.
     */
    async createComment(req, res) {
      const workbookId = req.params.id;
      const { sheet, cell, content } = req.body ?? {};

      if (typeof sheet !== 'string' || sheet.trim().length === 0) {
        throw new HttpError(400, 'sheet is required and must be a non-empty string');
      }
      if (cell === undefined || cell === null || cell === '') {
        throw new HttpError(400, 'cell is required');
      }
      if (typeof content !== 'string' || content.length === 0) {
        throw new HttpError(400, 'content must be a non-empty string');
      }

      const cellRef = validateCellRef(cell);

      if (content.length > MAX_COMMENT_LENGTH) {
        throw new HttpError(400, `comment exceeds maximum length of ${MAX_COMMENT_LENGTH} characters`);
      }

      const userId = getUserId(req);
      if (!userId) {
        throw new HttpError(401, 'authentication required');
      }

      const comment = addComment(db, {
        workbookId,
        sheetName: sheet.trim(),
        cellRef,
        userId,
        content,
      });

      res.status(201).json(comment);
    },

    /**
     * PUT /api/workbooks/:id/comments/:commentId
     * Update a comment.
     * Only comment author or workbook owner can update.
     * Body: { content }
     */
    async updateComment(req, res) {
      const workbookId = req.params.id;
      const commentId = req.params.commentId;
      const { content } = req.body ?? {};

      if (!content || typeof content !== 'string') {
        throw new HttpError(400, 'content is required and must be a string');
      }

      if (content.length > MAX_COMMENT_LENGTH) {
        throw new HttpError(400, `comment exceeds maximum length of ${MAX_COMMENT_LENGTH} characters`);
      }

      const userId = getUserId(req);
      if (!userId) {
        throw new HttpError(401, 'authentication required');
      }

      const existing = getWorkbookCommentById(db, workbookId, commentId);
      if (!existing) {
        throw new HttpError(404, 'comment not found');
      }

      const isOwner = checkWorkbookOwner(db, workbookId, userId);

      try {
        const comment = updateComment(db, commentId, content, userId, isOwner);
        if (!comment) {
          throw new HttpError(404, 'comment not found');
        }
        res.json(comment);
      } catch (error) {
        if (error.message.startsWith('FORBIDDEN')) {
          throw new HttpError(403, error.message.replace('FORBIDDEN: ', ''));
        }
        throw error;
      }
    },

    /**
     * DELETE /api/workbooks/:id/comments/:commentId
     * Soft delete a comment (sets deleted_at).
     * Only comment author or workbook owner can delete.
     */
    async deleteComment(req, res) {
      const workbookId = req.params.id;
      const commentId = req.params.commentId;

      const userId = getUserId(req);
      if (!userId) {
        throw new HttpError(401, 'authentication required');
      }

      const existing = getWorkbookCommentById(db, workbookId, commentId);
      if (!existing) {
        throw new HttpError(404, 'comment not found or already deleted');
      }

      const isOwner = checkWorkbookOwner(db, workbookId, userId);

      try {
        const deleted = deleteComment(db, commentId, userId, isOwner);
        if (!deleted) {
          throw new HttpError(404, 'comment not found or already deleted');
        }
        res.json({ ok: true });
      } catch (error) {
        if (error.message.startsWith('FORBIDDEN')) {
          throw new HttpError(403, error.message.replace('FORBIDDEN: ', ''));
        }
        throw error;
      }
    },
  };
}

/**
 * Register comment routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function registerCommentRoutes(router, db) {
  const handlers = createCommentHandlers(db);

  router.get('/api/workbooks/:id/comments', handlers.listComments);
  router.post('/api/workbooks/:id/comments', handlers.createComment);
  router.put('/api/workbooks/:id/comments/:commentId', handlers.updateComment);
  router.delete('/api/workbooks/:id/comments/:commentId', handlers.deleteComment);

  return router;
}
