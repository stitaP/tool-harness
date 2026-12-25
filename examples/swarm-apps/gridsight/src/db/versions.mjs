// GridSight workbook version history manager (US0019).
// Provides automatic version snapshots on workbook save, listing, and restoration.

import { randomUUID } from 'node:crypto';
import { db as defaultDb } from './sqlite.mjs';

const DEFAULT_VERSION_LIMIT = 100;

/**
 * VersionManager handles workbook version history.
 * Each save creates a new version row with the complete workbook data.
 */
export class VersionManager {
  /**
   * @param {import('node:sqlite').DatabaseSync} db - Database instance (uses default if omitted)
   * @param {Object} options
   * @param {number} options.versionLimit - Max versions per workbook (default 100)
   */
  constructor(db = defaultDb, options = {}) {
    this.db = db;
    this.versionLimit = options.versionLimit ?? DEFAULT_VERSION_LIMIT;

    // Prepared statements
    this.stmts = {
      saveVersion: db.prepare(`
        INSERT INTO workbook_versions (id, workbook_id, version_num, data_json, created_at, message)
        VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
      `),
      listVersions: db.prepare(`
        SELECT id, workbook_id, version_num, created_at, message
        FROM workbook_versions
        WHERE workbook_id = ?
        ORDER BY version_num DESC
        LIMIT ? OFFSET ?
      `),
      getVersion: db.prepare(`
        SELECT id, workbook_id, version_num, data_json, created_at, message
        FROM workbook_versions
        WHERE workbook_id = ? AND version_num = ?
      `),
      getLatestVersionNum: db.prepare(`
        SELECT MAX(version_num) AS max_version FROM workbook_versions WHERE workbook_id = ?
      `),
      countVersions: db.prepare(`
        SELECT COUNT(*) AS count FROM workbook_versions WHERE workbook_id = ?
      `),
      deleteOldVersions: db.prepare(`
        DELETE FROM workbook_versions
        WHERE workbook_id = ? AND version_num NOT IN (
          SELECT version_num FROM workbook_versions
          WHERE workbook_id = ?
          ORDER BY version_num DESC
          LIMIT ?
        )
      `),
      deleteVersion: db.prepare(`
        DELETE FROM workbook_versions WHERE workbook_id = ? AND version_num = ?
      `),
    };
  }

  /**
   * Save a new version of a workbook.
   * @param {string} workbookId - The workbook ID
   * @param {Object} workbookData - Complete workbook data (sheets, cells, formulas, etc.)
   * @param {string} [message] - Optional commit message
   * @returns {Object} The saved version info { id, workbook_id, version_num, created_at, message }
   */
  saveVersion(workbookId, workbookData, message = '') {
    // Get the next version number
    const latest = this.stmts.getLatestVersionNum.get(workbookId);
    const nextVersionNum = (latest?.max_version ?? 0) + 1;

    const id = randomUUID();
    const dataJson = JSON.stringify(workbookData);

    this.stmts.saveVersion.run(id, workbookId, nextVersionNum, dataJson, message);

    // Prune old versions if over limit
    this.pruneOldVersions(workbookId);

    return {
      id,
      workbook_id: workbookId,
      version_num: nextVersionNum,
      created_at: new Date().toISOString(),
      message,
    };
  }

  /**
   * List versions for a workbook with pagination.
   * @param {string} workbookId
   * @param {Object} options
   * @param {number} options.limit - Max versions to return (default 50)
   * @param {number} options.offset - Offset for pagination (default 0)
   * @returns {Array} Array of version objects (without data_json)
   */
  listVersions(workbookId, options = {}) {
    const limit = options.limit ?? 50;
    const offset = options.offset ?? 0;
    return this.stmts.listVersions.all(workbookId, limit, offset);
  }

  /**
   * Get a specific version by number.
   * @param {string} workbookId
   * @param {number} versionNum
   * @returns {Object|null} Version with data_json parsed, or null if not found
   */
  getVersion(workbookId, versionNum) {
    const row = this.stmts.getVersion.get(workbookId, versionNum);
    if (!row) return null;
    return {
      ...row,
      data_json: JSON.parse(row.data_json),
    };
  }

  /**
   * Restore a workbook to a specific version.
   * @param {string} workbookId
   * @param {number} versionNum
   * @returns {Object} The restored workbook data
   * @throws {Error} If version not found
   */
  restoreVersion(workbookId, versionNum) {
    const version = this.getVersion(workbookId, versionNum);
    if (!version) {
      throw new Error(`Version ${versionNum} not found for workbook ${workbookId}`);
    }
    return version.data_json;
  }

  /**
   * Delete old versions beyond the limit.
   * @param {string} workbookId
   */
  pruneOldVersions(workbookId) {
    const count = this.stmts.countVersions.get(workbookId).count;
    if (count > this.versionLimit) {
      this.stmts.deleteOldVersions.run(workbookId, workbookId, this.versionLimit);
    }
  }

  /**
   * Get total version count for a workbook.
   * @param {string} workbookId
   * @returns {number}
   */
  getVersionCount(workbookId) {
    return this.stmts.countVersions.get(workbookId).count;
  }

  /**
   * Delete a specific version.
   * @param {string} workbookId
   * @param {number} versionNum
   * @returns {boolean} True if deleted
   */
  deleteVersion(workbookId, versionNum) {
    const result = this.stmts.deleteVersion.run(workbookId, versionNum);
    return result.changes > 0;
  }
}

/**
 * Create a VersionManager bound to a database.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Object} options
 * @returns {VersionManager}
 */
export function createVersionManager(db, options = {}) {
  return new VersionManager(db, options);
}

export default VersionManager;