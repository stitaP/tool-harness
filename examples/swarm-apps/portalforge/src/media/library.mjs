// US0254: Shared media library service for the PortalForge suite.
// Stores images/videos (metadata in the `media_library` table from
// src/db/schema.sql, US0252) with title, tags, project_id and used_in links,
// full-text search over titles and tags via the FTS5 external-content table
// `media_fts`, and usage tracking (which portal pages use each asset).
//
// Reference: https://sqlite.org/fts5.html (external content tables, the
// 'delete' command row, and column-filtered MATCH queries).
//
// Soft delete: deleteMedia sets deleted_at and keeps the file on disk;
// listMedia excludes deleted rows, getMedia still returns them.

import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';

// Owner input (card US0254): media storage root directory, default ./data/media/.
// TODO_OWNER: confirm the storage root; the card gives this default.
export const DEFAULT_MEDIA_ROOT = './data/media/';

const MEDIA_TYPES = ['image', 'video', 'audio', 'file'];
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * Quote a user query for FTS5 MATCH: split into tokens, quote each one so
 * punctuation is not read as FTS syntax, and AND them together. A trailing
 * `*` on a token is kept so `arr*` still works as a prefix query.
 * @param {string} query
 * @returns {string} safe MATCH expression ('' when nothing to match)
 */
export function buildFtsQuery(query) {
  const tokens = String(query ?? '')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 16);
  return tokens
    .map((token) => {
      const prefix = token.endsWith('*') ? '*' : '';
      const word = prefix ? token.slice(0, -1) : token;
      return `"${word.replace(/"/g, '""')}"${prefix}`;
    })
    .join(' ');
}

/**
 * Parse a JSON column (tags / used_in) that may be '', JSON text or already
 * an array (when the caller passed parsed values back in).
 * @param {string|Array|undefined|null} value
 * @returns {Array}
 */
function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null) return [];
  const text = String(value).trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function publicRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id ?? null,
    type: row.type,
    path: row.path,
    title: row.title ?? '',
    tags: parseJsonArray(row.tags),
    used_in: parseJsonArray(row.used_in),
    created_at: row.created_at,
    deleted_at: row.deleted_at ?? null,
  };
}

function validationError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function notFoundError(message = 'media not found') {
  const err = new Error(message);
  err.status = 404;
  return err;
}

/**
 * Create the media library service bound to an open SQLite database.
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{mediaRoot?: string}} [options]
 *   mediaRoot: directory media files are stored under
 *   (default DEFAULT_MEDIA_ROOT = ./data/media/)
 */
export function createLibrary(db, options = {}) {
  const mediaRoot = resolve(options.mediaRoot ?? DEFAULT_MEDIA_ROOT);

  const insertMedia = db.prepare(`
    INSERT INTO media_library (id, project_id, type, path, title, tags, used_in)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertFts = db.prepare(
    'INSERT INTO media_fts (rowid, title, tags) VALUES (?, ?, ?)',
  );
  const deleteFts = db.prepare(
    "INSERT INTO media_fts (media_fts, rowid, title, tags) VALUES ('delete', ?, ?, ?)",
  );
  // rowid is needed to address the external-content FTS table.
  const selectById = db.prepare(
    'SELECT rowid, * FROM media_library WHERE id = ?',
  );

  /** Read a row by id; throws 404 when missing. */
  function requireRow(id) {
    const row = selectById.get(String(id));
    if (!row) throw notFoundError();
    return row;
  }

  /** Keep the external-content FTS table in sync with a media row. */
  function syncFts(rowid, oldTitle, oldTags, newTitle, newTags) {
    deleteFts.run(rowid, oldTitle, oldTags);
    insertFts.run(rowid, newTitle, newTags);
  }

  return {
    /** Directory media files are stored under (absolute). */
    mediaRoot,

    /**
     * Resolve a stored media path to an absolute path under mediaRoot.
     * Absolute paths are returned as-is; relative paths are joined to
     * mediaRoot. Path traversal above mediaRoot is rejected.
     * @param {string} mediaPath
     * @returns {string}
     */
    resolvePath(mediaPath) {
      const p = String(mediaPath ?? '');
      // Absolute paths (files stored elsewhere by a tool) are returned as-is;
      // relative paths are resolved under mediaRoot and may not escape it.
      if (p.startsWith('/')) return p;
      const normalized = resolve(join(mediaRoot, p));
      if (normalized !== mediaRoot && !normalized.startsWith(mediaRoot + '/')) {
        const err = new Error('path escapes the media root');
        err.status = 400;
        throw err;
      }
      return normalized;
    },

    /**
     * Create a media row (and its FTS entry).
     * @param {{project_id?:string|null, type:string, path:string,
     *          title?:string, tags?:string[]|string}} media
     * @returns {{id:string,project_id:string|null,type:string,path:string,
     *            title:string,tags:string[],used_in:string[],created_at:string,
     *            deleted_at:null}}
     */
    createMedia(media) {
      const type = String(media?.type ?? '');
      if (!MEDIA_TYPES.includes(type)) {
        throw validationError(`type must be one of ${MEDIA_TYPES.join(', ')}`);
      }
      const path = String(media?.path ?? '').trim();
      if (!path) throw validationError('path is required');
      const title = String(media?.title ?? '').trim();
      const tags = parseJsonArray(media?.tags).map(String);
      const projectId = media?.project_id != null ? String(media.project_id) : null;

      const id = randomBytes(12).toString('hex');
      const info = insertMedia.run(
        id,
        projectId,
        type,
        path,
        title,
        JSON.stringify(tags),
        JSON.stringify([]),
      );
      insertFts.run(Number(info.lastInsertRowid), title, JSON.stringify(tags));
      return publicRow(selectById.get(id));
    },

    /**
     * List / search media. Deleted rows are always excluded.
     * @param {{project_id?:string, type?:string, tag?:string, q?:string,
     *          limit?:number, offset?:number, includeDeleted?:boolean}} [query]
     * @returns {Array} media rows (tags/used_in as arrays)
     */
    listMedia(query = {}) {
      const where = [];
      const params = [];
      if (!query.includeDeleted) where.push('deleted_at IS NULL');
      if (query.project_id != null && query.project_id !== '') {
        where.push('project_id = ?');
        params.push(String(query.project_id));
      }
      if (query.type) {
        where.push('type = ?');
        params.push(String(query.type));
      }
      if (query.tag) {
        // Tag filter on the JSON array text: "tag" appears as an exact element.
        where.push(
          "EXISTS (SELECT 1 FROM json_each(media_library.tags) je WHERE je.value = ?)",
        );
        params.push(String(query.tag));
      }

      let joinFts = '';
      if (query.q) {
        const match = buildFtsQuery(query.q);
        if (match) {
          joinFts = 'JOIN media_fts ON media_fts.rowid = media_library.rowid';
          where.push('media_fts MATCH ?');
          params.push(match);
        }
      }

      const limit = Math.min(
        Math.max(Number.parseInt(query.limit ?? DEFAULT_LIMIT, 10) || DEFAULT_LIMIT, 1),
        MAX_LIMIT,
      );
      const offset = Math.max(Number.parseInt(query.offset ?? 0, 10) || 0, 0);

      const sql = `
        SELECT media_library.* FROM media_library
        ${joinFts}
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY media_library.created_at DESC, media_library.rowid DESC
        LIMIT ? OFFSET ?
      `;
      const rows = db.prepare(sql).all(...params, limit, offset);
      return rows.map(publicRow);
    },

    /**
     * Get one media row by id (deleted rows included).
     * @param {string} id
     */
    getMedia(id) {
      return publicRow(selectById.get(String(id)));
    },

    /**
     * Update title and/or tags; keeps the FTS table in sync.
     * @param {string} id
     * @param {{title?:string, tags?:string[]|string, project_id?:string|null}} changes
     */
    updateMedia(id, changes = {}) {
      const row = requireRow(id);
      const title = changes.title !== undefined ? String(changes.title).trim() : row.title;
      const tags =
        changes.tags !== undefined
          ? JSON.stringify(parseJsonArray(changes.tags).map(String))
          : row.tags;
      const projectId =
        changes.project_id !== undefined
          ? (changes.project_id === null ? null : String(changes.project_id))
          : row.project_id;
      db.prepare(
        'UPDATE media_library SET title = ?, tags = ?, project_id = ? WHERE id = ?',
      ).run(title, tags, projectId, row.id);
      syncFts(
        row.rowid,
        row.title,
        row.tags,
        title,
        tags,
      );
      return publicRow(selectById.get(row.id));
    },

    /**
     * Soft delete: set deleted_at, keep the row and the file on disk.
     * The FTS entry is removed so search no longer finds the row.
     * @param {string} id
     * @returns {{id:string,deleted_at:string}} the soft-deleted row
     */
    deleteMedia(id) {
      const row = requireRow(id);
      if (row.deleted_at) return publicRow(row);
      db.prepare(
        "UPDATE media_library SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
      ).run(row.id);
      syncFts(row.rowid, row.title, row.tags, '', '');
      return publicRow(selectById.get(row.id));
    },

    /**
     * Record that a portal page uses this media: append page_url to the
     * used_in JSON array. Runs in a BEGIN IMMEDIATE transaction with the
     * read-modify-write inside it, so concurrent recordUsage calls cannot
     * lose each other's updates.
     * @param {string} mediaId
     * @param {string} pageUrl
     * @returns {object} the updated media row
     */
    recordUsage(mediaId, pageUrl) {
      const url = String(pageUrl ?? '').trim();
      if (!url) throw validationError('page_url is required');
      return this._updateUsage(mediaId, (usedIn) => {
        if (!usedIn.includes(url)) usedIn.push(url);
        return usedIn;
      });
    },

    /**
     * Remove a page from the used_in array (page no longer uses the asset).
     * @param {string} mediaId
     * @param {string} pageUrl
     * @returns {object} the updated media row
     */
    unrecordUsage(mediaId, pageUrl) {
      const url = String(pageUrl ?? '').trim();
      if (!url) throw validationError('page_url is required');
      return this._updateUsage(mediaId, (usedIn) =>
        usedIn.filter((u) => u !== url),
      );
    },

    /**
     * Transactional read-modify-write of the used_in JSON array.
     * BEGIN IMMEDIATE takes the write lock before the row is read, so two
     * concurrent callers serialise instead of both writing from the same
     * old value (no lost updates).
     * @param {string} mediaId
     * @param {(usedIn:string[])=>string[]} mutate
     */
    _updateUsage(mediaId, mutate) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = selectById.get(String(mediaId));
        if (!row) {
          db.exec('ROLLBACK');
          throw notFoundError();
        }
        const usedIn = mutate(parseJsonArray(row.used_in));
        db.prepare('UPDATE media_library SET used_in = ? WHERE id = ?').run(
          JSON.stringify(usedIn),
          row.id,
        );
        db.exec('COMMIT');
        return publicRow(selectById.get(row.id));
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // transaction already closed by COMMIT
        }
        throw err;
      }
    },
  };
}

export default createLibrary;
