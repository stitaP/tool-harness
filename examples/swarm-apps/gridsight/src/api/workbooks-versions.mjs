// GridSight workbook version history API (US0019).
// REST handlers for /api/workbooks/:id/versions backed by VersionManager.

import { HttpError } from '../http/router.mjs';
import { createVersionManager } from '../db/versions.mjs';
import { db } from '../db/sqlite.mjs';

const DEFAULT_VERSION_LIMIT = 50;

/**
 * Build the workbook version handlers bound to a DatabaseSync instance.
 * @param {import('node:sqlite').DatabaseSync} database
 */
export function createWorkbookVersionHandlers(database = db) {
  const versionManager = createVersionManager(database);

  return {
    /**
     * GET /api/workbooks/:id/versions — list version history for a workbook.
     * Query params: limit (default 50), offset (default 0)
     */
    async listVersions(req, res) {
      const workbookId = req.params.id;
      const limit = Math.min(parseInt(req.query.limit ?? DEFAULT_VERSION_LIMIT, 10), 200);
      const offset = Math.max(parseInt(req.query.offset ?? 0, 10), 0);

      // Verify workbook exists
      const workbook = database.prepare('SELECT id FROM workbooks WHERE id = ?').get(workbookId);
      if (!workbook) {
        throw new HttpError(404, 'workbook not found');
      }

      const versions = versionManager.listVersions(workbookId, { limit, offset });
      const total = versionManager.getVersionCount(workbookId);

      res.json({
        versions,
        pagination: {
          limit,
          offset,
          total,
          hasMore: offset + limit < total,
        },
      });
    },

    /**
     * POST /api/workbooks/:id/versions/:version/restore — restore a workbook to a specific version.
     * Body: optional { message } for the restore commit message
     */
    async restoreVersion(req, res) {
      const workbookId = req.params.id;
      const versionNum = parseInt(req.params.version, 10);

      if (!Number.isInteger(versionNum) || versionNum < 1) {
        throw new HttpError(400, 'invalid version number');
      }

      // Verify workbook exists
      const workbook = database.prepare('SELECT id FROM workbooks WHERE id = ?').get(workbookId);
      if (!workbook) {
        throw new HttpError(404, 'workbook not found');
      }

      try {
        const restoredData = versionManager.restoreVersion(workbookId, versionNum);

        // Save the restored data as a new version (with a message)
        const message = req.body?.message ?? `Restored from version ${versionNum}`;
        const newVersion = versionManager.saveVersion(workbookId, restoredData, message);

        res.status(200).json({
          message: `Workbook restored to version ${versionNum}`,
          restoredVersion: versionNum,
          newVersion: newVersion.version_num,
          data: restoredData,
        });
      } catch (error) {
        if (error.message.includes('not found')) {
          throw new HttpError(404, error.message);
        }
        throw error;
      }
    },

    /**
     * GET /api/workbooks/:id/versions/:version — get a specific version's data.
     */
    async getVersion(req, res) {
      const workbookId = req.params.id;
      const versionNum = parseInt(req.params.version, 10);

      if (!Number.isInteger(versionNum) || versionNum < 1) {
        throw new HttpError(400, 'invalid version number');
      }

      const workbook = database.prepare('SELECT id FROM workbooks WHERE id = ?').get(workbookId);
      if (!workbook) {
        throw new HttpError(404, 'workbook not found');
      }

      const version = versionManager.getVersion(workbookId, versionNum);
      if (!version) {
        throw new HttpError(404, `version ${versionNum} not found`);
      }

      res.json(version);
    },
  };
}

/**
 * Register the workbook version routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 * @param {import('node:sqlite').DatabaseSync} database
 */
export function registerWorkbookVersionRoutes(router, database = db) {
  const handlers = createWorkbookVersionHandlers(database);
  router.get('/api/workbooks/:id/versions', handlers.listVersions);
  router.get('/api/workbooks/:id/versions/:version', handlers.getVersion);
  router.post('/api/workbooks/:id/versions/:version/restore', handlers.restoreVersion);
  return router;
}

export default { createWorkbookVersionHandlers, registerWorkbookVersionRoutes };