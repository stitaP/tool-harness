// GridSight load-table API (US00112).
//
// Executes a query on a stored connection, turns the result into a typed
// table and loads it into a workbook sheet as a linked table.
//
// Endpoints (registered by registerLoadTableRoutes):
//   POST /api/connections/:id/query        -> { columns, rows, rowCount } (typed columns)
//   POST /api/connections/:id/load-table   -> creates a linked table in a workbook
//   POST /api/connections/:id/refresh      -> refreshes an existing linked table
//
// The shared server router already registers POST /api/connections/:id/query
// (US0018). registerLoadTableRoutes only adds the load-table/refresh routes so
// the shared route is not duplicated; the typed query handler is exported for
// use by the server wiring.

import { getDriver, DatabaseDriverError } from '../../db/drivers/index.mjs';
import { getConnection } from '../../db/sqlite.mjs';
import {
  Workbook,
  WorkbookStore,
  buildColumnMetadata,
  parseCellRef,
} from '../../sheets/linked-table.mjs';

/**
 * Run a query on a connection and return normalized rows plus typed columns.
 * @param {object} connection - connection record { id, driver, config }
 * @param {string} sql
 * @param {any[]} [params]
 * @returns {Promise<{columns: Array<{name: string, type: string}>, rows: any[][], rowCount: number}>}
 */
export async function runQuery(connection, sql, params = []) {
  const driver = getDriver(connection.driver, connection.config);
  try {
    await driver.connect();
    const result = await driver.query(sql, Array.isArray(params) ? params : []);
    const rawColumns = result.columns ?? [];
    const rows = (result.rows ?? []).map((row) =>
      Array.isArray(row) ? row : rawColumns.map((col) => row?.[col] ?? null),
    );
    const columns = buildColumnMetadata(rawColumns, rows, result.metadata ?? {});
    return { columns, rows, rowCount: rows.length };
  } finally {
    await driver.close().catch(() => {});
  }
}

/**
 * Create the load-table handlers.
 * @param {object} [deps]
 * @param {import('node:sqlite').DatabaseSync} [deps.db]
 * @param {WorkbookStore} [deps.store]
 */
export function createLoadTableHandlers(deps = {}) {
  const database = deps.db;
  const store = deps.store ?? new WorkbookStore({ dir: deps.dir });

  function requireConnection(id) {
    const connection = getConnection(database, id);
    if (!connection) {
      const error = new Error('Connection not found');
      error.status = 404;
      throw error;
    }
    return connection;
  }

  return {
    /**
     * POST /api/connections/:id/query — execute a query and return typed
     * column metadata together with the rows.
     */
    async queryTableHandler(req, res) {
      const connection = requireConnection(req.params.id);
      const { sql, query, params } = req.body ?? {};
      const statement = sql ?? query;
      if (!statement || typeof statement !== 'string' || !statement.trim()) {
        return res.status(400).json({ status: 'error', message: 'Missing or invalid query string' });
      }
      try {
        const result = await runQuery(connection, statement, params);
        return res.status(200).json({ status: 'ok', ...result });
      } catch (err) {
        const status = err instanceof DatabaseDriverError ? 400 : 400;
        return res.status(status).json({ status: 'error', message: err.message });
      }
    },

    /**
     * POST /api/connections/:id/load-table — load a query result into a
     * workbook sheet as a linked table at the target cell.
     */
    async loadTableHandler(req, res) {
      const connection = requireConnection(req.params.id);
      const { sql, query, params, workbookId, targetCell = 'A1', sheetId } = req.body ?? {};
      const statement = sql ?? query;
      if (!statement || typeof statement !== 'string' || !statement.trim()) {
        return res.status(400).json({ status: 'error', message: 'Missing or invalid query string' });
      }
      if (!workbookId) {
        return res.status(400).json({ status: 'error', message: 'workbookId is required' });
      }
      let anchor;
      try {
        anchor = parseCellRef(targetCell);
      } catch (err) {
        return res.status(400).json({ status: 'error', message: err.message });
      }
      try {
        const result = await runQuery(connection, statement, params);
        const workbook = store.load(workbookId) ?? new Workbook({ id: workbookId, name: workbookId });
        const table = workbook.createLinkedTable({
          connectionId: connection.id,
          query: statement,
          targetCell,
          sheetId: sheetId ?? workbook.sheets[0]?.id ?? 'Sheet1',
          columns: result.columns,
          rows: result.rows,
        });
        store.save(workbook);
        return res.status(201).json({
          status: 'ok',
          table: table.toJSON(),
          workbook: workbook.toJSON(),
          anchor,
        });
      } catch (err) {
        const status = err instanceof DatabaseDriverError ? 400 : 500;
        return res.status(status).json({ status: 'error', message: err.message });
      }
    },

    /**
     * POST /api/connections/:id/refresh — refresh a linked table; its range
     * expands or contracts to the new result size.
     */
    async refreshTableHandler(req, res) {
      const connection = requireConnection(req.params.id);
      const { workbookId, tableId, query } = req.body ?? {};
      if (!workbookId || !tableId) {
        return res.status(400).json({ status: 'error', message: 'workbookId and tableId are required' });
      }
      const workbook = store.load(workbookId);
      if (!workbook) {
        return res.status(404).json({ status: 'error', message: 'Workbook not found' });
      }
      const table = workbook.linkedTable(tableId);
      if (!table) {
        return res.status(404).json({ status: 'error', message: 'Linked table not found' });
      }
      try {
        // An optional query in the body overrides the stored one (used when
        // the source query itself changed); otherwise the stored query is re-run.
        const statement = query && typeof query === 'string' && query.trim() ? query : table.query;
        const result = await runQuery(connection, statement);
        if (statement !== table.query) table.query = statement;
        workbook.refreshLinkedTable(tableId, result.columns, result.rows);
        store.save(workbook);
        return res.status(200).json({
          status: 'ok',
          table: workbook.linkedTable(tableId).toJSON(),
          workbook: workbook.toJSON(),
        });
      } catch (err) {
        const status = err instanceof DatabaseDriverError ? 400 : 500;
        return res.status(status).json({ status: 'error', message: err.message });
      }
    },
  };
}

/**
 * Register the load-table routes on a Router instance.
 * @param {import('../../http/router.mjs').Router} router
 * @param {object} [deps]
 */
export function registerLoadTableRoutes(router, deps = {}) {
  const handlers = createLoadTableHandlers(deps);
  router.post('/api/connections/:id/load-table', handlers.loadTableHandler);
  router.post('/api/connections/:id/refresh', handlers.refreshTableHandler);
  return router;
}

/**
 * Client-side helper: load a query result into a sheet as a linked table.
 * @param {string} connectionId
 * @param {string} query
 * @param {string} targetCell
 * @param {object} [options]
 * @param {string} [options.workbookId]
 * @param {string} [options.sheetId]
 * @param {string} [options.baseUrl]
 * @param {any[]} [options.params]
 * @returns {Promise<object>} the created linked table
 */
export async function loadTable(connectionId, query, targetCell, options = {}) {
  const baseUrl = options.baseUrl ?? '';
  const response = await fetch(`${baseUrl}/api/connections/${connectionId}/load-table`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query,
      sql: query,
      targetCell,
      workbookId: options.workbookId,
      sheetId: options.sheetId,
      params: options.params,
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message ?? `Failed to load table (${response.status})`);
  }
  return data.table ?? data;
}

export default {
  createLoadTableHandlers,
  registerLoadTableRoutes,
  runQuery,
  loadTable,
};
