// Vendored from GridSight (gridsight/src/db/drivers/sqlite-driver.mjs, US00110)
// and adapted for PortalForge (US0252): BaseDriver/DatabaseDriverError now come
// from ../driver.mjs (vendored from gridsight/src/db/driver.mjs, US0016).
import { DatabaseSync } from 'node:sqlite';
import { DatabaseDriverError } from '../driver.mjs';

class BaseDriver {
  constructor(name) {
    this.name = name;
    this.connected = false;
  }
}

/**
 * SQLite driver using node:sqlite DatabaseSync.
 * Implements the IDatabaseDriver interface for local SQLite databases.
 */
export class SQLiteDriver extends BaseDriver {
  constructor() {
    super('sqlite');
    this.db = null;
    this.connected = false;
  }

  /**
   * Connect to a SQLite database.
   * @param {Object} options - Connection options
   * @param {string} options.path - Database file path (use ':memory:' for in-memory)
   * @param {boolean} [options.readonly=false] - Open in read-only mode
   * @param {boolean} [options.create=true] - Create database if it doesn't exist
   * @returns {Promise<SQLiteDriver>} This driver instance
   */
  async connect(options = {}) {
    const { path = ':memory:', readonly = false, create = true } = options;

    try {
      const flags = DatabaseSync.OPEN_READWRITE;
      if (create) {
        // OPEN_CREATE is not a separate flag in node:sqlite, it's handled by default
      }
      if (readonly) {
        // For readonly, we'd use OPEN_READONLY but DatabaseSync doesn't expose it directly
        // We'll handle this via pragma after connection
      }

      this.db = new DatabaseSync(path);
      this.connected = true;

      if (readonly) {
        this.db.exec('PRAGMA query_only = ON;');
      }

      // Enable foreign keys and WAL mode by default
      this.db.exec('PRAGMA foreign_keys = ON;');
      this.db.exec('PRAGMA journal_mode = WAL;');

      return this;
    } catch (error) {
      this.connected = false;
      throw new DatabaseDriverError(
        `Failed to connect to SQLite database: ${error.message}`,
        'CONNECTION_FAILED',
        error
      );
    }
  }

  /**
   * List all tables in the database.
   * @returns {Promise<string[]>} Array of table names
   */
  async listTables() {
    this._ensureConnected();

    try {
      const stmt = this.db.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      );
      const rows = stmt.all();
      return rows.map((row) => row.name);
    } catch (error) {
      throw new DatabaseDriverError(
        `Failed to list tables: ${error.message}`,
        'QUERY_FAILED',
        error
      );
    }
  }

  /**
   * Execute a query with optional parameters.
   * @param {string} sql - SQL query string
   * @param {Array} [params=[]] - Query parameters for parameterized queries
   * @returns {Promise<Object>} Result object with columns and rows
   */
  async query(sql, params = []) {
    this._ensureConnected();

    try {
      const stmt = this.db.prepare(sql);

      // Check if it's a SELECT-like query (returns rows)
      const trimmedSql = sql.trim().toUpperCase();
      const isSelect =
        trimmedSql.startsWith('SELECT') ||
        trimmedSql.startsWith('WITH') ||
        trimmedSql.startsWith('PRAGMA') ||
        trimmedSql.startsWith('EXPLAIN');

      if (isSelect) {
        const rows = params.length > 0 ? stmt.all(...params) : stmt.all();
        const columnObjects = stmt.columns();
        const columns = columnObjects.map((c) => c.name);

        return {
          columns,
          rows: rows.map((row) => {
            const obj = {};
            for (const col of columns) {
              obj[col] = row[col];
            }
            return obj;
          }),
          rowCount: rows.length,
        };
      } else {
        // For INSERT, UPDATE, DELETE, etc.
        const result = params.length > 0 ? stmt.run(...params) : stmt.run();
        return {
          columns: [],
          rows: [],
          rowCount: result.changes,
          lastInsertRowid: result.lastInsertRowid,
        };
      }
    } catch (error) {
      throw new DatabaseDriverError(
        `Query failed: ${error.message}`,
        'QUERY_FAILED',
        error
      );
    }
  }

  /**
   * Execute a query and return all rows (convenience method).
   * @param {string} sql - SQL query string
   * @param {Array} [params=[]] - Query parameters
   * @returns {Promise<Array>} Array of row objects
   */
  async queryAll(sql, params = []) {
    const result = await this.query(sql, params);
    return result.rows;
  }

  /**
   * Execute a query and return the first row (convenience method).
   * @param {string} sql - SQL query string
   * @param {Array} [params=[]] - Query parameters
   * @returns {Promise<Object|null>} First row object or null
   */
  async queryOne(sql, params = []) {
    const result = await this.query(sql, params);
    return result.rows[0] || null;
  }

  /**
   * Execute a query within a transaction.
   * @param {Function} callback - Function that receives the driver and executes queries
   * @returns {Promise<any>} Result of the callback
   */
  async transaction(callback) {
    this._ensureConnected();

    try {
      this.db.exec('BEGIN;');
      const result = await callback(this);
      this.db.exec('COMMIT;');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK;');
      } catch (rollbackError) {
        // Ignore rollback errors
      }
      throw new DatabaseDriverError(
        `Transaction failed: ${error.message}`,
        'TRANSACTION_FAILED',
        error
      );
    }
  }

  /**
   * Begin a transaction manually.
   * @returns {Promise<void>}
   */
  async beginTransaction() {
    this._ensureConnected();
    this.db.exec('BEGIN;');
  }

  /**
   * Commit the current transaction.
   * @returns {Promise<void>}
   */
  async commitTransaction() {
    this._ensureConnected();
    this.db.exec('COMMIT;');
  }

  /**
   * Rollback the current transaction.
   * @returns {Promise<void>}
   */
  async rollbackTransaction() {
    this._ensureConnected();
    this.db.exec('ROLLBACK;');
  }

  /**
   * Close the database connection.
   * @returns {Promise<void>}
   */
  async close() {
    if (this.db && this.connected) {
      try {
        this.db.close();
      } catch (error) {
        throw new DatabaseDriverError(
          `Failed to close database: ${error.message}`,
          'CLOSE_FAILED',
          error
        );
      } finally {
        this.db = null;
        this.connected = false;
      }
    }
  }

  /**
   * Check if the driver is connected.
   * @returns {boolean}
   */
  isConnected() {
    return this.connected && this.db !== null;
  }

  /**
   * Get the underlying DatabaseSync instance (for advanced usage).
   * @returns {DatabaseSync|null}
   */
  getDatabase() {
    return this.db;
  }

  /**
   * Ensure the driver is connected before operations.
   * @private
   */
  _ensureConnected() {
    if (!this.connected || !this.db) {
      throw new DatabaseDriverError(
        'Database not connected. Call connect() first.',
        'NOT_CONNECTED'
      );
    }
  }
}

export default SQLiteDriver;