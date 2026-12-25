/**
 * Database Driver Registry (US0018)
 * 
 * Defines the Driver interface and registers built-in drivers for:
 * - SQLite (node:sqlite)
 * - PostgreSQL (in-memory stub for testing)
 * - MySQL (protocol stub for testing)
 * - REST/JSON sources
 * - CSV folder sources
 */

import { DatabaseDriver, DatabaseDriverError } from '../driver.mjs';

export { DatabaseDriverError };
import { PostgresStub } from '../postgres-stub.mjs';
import { connect as mysqlConnect, query as mysqlQuery, listTables as mysqlListTables, close as mysqlClose } from './mysql.mjs';
import { openDatabase, getConnection as getSqliteConnection, listConnections as listSqliteConnections } from '../sqlite.mjs';

/**
 * Driver type identifiers
 */
export const DRIVER_TYPES = {
  SQLITE: 'sqlite',
  POSTGRES: 'postgres',
  MYSQL: 'mysql',
  REST: 'rest',
  CSV: 'csv'
};

/**
 * Base driver interface - all drivers must implement these methods
 */
export class BaseDriver {
  constructor(config = {}) {
    this.config = config;
    this.connected = false;
  }

  async connect() {
    throw new DatabaseDriverError('connect() not implemented', 'NOT_IMPLEMENTED');
  }

  async listTables() {
    throw new DatabaseDriverError('listTables() not implemented', 'NOT_IMPLEMENTED');
  }

  async query(sql, params = []) {
    throw new DatabaseDriverError('query() not implemented', 'NOT_IMPLEMENTED');
  }

  async close() {
    throw new DatabaseDriverError('close() not implemented', 'NOT_IMPLEMENTED');
  }
}

/**
 * SQLite Driver - uses node:sqlite (built-in)
 */
export class SQLiteDriver extends BaseDriver {
  constructor(config = {}) {
    super(config);
    this.db = null;
  }

  async connect() {
    if (this.connected) return;
    
    const path = this.config.filename || this.config.path || './data/gridsight.db';
    this.db = openDatabase(path);
    this.connected = true;
  }

  async listTables() {
    if (!this.connected) await this.connect();
    
    const rows = this.db.prepare(`
      SELECT name FROM sqlite_master 
      WHERE type='table' AND name NOT LIKE 'sqlite_%' 
      ORDER BY name
    `).all();
    
    return rows.map(r => r.name);
  }

  async query(sql, params = []) {
    if (!this.connected) await this.connect();
    
    try {
      const stmt = this.db.prepare(sql);
      const isSelect = sql.trim().toUpperCase().startsWith('SELECT');
      
      if (isSelect) {
        const rows = stmt.all(...params);
        const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
        return { columns, rows, rowCount: rows.length };
      } else {
        const result = stmt.run(...params);
        return { columns: [], rows: [], rowCount: result.changes, lastInsertRowid: result.lastInsertRowid };
      }
    } catch (err) {
      throw new DatabaseDriverError(`SQLite query failed: ${err.message}`, 'QUERY_FAILED');
    }
  }

  async close() {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
    this.connected = false;
  }
}

/**
 * PostgreSQL Driver - uses in-memory stub for testing
 */
export class PostgresDriver extends BaseDriver {
  constructor(config = {}) {
    super(config);
    this.stub = null;
  }

  async connect() {
    if (this.connected) return;
    
    this.stub = new PostgresStub();
    await this.stub.connect(this.config);
    this.connected = true;
  }

  async listTables() {
    if (!this.connected) await this.connect();
    return this.stub.listTables();
  }

  async query(sql, params = []) {
    if (!this.connected) await this.connect();
    const result = await this.stub.query(sql, params);
    return {
      columns: result.columns,
      rows: result.rows,
      rowCount: result.rowCount
    };
  }

  async close() {
    if (this.stub) {
      await this.stub.close();
      this.stub = null;
    }
    this.connected = false;
  }
}

/**
 * MySQL Driver - uses protocol stub for testing
 */
export class MySQLDriver extends BaseDriver {
  constructor(config = {}) {
    super(config);
    this.client = null;
  }

  async connect() {
    if (this.connected) return;
    
    // For testing, we use a fake server. In production, this would connect to real MySQL.
    // The stub connect() returns a client with listTables, query, close methods
    this.client = await mysqlConnect(this.config);
    this.connected = true;
  }

  async listTables() {
    if (!this.connected) await this.connect();
    return mysqlListTables(this.client);
  }

  async query(sql, params = []) {
    if (!this.connected) await this.connect();
    // MySQL stub doesn't support params in query, but we accept them for interface compatibility
    const result = await mysqlQuery(this.client, sql);
    return {
      columns: result.columns,
      rows: result.rows,
      rowCount: result.rows.length
    };
  }

  async close() {
    if (this.client) {
      await mysqlClose(this.client);
      this.client = null;
    }
    this.connected = false;
  }
}

/**
 * REST/JSON Driver - fetches data from REST APIs
 */
export class RestDriver extends BaseDriver {
  constructor(config = {}) {
    super(config);
    this.baseUrl = config.baseUrl || '';
    this.headers = config.headers || {};
  }

  async connect() {
    // Test the connection with a simple request
    if (!this.baseUrl) {
      throw new DatabaseDriverError('REST driver requires baseUrl in config', 'INVALID_CONFIG');
    }
    this.connected = true;
  }

  async listTables() {
    if (!this.connected) await this.connect();
    // For REST, "tables" are endpoints
    return this.config.endpoints || ['/api/data'];
  }

  async query(sql, params = []) {
    if (!this.connected) await this.connect();
    
    // sql is treated as endpoint path, params as query params
    const url = new URL(sql, this.baseUrl);
    if (params && typeof params === 'object') {
      Object.entries(params).forEach(([key, value]) => {
        url.searchParams.append(key, String(value));
      });
    }
    
    const response = await fetch(url.toString(), {
      headers: { 'Content-Type': 'application/json', ...this.headers }
    });
    
    if (!response.ok) {
      throw new DatabaseDriverError(`REST query failed: ${response.status} ${response.statusText}`, 'QUERY_FAILED');
    }
    
    const data = await response.json();
    const rows = Array.isArray(data) ? data : [data];
    const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
    
    return { columns, rows, rowCount: rows.length };
  }

  async close() {
    this.connected = false;
  }
}

/**
 * CSV Folder Driver - reads CSV files from a directory
 */
export class CSVDriver extends BaseDriver {
  constructor(config = {}) {
    super(config);
    this.folderPath = config.folderPath || './data/csv';
    this.files = new Map();
  }

  async connect() {
    if (this.connected) return;
    
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    
    try {
      const entries = await fs.readdir(this.folderPath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile() && entry.name.toLowerCase().endsWith('.csv')) {
          const fullPath = path.join(this.folderPath, entry.name);
          const content = await fs.readFile(fullPath, 'utf8');
          this.files.set(entry.name.replace('.csv', ''), content);
        }
      }
      this.connected = true;
    } catch (err) {
      throw new DatabaseDriverError(`Failed to read CSV folder: ${err.message}`, 'CONNECTION_FAILED');
    }
  }

  async listTables() {
    if (!this.connected) await this.connect();
    return Array.from(this.files.keys());
  }

  async query(sql, params = []) {
    if (!this.connected) await this.connect();
    
    // sql is treated as table name (filename without .csv)
    const tableName = sql.trim();
    const content = this.files.get(tableName);
    
    if (!content) {
      throw new DatabaseDriverError(`CSV table "${tableName}" not found`, 'TABLE_NOT_FOUND');
    }
    
    // Simple CSV parsing
    const lines = content.trim().split('\n');
    const headers = lines[0].split(',').map(h => h.trim());
    const rows = lines.slice(1).map(line => {
      const values = line.split(',').map(v => v.trim());
      const row = {};
      headers.forEach((h, i) => { row[h] = values[i] || ''; });
      return row;
    });
    
    return { columns: headers, rows, rowCount: rows.length };
  }

  async close() {
    this.files.clear();
    this.connected = false;
  }
}

/**
 * Driver registry - maps driver types to driver classes
 */
const DRIVER_REGISTRY = new Map([
  [DRIVER_TYPES.SQLITE, SQLiteDriver],
  [DRIVER_TYPES.POSTGRES, PostgresDriver],
  [DRIVER_TYPES.MYSQL, MySQLDriver],
  [DRIVER_TYPES.REST, RestDriver],
  [DRIVER_TYPES.CSV, CSVDriver]
]);

/**
 * Get a driver instance by type
 * @param {string} type - Driver type (sqlite, postgres, mysql, rest, csv)
 * @param {object} config - Driver configuration
 * @returns {BaseDriver} Driver instance
 */
export function getDriver(type, config = {}) {
  const DriverClass = DRIVER_REGISTRY.get(type);
  if (!DriverClass) {
    throw new DatabaseDriverError(`Unknown driver type: ${type}`, 'UNKNOWN_DRIVER');
  }
  return new DriverClass(config);
}

const DRIVER_META = {
  [DRIVER_TYPES.SQLITE]: { label: 'SQLite', description: 'Local SQLite database via node:sqlite' },
  [DRIVER_TYPES.POSTGRES]: { label: 'PostgreSQL', description: 'PostgreSQL database driver (stub)' },
  [DRIVER_TYPES.MYSQL]: { label: 'MySQL', description: 'MySQL v10 protocol driver' },
  [DRIVER_TYPES.REST]: { label: 'REST / JSON', description: 'HTTP REST/JSON endpoint source' },
  [DRIVER_TYPES.CSV]: { label: 'CSV Folder', description: 'Local folder of CSV files' },
};

/**
 * List all registered driver types
 * @returns {Array<{name: string, label: string, description: string}>}
 */
export function listDrivers() {
  return Array.from(DRIVER_REGISTRY.keys()).map((name) => ({
    name,
    label: DRIVER_META[name]?.label ?? name,
    description: DRIVER_META[name]?.description ?? '',
  }));
}

/**
 * Register a custom driver
 * @param {string} type - Driver type name
 * @param {class} DriverClass - Driver class extending BaseDriver
 */
export function registerDriver(type, DriverClass) {
  if (!(DriverClass.prototype instanceof BaseDriver) && DriverClass !== BaseDriver) {
    throw new DatabaseDriverError('Driver class must extend BaseDriver', 'INVALID_DRIVER');
  }
  DRIVER_REGISTRY.set(type, DriverClass);
}

export default {
  DRIVER_TYPES,
  BaseDriver,
  SQLiteDriver,
  PostgresDriver,
  MySQLDriver,
  RestDriver,
  CSVDriver,
  getDriver,
  listDrivers,
  registerDriver
};