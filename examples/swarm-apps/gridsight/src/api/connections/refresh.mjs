// GridSight refresh API for linked tables (US00113).
//
// Routes (registered by registerRefreshRoutes):
//   POST /api/workbooks/:id/linked-tables/:tableId/refresh  -> refresh now
//   POST /api/workbooks/:id/linked-tables/:tableId/schedule -> set the schedule
//   DELETE /api/workbooks/:id/linked-tables/:tableId/schedule -> remove the schedule
//   GET /api/workbooks/:id/linked-tables/schedules -> list schedules of a workbook
//
// The refresh work itself lives in src/services/refresh-scheduler.mjs; this
// module only wires it to HTTP.

import { WorkbookStore } from '../../sheets/linked-table.mjs';
import {
  RefreshScheduler,
  MIN_REFRESH_INTERVAL_MS,
  DEFAULT_REFRESH_INTERVAL_MS,
} from '../../services/refresh-scheduler.mjs';

/**
 * Create the refresh handlers.
 * @param {object} [deps]
 * @param {import('node:sqlite').DatabaseSync} [deps.db]
 * @param {WorkbookStore} [deps.store]
 * @param {RefreshScheduler} [deps.scheduler]
 * @param {object} [deps.logger]
 */
export function createRefreshHandlers(deps = {}) {
  const store = deps.store ?? new WorkbookStore({ dir: deps.dir });
  const scheduler = deps.scheduler ?? new RefreshScheduler({
    db: deps.db ?? null,
    store,
    logger: deps.logger ?? console,
    schedulesPath: deps.schedulesPath,
  });

  function requireWorkbook(workbookId) {
    const workbook = store.load(workbookId);
    if (!workbook) {
      const error = new Error('Workbook not found');
      error.status = 404;
      throw error;
    }
    return workbook;
  }

  return {
    scheduler,

    /**
     * POST /api/workbooks/:id/linked-tables/:tableId/refresh
     * Refresh the linked table immediately.
     */
    async refreshHandler(req, res) {
      const { id, tableId } = req.params;
      try {
        requireWorkbook(id);
        const result = await scheduler.refreshLinkedTable(id, tableId, {
          query: req.body?.query,
        });
        return res.status(200).json({
          status: 'ok',
          table: result.table,
          changed: result.changed,
          removed: result.removed,
          lastRefresh: result.lastRefresh,
        });
      } catch (err) {
        const status = Number.isInteger(err?.status) ? err.status : 500;
        return res.status(status).json({ status: 'error', message: err.message });
      }
    },

    /**
     * POST /api/workbooks/:id/linked-tables/:tableId/schedule
     * Configure the refresh interval of a linked table.
     */
    async scheduleHandler(req, res) {
      const { id, tableId } = req.params;
      try {
        const workbook = requireWorkbook(id);
        const table = workbook.linkedTable(tableId);
        if (!table) {
          return res.status(404).json({ status: 'error', message: 'Linked table not found' });
        }
        const body = req.body ?? {};
        const refreshIntervalMs = body.refreshIntervalMs ?? table.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS;
        const enabled = body.enabled === undefined ? (table.enabled ?? true) : Boolean(body.enabled);
        const schedule = scheduler.schedule({
          workbookId: id,
          tableId,
          connectionId: table.connectionId,
          refreshIntervalMs,
          enabled,
        });
        return res.status(200).json({ status: 'ok', schedule });
      } catch (err) {
        const status = Number.isInteger(err?.status) ? err.status : 500;
        return res.status(status).json({ status: 'error', message: err.message });
      }
    },

    /**
     * DELETE /api/workbooks/:id/linked-tables/:tableId/schedule
     * Remove the refresh schedule of a linked table.
     */
    async unscheduleHandler(req, res) {
      const { id, tableId } = req.params;
      const removed = scheduler.unschedule(id, tableId);
      return res.status(200).json({ status: 'ok', removed });
    },

    /**
     * GET /api/workbooks/:id/linked-tables/schedules
     * List the refresh schedules of a workbook.
     */
    async listSchedulesHandler(req, res) {
      const { id } = req.params;
      const schedules = scheduler.list().filter((schedule) => schedule.workbookId === id);
      return res.status(200).json({ status: 'ok', schedules });
    },
  };
}

/**
 * Register the refresh routes on a Router instance.
 * @param {import('../../http/router.mjs').Router} router
 * @param {object} [deps]
 */
export function registerRefreshRoutes(router, deps = {}) {
  const handlers = createRefreshHandlers(deps);
  router.post('/api/workbooks/:id/linked-tables/:tableId/refresh', handlers.refreshHandler);
  router.post('/api/workbooks/:id/linked-tables/:tableId/schedule', handlers.scheduleHandler);
  router.delete('/api/workbooks/:id/linked-tables/:tableId/schedule', handlers.unscheduleHandler);
  router.get('/api/workbooks/:id/linked-tables/schedules', handlers.listSchedulesHandler);
  return router;
}

export default {
  createRefreshHandlers,
  registerRefreshRoutes,
  MIN_REFRESH_INTERVAL_MS,
  DEFAULT_REFRESH_INTERVAL_MS,
};
