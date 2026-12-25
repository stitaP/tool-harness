/**
 * PostgreSQL In-Memory Stub (US0016)
 * 
 * An in-memory implementation of the DatabaseDriver interface for PostgreSQL.
 * Allows testing database features without a real PostgreSQL server or wire protocol complexity.
 * 
 * This stub simulates PostgreSQL behavior using JavaScript Maps and Arrays.
 */

import { DatabaseDriver, DatabaseDriverError } from './driver.mjs';

/**
 * In-memory table representation
 * @typedef {object} Table
 * @property {string} name - Table name
 * @property {string[]} columns - Column names
 * @property {object[]} rows - Table data
 * @property {Map<string, number>} indexes - Column name to index mapping
 */

export class PostgresStub extends DatabaseDriver {
  constructor() {
    super();
    this.connected = false;
    this.config = null;
    /** @type {Map<string, Table>} */
    this.tables = new Map();
    this.transactionDepth = 0;
    this.transactionTables = new Map(); // Track changes during transaction
  }

  /**
   * Connect to the in-memory database (simulated).
   * @param {object} config - Connection configuration (host, port, database, username, password)
   * @returns {Promise<void>}
   */
  async connect(config = {}) {
    if (this.connected) {
      throw new DatabaseDriverError('Already connected', 'ALREADY_CONNECTED');
    }

    this.config = {
      host: config.host || 'localhost',
      port: config.port || 5432,
      database: config.database || 'gridsight',
      username: config.username || 'postgres',
      password: config.password || '',
      ...config
    };

    // Initialize with some default tables for testing
    this._initializeDefaultTables();
    
    this.connected = true;
  }

  /**
   * Initialize default tables for testing.
   * @private
   */
  _initializeDefaultTables() {
    // Users table
    this.tables.set('users', {
      name: 'users',
      columns: ['id', 'name', 'email', 'role', 'created_at', 'updated_at'],
      rows: [
        { id: 1, name: 'Alice', email: 'alice@example.com', role: 'admin', created_at: '2024-01-15T10:00:00Z', updated_at: '2024-01-15T10:00:00Z' },
        { id: 2, name: 'Bob', email: 'bob@example.com', role: 'user', created_at: '2024-01-16T10:00:00Z', updated_at: '2024-01-16T10:00:00Z' },
        { id: 3, name: 'Charlie', email: 'charlie@example.com', role: 'user', created_at: '2024-01-17T10:00:00Z', updated_at: '2024-01-17T10:00:00Z' }
      ],
      indexes: new Map([['id', 0], ['name', 1], ['email', 2], ['role', 3], ['created_at', 4], ['updated_at', 5]])
    });

    // Projects table
    this.tables.set('projects', {
      name: 'projects',
      columns: ['id', 'name', 'description', 'owner_id', 'created_at'],
      rows: [
        { id: 1, name: 'GridSight', description: 'Spreadsheet dashboard', owner_id: 1, created_at: '2024-01-15T10:00:00Z' },
        { id: 2, name: 'DataViz', description: 'Visualization tool', owner_id: 1, created_at: '2024-01-16T10:00:00Z' }
      ],
      indexes: new Map([['id', 0], ['name', 1], ['description', 2], ['owner_id', 3], ['created_at', 4]])
    });

    // Spreadsheets table
    this.tables.set('spreadsheets', {
      name: 'spreadsheets',
      columns: ['id', 'project_id', 'name', 'data', 'created_at', 'updated_at'],
      rows: [
        { id: 1, project_id: 1, name: 'Q1 Budget', data: { sheets: ['Revenue', 'Expenses'] }, created_at: '2024-01-15T10:00:00Z', updated_at: '2024-01-20T10:00:00Z' },
        { id: 2, project_id: 1, name: 'Sales Data', data: { sheets: ['Jan', 'Feb', 'Mar'] }, created_at: '2024-01-16T10:00:00Z', updated_at: '2024-01-21T10:00:00Z' }
      ],
      indexes: new Map([['id', 0], ['project_id', 1], ['name', 2], ['data', 3], ['created_at', 4], ['updated_at', 5]])
    });
  }

  /**
   * List all tables in the database.
   * @returns {Promise<string[]>} Array of table names
   */
  async listTables() {
    this._checkConnected();
    return Array.from(this.tables.keys()).sort();
  }

  /**
   * Execute a SQL query (simulated).
   * Supports basic SELECT, INSERT, UPDATE, DELETE, CREATE TABLE, DROP TABLE.
   * @param {string} sql - SQL query string
   * @param {any[]} params - Query parameters
   * @returns {Promise<object>} Query result with rows, rowCount, columns
   */
  async query(sql, params = []) {
    this._checkConnected();
    
    const trimmed = sql.trim().toUpperCase();
    
    if (trimmed.startsWith('SELECT')) {
      return this._executeSelect(sql, params);
    } else if (trimmed.startsWith('INSERT')) {
      return this._executeInsert(sql, params);
    } else if (trimmed.startsWith('UPDATE')) {
      return this._executeUpdate(sql, params);
    } else if (trimmed.startsWith('DELETE')) {
      return this._executeDelete(sql, params);
    } else if (trimmed.startsWith('CREATE TABLE')) {
      return this._executeCreateTable(sql);
    } else if (trimmed.startsWith('DROP TABLE')) {
      return this._executeDropTable(sql);
    } else if (trimmed.startsWith('BEGIN') || trimmed.startsWith('START TRANSACTION')) {
      return this._beginTransaction();
    } else if (trimmed.startsWith('COMMIT')) {
      return this._commitTransaction();
    } else if (trimmed.startsWith('ROLLBACK')) {
      return this._rollbackTransaction();
    } else {
      throw new DatabaseDriverError(`Unsupported SQL command: ${sql}`, 'UNSUPPORTED_COMMAND');
    }
  }

  /**
   * Check if connected, throw if not.
   * @private
   */
  _checkConnected() {
    if (!this.connected) {
      throw new DatabaseDriverError('Not connected to database', 'NOT_CONNECTED');
    }
  }

  /**
   * Execute SELECT query.
   * @private
   */
  _executeSelect(sql, params) {
    // Support literal SELECT without FROM (e.g., SELECT 1 as x, 2 as y)
    const noFrom = sql.match(/^\s*SELECT\s+(.+?)\s*;?\s*$/i);
    if (noFrom && !/\bFROM\b/i.test(sql)) {
      const exprs = noFrom[1].split(',').map((s) => s.trim());
      const columns = [];
      const row = {};
      exprs.forEach((expr, idx) => {
        const aliasMatch = expr.match(/^(.+?)\s+AS\s+([A-Za-z_]\w*)$/i);
        const rawVal = (aliasMatch ? aliasMatch[1] : expr).trim();
        const col = aliasMatch ? aliasMatch[2] : `col_${idx + 1}`;
        columns.push(col);
        if (/^-?\d+(\.\d+)?$/.test(rawVal)) row[col] = Number(rawVal);
        else if (/^'.*'$/.test(rawVal)) row[col] = rawVal.slice(1, -1);
        else if (/^true$/i.test(rawVal)) row[col] = true;
        else if (/^false$/i.test(rawVal)) row[col] = false;
        else if (/^null$/i.test(rawVal)) row[col] = null;
        else row[col] = rawVal;
      });
      return { columns, rows: [row], rowCount: 1 };
    }
    // Simple parser for SELECT * FROM table WHERE conditions
    const match = sql.match(/SELECT\s+(.+?)\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+))?/i);
    if (!match) {
      throw new DatabaseDriverError(`Invalid SELECT syntax: ${sql}`, 'SYNTAX_ERROR');
    }

    const [, columnsStr, tableName, whereClause] = match;
    const table = this.tables.get(tableName.toLowerCase());
    
    if (!table) {
      throw new DatabaseDriverError(`Table "${tableName}" does not exist`, 'TABLE_NOT_FOUND');
    }

    let rows = [...table.rows];
    const columns = columnsStr.trim() === '*' ? table.columns : columnsStr.split(',').map(c => c.trim());

    // Apply WHERE clause (simplified - only supports = and AND)
    if (whereClause) {
      rows = this._filterRows(rows, table, whereClause, params);
    }

    // Select only requested columns
    if (columnsStr.trim() !== '*') {
      rows = rows.map(row => {
        const selected = {};
        for (const col of columns) {
          selected[col] = row[col];
        }
        return selected;
      });
    }

    return {
      rows,
      rowCount: rows.length,
      columns: columnsStr.trim() === '*' ? table.columns : columns,
      metadata: { command: 'SELECT', table: tableName }
    };
  }

  /**
   * Filter rows based on WHERE clause.
   * @private
   */
  _filterRows(rows, table, whereClause, params) {
    // Simple WHERE parser: supports col = $1 AND col = $2 etc.
    let paramIndex = 0;
    const conditions = whereClause.split('AND').map(c => c.trim());
    
    return rows.filter(row => {
      return conditions.every(condition => {
        // Match: column = $N or column = 'value'
        const eqMatch = condition.match(/(\w+)\s*=\s*\$(\d+)/);
        if (eqMatch) {
          const [, col, paramNum] = eqMatch;
          const paramValue = params[parseInt(paramNum) - 1];
          return row[col] === paramValue;
        }
        
        // Match: column = 'literal'
        const literalMatch = condition.match(/(\w+)\s*=\s*'([^']*)'/);
        if (literalMatch) {
          const [, col, value] = literalMatch;
          return row[col] === value;
        }
        
        // Match: column = number
        const numMatch = condition.match(/(\w+)\s*=\s*(\d+)/);
        if (numMatch) {
          const [, col, value] = numMatch;
          return row[col] === parseInt(value, 10);
        }
        
        return true;
      });
    });
  }

  /**
   * Execute INSERT query.
   * @private
   */
  _executeInsert(sql, params) {
    // INSERT INTO table (col1, col2) VALUES ($1, $2)
    const match = sql.match(/INSERT\s+INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
    if (!match) {
      throw new DatabaseDriverError(`Invalid INSERT syntax: ${sql}`, 'SYNTAX_ERROR');
    }

    const [, tableName, columnsStr, valuesStr] = match;
    const table = this.tables.get(tableName.toLowerCase());
    
    if (!table) {
      throw new DatabaseDriverError(`Table "${tableName}" does not exist`, 'TABLE_NOT_FOUND');
    }

    const columns = columnsStr.split(',').map(c => c.trim());
    const valuePlaceholders = valuesStr.split(',').map(v => v.trim());
    
    // Build row object
    const row = {};
    for (let i = 0; i < columns.length; i++) {
      const placeholder = valuePlaceholders[i];
      // Handle $N parameters
      const paramMatch = placeholder.match(/^\$(\d+)$/);
      if (paramMatch) {
        row[columns[i]] = params[parseInt(paramMatch[1]) - 1];
      } else if (placeholder.startsWith("'") && placeholder.endsWith("'")) {
        row[columns[i]] = placeholder.slice(1, -1);
      } else if (!isNaN(placeholder)) {
        row[columns[i]] = parseInt(placeholder, 10);
      } else {
        row[columns[i]] = placeholder;
      }
    }

    // Auto-generate ID if not provided and table has id column
    if (!row.id && table.columns.includes('id')) {
      const maxId = Math.max(0, ...table.rows.map(r => r.id || 0));
      row.id = maxId + 1;
    }

    // Add timestamps if columns exist
    if (table.columns.includes('created_at') && !row.created_at) {
      row.created_at = new Date().toISOString();
    }
    if (table.columns.includes('updated_at') && !row.updated_at) {
      row.updated_at = new Date().toISOString();
    }

    // Ensure all columns have values
    for (const col of table.columns) {
      if (!(col in row)) {
        row[col] = null;
      }
    }

    table.rows.push(row);
    
    return {
      rows: [row],
      rowCount: 1,
      columns: table.columns,
      metadata: { command: 'INSERT', table: tableName }
    };
  }

  /**
   * Execute UPDATE query.
   * @private
   */
  _executeUpdate(sql, params) {
    // UPDATE table SET col1 = $1, col2 = $2 WHERE condition
    const match = sql.match(/UPDATE\s+(\w+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i);
    if (!match) {
      throw new DatabaseDriverError(`Invalid UPDATE syntax: ${sql}`, 'SYNTAX_ERROR');
    }

    const [, tableName, setClause, whereClause] = match;
    const table = this.tables.get(tableName.toLowerCase());
    
    if (!table) {
      throw new DatabaseDriverError(`Table "${tableName}" does not exist`, 'TABLE_NOT_FOUND');
    }

    // Parse SET clause
    const setParts = setClause.split(',').map(s => s.trim());
    const updates = {};
    let paramIndex = 0;
    
    for (const part of setParts) {
      const eqMatch = part.match(/(\w+)\s*=\s*\$(\d+)/);
      if (eqMatch) {
        const [, col, paramNum] = eqMatch;
        updates[col] = params[parseInt(paramNum) - 1];
      } else {
        const literalMatch = part.match(/(\w+)\s*=\s*'([^']*)'/);
        if (literalMatch) {
          const [, col, value] = literalMatch;
          updates[col] = value;
        } else {
          const numMatch = part.match(/(\w+)\s*=\s*(\d+)/);
          if (numMatch) {
            const [, col, value] = numMatch;
            updates[col] = parseInt(value, 10);
          }
        }
      }
    }

    // Filter rows to update
    let rowsToUpdate = table.rows;
    if (whereClause) {
      rowsToUpdate = this._filterRows(table.rows, table, whereClause, params);
    }

    // Apply updates
    for (const row of rowsToUpdate) {
      Object.assign(row, updates);
      if (table.columns.includes('updated_at')) {
        row.updated_at = new Date().toISOString();
      }
    }

    return {
      rows: rowsToUpdate,
      rowCount: rowsToUpdate.length,
      columns: table.columns,
      metadata: { command: 'UPDATE', table: tableName }
    };
  }

  /**
   * Execute DELETE query.
   * @private
   */
  _executeDelete(sql, params) {
    // DELETE FROM table WHERE condition
    const match = sql.match(/DELETE\s+FROM\s+(\w+)(?:\s+WHERE\s+(.+))?$/i);
    if (!match) {
      throw new DatabaseDriverError(`Invalid DELETE syntax: ${sql}`, 'SYNTAX_ERROR');
    }

    const [, tableName, whereClause] = match;
    const table = this.tables.get(tableName.toLowerCase());
    
    if (!table) {
      throw new DatabaseDriverError(`Table "${tableName}" does not exist`, 'TABLE_NOT_FOUND');
    }

    let rowsToDelete = table.rows;
    if (whereClause) {
      rowsToDelete = this._filterRows(table.rows, table, whereClause, params);
    }

    const deletedCount = rowsToDelete.length;
    table.rows = table.rows.filter(row => !rowsToDelete.includes(row));

    return {
      rows: [],
      rowCount: deletedCount,
      columns: [],
      metadata: { command: 'DELETE', table: tableName }
    };
  }

  /**
   * Execute CREATE TABLE query.
   * @private
   */
  _executeCreateTable(sql) {
    // CREATE TABLE name (col1 type, col2 type, ...)
    const match = sql.match(/CREATE\s+TABLE\s+(\w+)\s*\(([^)]+)\)/i);
    if (!match) {
      throw new DatabaseDriverError(`Invalid CREATE TABLE syntax: ${sql}`, 'SYNTAX_ERROR');
    }

    const [, tableName, columnsStr] = match;
    const tableNameLower = tableName.toLowerCase();
    
    if (this.tables.has(tableNameLower)) {
      throw new DatabaseDriverError(`Table "${tableName}" already exists`, 'TABLE_EXISTS');
    }

    const columns = columnsStr.split(',').map(c => c.trim().split(/\s+/)[0]); // Get column name only
    
    this.tables.set(tableNameLower, {
      name: tableNameLower,
      columns,
      rows: [],
      indexes: new Map(columns.map((col, i) => [col, i]))
    });

    return {
      rows: [],
      rowCount: 0,
      columns: [],
      metadata: { command: 'CREATE TABLE', table: tableName }
    };
  }

  /**
   * Execute DROP TABLE query.
   * @private
   */
  _executeDropTable(sql) {
    // DROP TABLE name
    const match = sql.match(/DROP\s+TABLE\s+(\w+)/i);
    if (!match) {
      throw new DatabaseDriverError(`Invalid DROP TABLE syntax: ${sql}`, 'SYNTAX_ERROR');
    }

    const [, tableName] = match;
    const tableNameLower = tableName.toLowerCase();
    
    if (!this.tables.has(tableNameLower)) {
      throw new DatabaseDriverError(`Table "${tableName}" does not exist`, 'TABLE_NOT_FOUND');
    }

    this.tables.delete(tableNameLower);

    return {
      rows: [],
      rowCount: 0,
      columns: [],
      metadata: { command: 'DROP TABLE', table: tableName }
    };
  }

  /**
   * Begin a transaction.
   * @private
   */
  _beginTransaction() {
    this.transactionDepth++;
    if (this.transactionDepth === 1) {
      // Snapshot current state for rollback
      this.transactionTables = new Map();
      for (const [name, table] of this.tables) {
        this.transactionTables.set(name, {
          name: table.name,
          columns: [...table.columns],
          rows: table.rows.map(row => ({ ...row })),
          indexes: new Map(table.indexes)
        });
      }
    }
    return {
      rows: [],
      rowCount: 0,
      columns: [],
      metadata: { command: 'BEGIN', transactionDepth: this.transactionDepth }
    };
  }

  /**
   * Commit a transaction.
   * @private
   */
  _commitTransaction() {
    if (this.transactionDepth === 0) {
      throw new DatabaseDriverError('No transaction to commit', 'NO_TRANSACTION');
    }
    this.transactionDepth--;
    if (this.transactionDepth === 0) {
      this.transactionTables.clear();
    }
    return {
      rows: [],
      rowCount: 0,
      columns: [],
      metadata: { command: 'COMMIT', transactionDepth: this.transactionDepth }
    };
  }

  /**
   * Rollback a transaction.
   * @private
   */
  _rollbackTransaction() {
    if (this.transactionDepth === 0) {
      throw new DatabaseDriverError('No transaction to rollback', 'NO_TRANSACTION');
    }
    // Rollback all the way to depth 0 (standard behavior for nested transactions)
    if (this.transactionDepth > 0) {
      // Restore from snapshot - create new Map from snapshot to avoid reference issues
      this.tables = new Map();
      for (const [name, table] of this.transactionTables) {
        this.tables.set(name, {
          name: table.name,
          columns: [...table.columns],
          rows: table.rows.map(row => ({ ...row })),
          indexes: new Map(table.indexes)
        });
      }
      this.transactionTables.clear();
      this.transactionDepth = 0;
    }
    return {
      rows: [],
      rowCount: 0,
      columns: [],
      metadata: { command: 'ROLLBACK', transactionDepth: this.transactionDepth }
    };
  }

  /**
   * Close the database connection.
   * @returns {Promise<void>}
   */
  async close() {
    if (!this.connected) {
      return; // Already closed, no-op
    }
    this.connected = false;
    this.config = null;
    this.tables.clear();
    this.transactionDepth = 0;
    this.transactionTables.clear();
  }

  /**
   * Get table info (for testing/debugging).
   * @param {string} tableName - Table name
   * @returns {Table|undefined}
   */
  getTable(tableName) {
    return this.tables.get(tableName.toLowerCase());
  }

  /**
   * Reset to initial state (for testing).
   * @returns {Promise<void>}
   */
  async reset() {
    this.tables.clear();
    this._initializeDefaultTables();
  }
}

export default PostgresStub;