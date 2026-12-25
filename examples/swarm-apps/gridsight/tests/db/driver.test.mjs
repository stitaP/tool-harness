/**
 * Tests for Database Driver Interface and PostgreSQL In-Memory Stub (US0016)
 * 
 * Tests the DatabaseDriver abstract interface and PostgresStub implementation.
 * Run with: node --test tests/db/driver.test.mjs
 */

import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseDriver, DatabaseDriverError } from '../../src/db/driver.mjs';
import { PostgresStub } from '../../src/db/postgres-stub.mjs';

describe('DatabaseDriver Interface', () => {
  let driver;

  beforeEach(() => {
    driver = new PostgresStub();
  });

  afterEach(async () => {
    if (driver.connected) {
      await driver.close();
    }
  });

  describe('connect()', () => {
    it('should connect with default config', async () => {
      await driver.connect();
      assert.equal(driver.connected, true);
      assert.ok(driver.config);
      assert.equal(driver.config.host, 'localhost');
      assert.equal(driver.config.port, 5432);
      assert.equal(driver.config.database, 'gridsight');
      assert.equal(driver.config.username, 'postgres');
    });

    it('should connect with custom config', async () => {
      const customConfig = {
        host: 'custom-host',
        port: 5433,
        database: 'testdb',
        username: 'testuser',
        password: 'secret'
      };
      await driver.connect(customConfig);
      assert.equal(driver.connected, true);
      assert.equal(driver.config.host, 'custom-host');
      assert.equal(driver.config.port, 5433);
      assert.equal(driver.config.database, 'testdb');
      assert.equal(driver.config.username, 'testuser');
      assert.equal(driver.config.password, 'secret');
    });

    it('should throw if already connected', async () => {
      await driver.connect();
      await assert.rejects(
        driver.connect(),
        (err) => err instanceof DatabaseDriverError && err.code === 'ALREADY_CONNECTED'
      );
    });
  });

  describe('listTables()', () => {
    it('should throw if not connected', async () => {
      await assert.rejects(
        driver.listTables(),
        (err) => err instanceof DatabaseDriverError && err.code === 'NOT_CONNECTED'
      );
    });

    it('should return list of default tables after connect', async () => {
      await driver.connect();
      const tables = await driver.listTables();
      assert.ok(Array.isArray(tables));
      assert.ok(tables.includes('projects'));
      assert.ok(tables.includes('spreadsheets'));
      assert.ok(tables.includes('users'));
      assert.equal(tables.length, 3);
    });

    it('should return tables in alphabetical order', async () => {
      await driver.connect();
      const tables = await driver.listTables();
      const sorted = [...tables].sort();
      assert.deepEqual(tables, sorted);
    });
  });

  describe('query() - SELECT', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should select all columns from users table', async () => {
      const result = await driver.query('SELECT * FROM users');
      assert.equal(result.rowCount, 3);
      assert.equal(result.columns.length, 6);
      assert.ok(result.columns.includes('id'));
      assert.ok(result.columns.includes('name'));
      assert.ok(result.columns.includes('email'));
      assert.ok(result.columns.includes('role'));
      assert.ok(result.columns.includes('created_at'));
      assert.ok(result.columns.includes('updated_at'));
      assert.equal(result.metadata.command, 'SELECT');
      assert.equal(result.metadata.table, 'users');
    });

    it('should select specific columns', async () => {
      const result = await driver.query('SELECT id, name FROM users');
      assert.equal(result.rowCount, 3);
      assert.equal(result.columns.length, 2);
      assert.ok(result.columns.includes('id'));
      assert.ok(result.columns.includes('name'));
      assert.ok(!result.columns.includes('email'));
    });

    it('should filter with WHERE clause using parameter', async () => {
      const result = await driver.query("SELECT * FROM users WHERE role = $1", ['admin']);
      assert.equal(result.rowCount, 1);
      assert.equal(result.rows[0].name, 'Alice');
      assert.equal(result.rows[0].role, 'admin');
    });

    it('should filter with WHERE clause using literal', async () => {
      const result = await driver.query("SELECT * FROM users WHERE role = 'user'");
      assert.equal(result.rowCount, 2);
      assert.ok(result.rows.every(r => r.role === 'user'));
    });

    it('should filter with numeric WHERE clause', async () => {
      const result = await driver.query('SELECT * FROM users WHERE id = 2');
      assert.equal(result.rowCount, 1);
      assert.equal(result.rows[0].id, 2);
      assert.equal(result.rows[0].name, 'Bob');
    });

    it('should throw for non-existent table', async () => {
      await assert.rejects(
        driver.query('SELECT * FROM nonexistent'),
        (err) => err instanceof DatabaseDriverError && err.code === 'TABLE_NOT_FOUND'
      );
    });

    it('should throw for invalid SELECT syntax', async () => {
      await assert.rejects(
        driver.query('SELECT FROM users'),
        (err) => err instanceof DatabaseDriverError && err.code === 'SYNTAX_ERROR'
      );
    });
  });

  describe('query() - INSERT', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should insert a new row with parameters', async () => {
      const result = await driver.query(
        'INSERT INTO users (name, email, role) VALUES ($1, $2, $3)',
        ['David', 'david@example.com', 'user']
      );
      assert.equal(result.rowCount, 1);
      assert.equal(result.rows[0].name, 'David');
      assert.equal(result.rows[0].email, 'david@example.com');
      assert.equal(result.rows[0].role, 'user');
      assert.ok(result.rows[0].id > 0);
      assert.ok(result.rows[0].created_at);
    });

    it('should insert with literal values', async () => {
      const result = await driver.query(
        "INSERT INTO users (name, email, role) VALUES ('Eve', 'eve@example.com', 'admin')"
      );
      assert.equal(result.rowCount, 1);
      assert.equal(result.rows[0].name, 'Eve');
      assert.equal(result.rows[0].email, 'eve@example.com');
      assert.equal(result.rows[0].role, 'admin');
    });

    it('should auto-generate ID if not provided', async () => {
      const result = await driver.query(
        'INSERT INTO users (name, email, role) VALUES ($1, $2, $3)',
        ['Frank', 'frank@example.com', 'user']
      );
      assert.ok(result.rows[0].id > 3); // Should be 4 or higher
    });

    it('should throw for non-existent table', async () => {
      await assert.rejects(
        driver.query('INSERT INTO nonexistent (name) VALUES ($1)', ['test']),
        (err) => err instanceof DatabaseDriverError && err.code === 'TABLE_NOT_FOUND'
      );
    });

    it('should throw for invalid INSERT syntax', async () => {
      await assert.rejects(
        driver.query('INSERT users (name) VALUES ($1)', ['test']),
        (err) => err instanceof DatabaseDriverError && err.code === 'SYNTAX_ERROR'
      );
    });
  });

  describe('query() - UPDATE', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should update rows with WHERE clause', async () => {
      const result = await driver.query(
        "UPDATE users SET role = $1 WHERE id = $2",
        ['moderator', 2]
      );
      assert.equal(result.rowCount, 1);
      assert.equal(result.rows[0].role, 'moderator');
      assert.equal(result.rows[0].id, 2);
    });

    it('should update multiple rows', async () => {
      const result = await driver.query(
        "UPDATE users SET role = $1 WHERE role = $2",
        ['updated', 'user']
      );
      assert.equal(result.rowCount, 2);
      assert.ok(result.rows.every(r => r.role === 'updated'));
    });

    it('should update all rows if no WHERE clause', async () => {
      const result = await driver.query(
        "UPDATE users SET role = $1",
        ['all-updated']
      );
      assert.equal(result.rowCount, 3);
      assert.ok(result.rows.every(r => r.role === 'all-updated'));
    });

    it('should update updated_at timestamp', async () => {
      const before = await driver.query('SELECT updated_at FROM users WHERE id = 1');
      const beforeTime = before.rows[0].updated_at;
      
      // Small delay to ensure timestamp changes
      await new Promise(r => setTimeout(r, 10));
      
      await driver.query("UPDATE users SET name = $1 WHERE id = 1", ['Alice Updated']);
      const after = await driver.query('SELECT updated_at FROM users WHERE id = 1');
      assert.notEqual(after.rows[0].updated_at, beforeTime);
    });

    it('should throw for non-existent table', async () => {
      await assert.rejects(
        driver.query('UPDATE nonexistent SET name = $1', ['test']),
        (err) => err instanceof DatabaseDriverError && err.code === 'TABLE_NOT_FOUND'
      );
    });
  });

  describe('query() - DELETE', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should delete rows with WHERE clause', async () => {
      const result = await driver.query("DELETE FROM users WHERE id = $1", [3]);
      assert.equal(result.rowCount, 1);
      
      const remaining = await driver.query('SELECT * FROM users');
      assert.equal(remaining.rowCount, 2);
      assert.ok(!remaining.rows.some(r => r.id === 3));
    });

    it('should delete multiple rows', async () => {
      const result = await driver.query("DELETE FROM users WHERE role = $1", ['user']);
      assert.equal(result.rowCount, 2);
      
      const remaining = await driver.query('SELECT * FROM users');
      assert.equal(remaining.rowCount, 1);
      assert.equal(remaining.rows[0].role, 'admin');
    });

    it('should delete all rows if no WHERE clause', async () => {
      const result = await driver.query('DELETE FROM users');
      assert.equal(result.rowCount, 3);
      
      const remaining = await driver.query('SELECT * FROM users');
      assert.equal(remaining.rowCount, 0);
    });

    it('should throw for non-existent table', async () => {
      await assert.rejects(
        driver.query('DELETE FROM nonexistent'),
        (err) => err instanceof DatabaseDriverError && err.code === 'TABLE_NOT_FOUND'
      );
    });
  });

  describe('query() - CREATE TABLE', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should create a new table', async () => {
      const result = await driver.query(
        'CREATE TABLE test_table (id INT, name VARCHAR(50), value INT)'
      );
      assert.equal(result.rowCount, 0);
      assert.equal(result.metadata.command, 'CREATE TABLE');
      assert.equal(result.metadata.table, 'test_table');
      
      const tables = await driver.listTables();
      assert.ok(tables.includes('test_table'));
    });

    it('should allow inserting into created table', async () => {
      await driver.query('CREATE TABLE test_table (id INT, name VARCHAR(50))');
      const result = await driver.query(
        'INSERT INTO test_table (id, name) VALUES ($1, $2)',
        [1, 'test']
      );
      assert.equal(result.rowCount, 1);
      assert.equal(result.rows[0].id, 1);
      assert.equal(result.rows[0].name, 'test');
    });

    it('should throw if table already exists', async () => {
      await driver.query('CREATE TABLE test_table (id INT)');
      await assert.rejects(
        driver.query('CREATE TABLE test_table (id INT)'),
        (err) => err instanceof DatabaseDriverError && err.code === 'TABLE_EXISTS'
      );
    });
  });

  describe('query() - DROP TABLE', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should drop an existing table', async () => {
      await driver.query('CREATE TABLE to_drop (id INT)');
      const result = await driver.query('DROP TABLE to_drop');
      assert.equal(result.rowCount, 0);
      assert.equal(result.metadata.command, 'DROP TABLE');
      assert.equal(result.metadata.table, 'to_drop');
      
      const tables = await driver.listTables();
      assert.ok(!tables.includes('to_drop'));
    });

    it('should throw if table does not exist', async () => {
      await assert.rejects(
        driver.query('DROP TABLE nonexistent'),
        (err) => err instanceof DatabaseDriverError && err.code === 'TABLE_NOT_FOUND'
      );
    });
  });

  describe('query() - Transactions', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should begin a transaction', async () => {
      const result = await driver.query('BEGIN');
      assert.equal(result.metadata.command, 'BEGIN');
      assert.equal(result.metadata.transactionDepth, 1);
    });

    it('should commit a transaction', async () => {
      await driver.query('BEGIN');
      const result = await driver.query('COMMIT');
      assert.equal(result.metadata.command, 'COMMIT');
      assert.equal(result.metadata.transactionDepth, 0);
    });

    it('should rollback a transaction', async () => {
      await driver.query('BEGIN');
      await driver.query("INSERT INTO users (name, email, role) VALUES ('Temp', 'temp@test.com', 'user')");
      await driver.query('ROLLBACK');
      
      const users = await driver.query('SELECT * FROM users WHERE email = $1', ['temp@test.com']);
      assert.equal(users.rowCount, 0);
    });

    it('should rollback nested transactions', async () => {
      await driver.query('BEGIN');
      await driver.query('BEGIN');
      await driver.query("INSERT INTO users (name, email, role) VALUES ('Temp', 'temp@test.com', 'user')");
      await driver.query('ROLLBACK');
      
      const users = await driver.query('SELECT * FROM users WHERE email = $1', ['temp@test.com']);
      assert.equal(users.rowCount, 0);
    });

    it('should throw if commit without transaction', async () => {
      await assert.rejects(
        driver.query('COMMIT'),
        (err) => err instanceof DatabaseDriverError && err.code === 'NO_TRANSACTION'
      );
    });

    it('should throw if rollback without transaction', async () => {
      await assert.rejects(
        driver.query('ROLLBACK'),
        (err) => err instanceof DatabaseDriverError && err.code === 'NO_TRANSACTION'
      );
    });
  });

  describe('close()', () => {
    it('should close connection', async () => {
      await driver.connect();
      assert.equal(driver.connected, true);
      
      await driver.close();
      assert.equal(driver.connected, false);
      assert.equal(driver.config, null);
    });

    it('should be no-op if already closed', async () => {
      await driver.connect();
      await driver.close();
      await driver.close(); // Should not throw
      assert.equal(driver.connected, false);
    });

    it('should clear all tables on close', async () => {
      await driver.connect();
      await driver.query('CREATE TABLE temp_table (id INT)');
      await driver.close();
      
      await driver.connect();
      const tables = await driver.listTables();
      assert.ok(!tables.includes('temp_table'));
    });
  });

  describe('reset()', () => {
    it('should reset to initial state', async () => {
      await driver.connect();
      await driver.query("INSERT INTO users (name, email, role) VALUES ('New', 'new@test.com', 'user')");
      await driver.query('CREATE TABLE new_table (id INT)');
      
      await driver.reset();
      
      const users = await driver.query('SELECT * FROM users');
      assert.equal(users.rowCount, 3); // Back to default 3 users
      
      const tables = await driver.listTables();
      assert.ok(!tables.includes('new_table'));
      assert.equal(tables.length, 3);
    });
  });

  describe('getTable()', () => {
    beforeEach(async () => {
      await driver.connect();
    });

    it('should return table info', () => {
      const table = driver.getTable('users');
      assert.ok(table);
      assert.equal(table.name, 'users');
      assert.ok(Array.isArray(table.columns));
      assert.ok(Array.isArray(table.rows));
      assert.equal(table.rows.length, 3);
    });

    it('should return undefined for non-existent table', () => {
      const table = driver.getTable('nonexistent');
      assert.equal(table, undefined);
    });

    it('should be case-insensitive', () => {
      const table1 = driver.getTable('USERS');
      const table2 = driver.getTable('Users');
      const table3 = driver.getTable('users');
      assert.equal(table1, table2);
      assert.equal(table2, table3);
    });
  });
});

describe('DatabaseDriverError', () => {
  it('should create error with message and code', () => {
    const error = new DatabaseDriverError('Test error', 'TEST_CODE');
    assert.equal(error.message, 'Test error');
    assert.equal(error.code, 'TEST_CODE');
    assert.ok(error instanceof Error);
  });

  it('should have default code if not provided', () => {
    const error = new DatabaseDriverError('Test error');
    assert.equal(error.code, 'DATABASE_ERROR');
  });
});

describe('PostgresStub - Integration Scenarios', () => {
  let driver;

  beforeEach(async () => {
    driver = new PostgresStub();
    await driver.connect();
  });

  afterEach(async () => {
    await driver.close();
  });

  it('should handle full CRUD cycle', async () => {
    // Create
    const createResult = await driver.query(
      'INSERT INTO users (name, email, role) VALUES ($1, $2, $3)',
      ['Integration Test', 'integration@test.com', 'tester']
    );
    assert.equal(createResult.rowCount, 1);
    const newId = createResult.rows[0].id;

    // Read
    const readResult = await driver.query('SELECT * FROM users WHERE id = $1', [newId]);
    assert.equal(readResult.rowCount, 1);
    assert.equal(readResult.rows[0].name, 'Integration Test');

    // Update
    const updateResult = await driver.query(
      'UPDATE users SET role = $1 WHERE id = $2',
      ['senior_tester', newId]
    );
    assert.equal(updateResult.rowCount, 1);
    assert.equal(updateResult.rows[0].role, 'senior_tester');

    // Delete
    const deleteResult = await driver.query('DELETE FROM users WHERE id = $1', [newId]);
    assert.equal(deleteResult.rowCount, 1);

    // Verify deleted
    const verifyResult = await driver.query('SELECT * FROM users WHERE id = $1', [newId]);
    assert.equal(verifyResult.rowCount, 0);
  });

  it('should handle joins-like queries across tables', async () => {
    // Get projects with owner names (simulated join)
    const projects = await driver.query('SELECT * FROM projects');
    const users = await driver.query('SELECT * FROM users');
    
    const projectsWithOwners = projects.rows.map(project => {
      const owner = users.rows.find(u => u.id === project.owner_id);
      return { ...project, owner_name: owner ? owner.name : 'Unknown' };
    });
    
    assert.equal(projectsWithOwners.length, 2);
    assert.equal(projectsWithOwners[0].owner_name, 'Alice');
    assert.equal(projectsWithOwners[1].owner_name, 'Alice');
  });

  it('should handle concurrent-like operations', async () => {
    // Simulate multiple operations
    const promises = [
      driver.query("INSERT INTO users (name, email, role) VALUES ('User1', 'u1@test.com', 'user')"),
      driver.query("INSERT INTO users (name, email, role) VALUES ('User2', 'u2@test.com', 'user')"),
      driver.query("INSERT INTO users (name, email, role) VALUES ('User3', 'u3@test.com', 'user')")
    ];
    
    const results = await Promise.all(promises);
    assert.equal(results.length, 3);
    assert.ok(results.every(r => r.rowCount === 1));
    
    const allUsers = await driver.query('SELECT * FROM users');
    assert.equal(allUsers.rowCount, 6); // 3 default + 3 new
  });
});