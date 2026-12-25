/**
 * Database Driver Interface (US0016)
 * 
 * Defines a common interface for database drivers with connect, listTables, query, and close methods.
 * This allows the database connection feature to be tested without a real PostgreSQL server
 * or wire protocol complexity.
 */

export class DatabaseDriverError extends Error {
  constructor(message, code = 'DATABASE_ERROR') {
    super(message);
    this.name = 'DatabaseDriverError';
    this.code = code;
  }
}

/**
 * Base interface for all database drivers.
 * Implementations must provide: connect, listTables, query, close
 */
export class DatabaseDriver {
  /**
   * Establish a connection to the database.
   * @param {object} config - Connection configuration
   * @returns {Promise<void>}
   */
  async connect(config) {
    throw new DatabaseDriverError('connect() must be implemented by subclass', 'NOT_IMPLEMENTED');
  }

  /**
   * List all tables in the database.
   * @returns {Promise<string[]>} Array of table names
   */
  async listTables() {
    throw new DatabaseDriverError('listTables() must be implemented by subclass', 'NOT_IMPLEMENTED');
  }

  /**
   * Execute a SQL query.
   * @param {string} sql - SQL query string
   * @param {any[]} params - Query parameters
   * @returns {Promise<object>} Query result with rows and metadata
   */
  async query(sql, params = []) {
    throw new DatabaseDriverError('query() must be implemented by subclass', 'NOT_IMPLEMENTED');
  }

  /**
   * Close the database connection.
   * @returns {Promise<void>}
   */
  async close() {
    throw new DatabaseDriverError('close() must be implemented by subclass', 'NOT_IMPLEMENTED');
  }
}

/**
 * Result of a query execution.
 * @typedef {object} QueryResult
 * @property {any[]} rows - Array of result rows
 * @property {number} rowCount - Number of rows returned/affected
 * @property {string[]} columns - Column names (for SELECT queries)
 * @property {object} [metadata] - Additional driver-specific metadata
 */

export default DatabaseDriver;