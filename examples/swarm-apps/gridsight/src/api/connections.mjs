/**
 * Connections API (US0018)
 *
 * REST endpoints for managing database connections and executing queries:
 * - GET    /api/drivers
 * - POST   /api/connections
 * - GET    /api/connections
 * - GET    /api/connections/:id
 * - DELETE /api/connections/:id
 * - POST   /api/connections/:id/query
 * - POST   /api/connections/:id/tables
 */

import { randomUUID } from 'node:crypto';
import {
  db,
  saveConnection,
  getConnection,
  listConnections,
  deleteConnection,
} from '../db/sqlite.mjs';
import {
  getDriver,
  listDrivers,
  DRIVER_TYPES,
  DatabaseDriverError,
} from '../db/drivers/index.mjs';

function validateConnectionConfig(driver, config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new DatabaseDriverError('config must be an object', 'INVALID_CONFIG');
  }
  const validated = { ...config };
  switch (driver) {
    case DRIVER_TYPES.SQLITE:
      if (!validated.filename && !validated.path) {
        validated.path = './data/gridsight.db';
      }
      break;
    case DRIVER_TYPES.POSTGRES:
      validated.host = validated.host || 'localhost';
      validated.port = validated.port || 5432;
      validated.database = validated.database || 'gridsight';
      validated.username = validated.username || validated.user || 'postgres';
      break;
    case DRIVER_TYPES.MYSQL:
      validated.host = validated.host || '127.0.0.1';
      validated.port = validated.port || 3306;
      validated.user = validated.user || validated.username || 'root';
      validated.database = validated.database || '';
      break;
    case DRIVER_TYPES.REST:
      if (!validated.baseUrl) {
        throw new DatabaseDriverError('REST driver requires baseUrl', 'INVALID_CONFIG');
      }
      break;
    case DRIVER_TYPES.CSV:
      validated.folderPath = validated.folderPath || validated.path || './data/csv';
      break;
    default:
      throw new DatabaseDriverError(`Unknown driver: ${driver}`, 'UNKNOWN_DRIVER');
  }
  return validated;
}

function normalizeRows(columns, rows) {
  return (rows ?? []).map((row) =>
    Array.isArray(row) ? row : columns.map((col) => row?.[col] ?? null),
  );
}

export function createConnectionHandlers(database = db) {
  return {
    async listDriversHandler(_req, res) {
      res.status(200).json({ status: 'ok', drivers: listDrivers() });
    },

    async createConnection(req, res) {
      const { name, driver, config } = req.body ?? {};
      if (!name || typeof name !== 'string' || !driver || !config) {
        return res.status(400).json({
          status: 'error',
          message: 'Missing required fields: name, driver, config',
        });
      }
      if (!Object.values(DRIVER_TYPES).includes(driver)) {
        return res.status(400).json({
          status: 'error',
          message: `Invalid driver: ${driver}. Must be one of: ${Object.values(DRIVER_TYPES).join(', ')}`,
        });
      }
      try {
        const validatedConfig = validateConnectionConfig(driver, config);
        const id = randomUUID();
        const connection = saveConnection(database, {
          id,
          name: name.trim(),
          driver,
          config: validatedConfig,
        });
        return res.status(201).json({ status: 'ok', connection });
      } catch (err) {
        if (err instanceof DatabaseDriverError) {
          return res.status(400).json({ status: 'error', message: err.message });
        }
        return res.status(500).json({ status: 'error', message: err.message });
      }
    },

    async listConnectionsHandler(_req, res) {
      return res.status(200).json({ status: 'ok', connections: listConnections(database) });
    },

    async getConnectionHandler(req, res) {
      const connection = getConnection(database, req.params.id);
      if (!connection) {
        return res.status(404).json({ status: 'error', message: 'Connection not found' });
      }
      return res.status(200).json({ status: 'ok', connection });
    },

    async deleteConnectionHandler(req, res) {
      const deleted = deleteConnection(database, req.params.id);
      if (!deleted) {
        return res.status(404).json({ status: 'error', message: 'Connection not found' });
      }
      return res.status(200).json({ status: 'ok' });
    },

    async queryConnection(req, res) {
      const connection = getConnection(database, req.params.id);
      if (!connection) {
        return res.status(404).json({ status: 'error', message: 'Connection not found' });
      }
      const { sql, params } = req.body ?? {};
      if (!sql || typeof sql !== 'string' || !sql.trim()) {
        return res.status(400).json({ status: 'error', message: 'Missing or invalid query string' });
      }
      const driver = getDriver(connection.driver, connection.config);
      try {
        await driver.connect();
        const result = await driver.query(sql, Array.isArray(params) ? params : []);
        const columns = result.columns ?? [];
        const rows = normalizeRows(columns, result.rows);
        return res.status(200).json({ status: 'ok', columns, rows, rowCount: rows.length });
      } catch (err) {
        const status = err instanceof DatabaseDriverError ? 400 : 400;
        return res.status(status).json({ status: 'error', message: err.message });
      } finally {
        await driver.close().catch(() => {});
      }
    },

    async listTablesHandler(req, res) {
      const connection = getConnection(database, req.params.id);
      if (!connection) {
        return res.status(404).json({ status: 'error', message: 'Connection not found' });
      }
      const driver = getDriver(connection.driver, connection.config);
      try {
        await driver.connect();
        const tables = await driver.listTables();
        return res.status(200).json({ status: 'ok', tables });
      } catch (err) {
        return res.status(400).json({ status: 'error', message: err.message });
      } finally {
        await driver.close().catch(() => {});
      }
    },
  };
}

export function registerConnectionRoutes(router, database = db) {
  const h = createConnectionHandlers(database);
  router.get('/api/drivers', h.listDriversHandler);
  router.post('/api/connections', h.createConnection);
  router.get('/api/connections', h.listConnectionsHandler);
  router.get('/api/connections/:id', h.getConnectionHandler);
  router.delete('/api/connections/:id', h.deleteConnectionHandler);
  router.post('/api/connections/:id/query', h.queryConnection);
  router.post('/api/connections/:id/tables', h.listTablesHandler);
}

export default {
  createConnectionHandlers,
  registerConnectionRoutes,
};
