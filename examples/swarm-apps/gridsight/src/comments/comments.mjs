// GridSight cell comments module (US0093).
// CRUD operations for cell comments with soft delete.
// Flat threads only (no nesting).

import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/**
 * Maximum comment length in characters.
 * TODO_OWNER: confirm max comment length (default 2000 chars)
 */
export const MAX_COMMENT_LENGTH = 2000;

/**
 * List comments for a specific cell in a workbook.
 * Excludes soft-deleted comments (deleted_at IS NOT NULL).
 * @param {DatabaseSync} db - SQLite database connection
 * @param {string} workbookId - Workbook ID
 * @param {string} sheetName - Sheet name
 * @param {string} cellRef - Cell reference (e.g., 'A1')
 * @param {Object} options - Pagination options
 * @param {number} options.limit - Maximum number of comments to return
 * @param {number} options.offset - Number of comments to skip
 * @returns {Array} Array of comment objects
 */
export function listComments(db, workbookId, sheetName, cellRef, options = {}) {
  const { limit, offset } = options;
  const filters = ['workbook_id = ?', 'deleted_at IS NULL'];
  const params = [workbookId];

  if (sheetName !== undefined && sheetName !== null) {
    filters.push('sheet_name = ?');
    params.push(sheetName);
  }
  if (cellRef !== undefined && cellRef !== null) {
    filters.push('cell_ref = ?');
    params.push(cellRef);
  }

  let query = `
    SELECT id, workbook_id, sheet_name, cell_ref, user_id, content, created_at, updated_at
    FROM cell_comments
    WHERE ${filters.join(' AND ')}
    ORDER BY created_at ASC, rowid ASC
  `;

  if (limit !== undefined) {
    query += ' LIMIT ?';
    params.push(limit);
  }
  if (offset !== undefined) {
    query += ' OFFSET ?';
    params.push(offset);
  }

  const stmt = db.prepare(query);
  return stmt.all(...params);
}

/**
 * Get a comment by its ID, scoped to a workbook.
 * @param {DatabaseSync} db - SQLite database connection
 * @param {string} workbookId - Workbook ID
 * @param {string} commentId - Comment ID
 * @returns {Object|null} The comment or null if not found in that workbook
 */
export function getWorkbookCommentById(db, workbookId, commentId) {
  const stmt = db.prepare(`
    SELECT id, workbook_id, sheet_name, cell_ref, user_id, content, created_at, updated_at, deleted_at
    FROM cell_comments
    WHERE id = ? AND workbook_id = ?
  `);
  return stmt.get(commentId, workbookId) ?? null;
}

/**
 * Add a new comment to a cell.
 * @param {DatabaseSync} db - SQLite database connection
 * @param {Object} params - Comment parameters
 * @param {string} params.workbookId - Workbook ID
 * @param {string} params.sheetName - Sheet name
 * @param {string} params.cellRef - Cell reference (e.g., 'A1')
 * @param {number} params.userId - User ID (from session or share)
 * @param {string} params.content - Comment content
 * @returns {Object} The created comment
 */
export function addComment(db, { workbookId, sheetName, cellRef, userId, content }) {
  if (!content || typeof content !== 'string') {
    throw new Error('content is required and must be a string');
  }
  if (content.length > MAX_COMMENT_LENGTH) {
    throw new Error(`comment exceeds maximum length of ${MAX_COMMENT_LENGTH} characters`);
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  
  const stmt = db.prepare(`
    INSERT INTO cell_comments (id, workbook_id, sheet_name, cell_ref, user_id, content, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, workbookId, sheetName, cellRef, userId, content, now, now);
  
  return getCommentById(db, id);
}

/**
 * Get a comment by its ID.
 * @param {DatabaseSync} db - SQLite database connection
 * @param {string} commentId - Comment ID
 * @returns {Object|null} The comment or null if not found
 */
export function getCommentById(db, commentId) {
  const stmt = db.prepare(`
    SELECT id, workbook_id, sheet_name, cell_ref, user_id, content, created_at, updated_at, deleted_at
    FROM cell_comments
    WHERE id = ?
  `);
  return stmt.get(commentId) ?? null;
}

/**
 * Update a comment (only author or workbook owner can update).
 * @param {DatabaseSync} db - SQLite database connection
 * @param {string} commentId - Comment ID
 * @param {string} content - New content
 * @param {number} userId - User ID attempting the update
 * @param {boolean} isOwner - Whether the user is the workbook owner
 * @returns {Object|null} The updated comment or null if not found/authorized
 */
export function updateComment(db, commentId, content, userId, isOwner = false) {
  if (!content || typeof content !== 'string') {
    throw new Error('content is required and must be a string');
  }
  if (content.length > MAX_COMMENT_LENGTH) {
    throw new Error(`comment exceeds maximum length of ${MAX_COMMENT_LENGTH} characters`);
  }

  const comment = getCommentById(db, commentId);
  if (!comment) return null;
  if (comment.deleted_at) return null; // Cannot update deleted comment
  
  // Check authorization: author or owner
  if (comment.user_id !== userId && !isOwner) {
    throw new Error('FORBIDDEN: only comment author or workbook owner can update');
  }

  const now = new Date().toISOString();
  const stmt = db.prepare(`
    UPDATE cell_comments
    SET content = ?, updated_at = ?
    WHERE id = ?
  `);
  stmt.run(content, now, commentId);
  
  return getCommentById(db, commentId);
}

/**
 * Soft delete a comment (only author or workbook owner can delete).
 * Sets deleted_at timestamp.
 * @param {DatabaseSync} db - SQLite database connection
 * @param {string} commentId - Comment ID
 * @param {number} userId - User ID attempting the delete
 * @param {boolean} isOwner - Whether the user is the workbook owner
 * @returns {boolean} True if deleted, false if not found/authorized
 */
export function deleteComment(db, commentId, userId, isOwner = false) {
  const comment = getCommentById(db, commentId);
  if (!comment) return false;
  if (comment.deleted_at) return false; // Already deleted
  
  // Check authorization: author or owner
  if (comment.user_id !== userId && !isOwner) {
    throw new Error('FORBIDDEN: only comment author or workbook owner can delete');
  }

  const now = new Date().toISOString();
  const stmt = db.prepare(`
    UPDATE cell_comments
    SET deleted_at = ?
    WHERE id = ?
  `);
  const result = stmt.run(now, commentId);
  return result.changes > 0;
}

/**
 * Check if a user is the owner of a workbook.
 * @param {DatabaseSync} db - SQLite database connection
 * @param {string} workbookId - Workbook ID
 * @param {number} userId - User ID
 * @returns {boolean} True if user is owner
 */
export function isWorkbookOwner(db, workbookId, userId) {
  if (userId === null || userId === undefined || userId < 0) return false;
  const stmt = db.prepare(`
    SELECT user_id FROM workbook_ownership WHERE workbook_id = ?
  `);
  const owner = stmt.get(workbookId);
  if (!owner) return false;
  return owner.user_id === userId;
}