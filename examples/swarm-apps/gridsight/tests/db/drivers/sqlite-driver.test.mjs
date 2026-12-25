import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { SQLiteDriver } from '../../../src/db/drivers/sqlite-driver.mjs';
import { DatabaseDriverError } from '../../../src/db/drivers/index.mjs';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('SQLiteDriver', () => {
  let tempDir;
  let dbPath;

  before(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'gridsight-sqlite-test-'));
    dbPath = join(tempDir, 'test.db');
  });

  after(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  describe('connect()', () => {
    test('connects to an in-memory database', async () => {
      const driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      assert.strictEqual(driver.isConnected(), true);
      await driver.close();
      assert.strictEqual(driver.isConnected(), false);
    });

    test('connects to a file database', async () => {
      const driver = new SQLiteDriver();
      await driver.connect({ path: dbPath });
      assert.strictEqual(driver.isConnected(), true);
      await driver.close();
      assert.strictEqual(driver.isConnected(), false);
    });

    test('connects to a file database with create option', async () => {
      const newDbPath = join(tempDir, 'new-test.db');
      const driver = new SQLiteDriver();
      await driver.connect({ path: newDbPath, create: true });
      assert.strictEqual(driver.isConnected(), true);
      await driver.close();
    });

    test('throws on invalid path', async () => {
      const driver = new SQLiteDriver();
      await assert.rejects(
        driver.connect({ path: '/invalid/path/that/does/not/exist/test.db' }),
        (err) => err instanceof DatabaseDriverError && err.code === 'CONNECTION_FAILED'
      );
    });
  });

  describe('listTables()', () => {
    let driver;

    beforeEach(async () => {
      driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      // Create test tables
      await driver.query(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT UNIQUE
        )
      `);
      await driver.query(`
        CREATE TABLE workbooks (
          id INTEGER PRIMARY KEY,
          title TEXT NOT NULL,
          user_id INTEGER,
          FOREIGN KEY (user_id) REFERENCES users(id)
        )
      `);
    });

    afterEach(async () => {
      await driver.close();
    });

    test('returns list of table names', async () => {
      const tables = await driver.listTables();
      assert.ok(Array.isArray(tables));
      assert.ok(tables.includes('users'));
      assert.ok(tables.includes('workbooks'));
    });

    test('excludes sqlite_ system tables', async () => {
      const tables = await driver.listTables();
      const hasSqliteTable = tables.some((t) => t.startsWith('sqlite_'));
      assert.strictEqual(hasSqliteTable, false);
    });

    test('returns tables in alphabetical order', async () => {
      const tables = await driver.listTables();
      const sorted = [...tables].sort();
      assert.deepStrictEqual(tables, sorted);
    });

    test('throws when not connected', async () => {
      await driver.close();
      await assert.rejects(
        driver.listTables(),
        (err) => err instanceof DatabaseDriverError && err.code === 'NOT_CONNECTED'
      );
    });
  });

  describe('query()', () => {
    let driver;

    beforeEach(async () => {
      driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      await driver.query(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          email TEXT,
          age INTEGER,
          active BOOLEAN DEFAULT 1
        )
      `);
      await driver.query(
        'INSERT INTO users (name, email, age, active) VALUES (?, ?, ?, ?)',
        ['Alice', 'alice@example.com', 30, 1]
      );
      await driver.query(
        'INSERT INTO users (name, email, age, active) VALUES (?, ?, ?, ?)',
        ['Bob', 'bob@example.com', 25, 0]
      );
      await driver.query(
        'INSERT INTO users (name, email, age, active) VALUES (?, ?, ?, ?)',
        ['Charlie', 'charlie@example.com', 35, 1]
      );
    });

    afterEach(async () => {
      await driver.close();
    });

    test('executes SELECT query and returns typed rows', async () => {
      const result = await driver.query('SELECT * FROM users');
      assert.ok(result.columns);
      assert.ok(result.rows);
      assert.strictEqual(result.rowCount, 3);
      assert.strictEqual(result.columns.length, 5);
      assert.ok(result.columns.includes('id'));
      assert.ok(result.columns.includes('name'));
      assert.ok(result.columns.includes('email'));
      assert.ok(result.columns.includes('age'));
      assert.ok(result.columns.includes('active'));

      // Check row types
      const row = result.rows[0];
      assert.strictEqual(typeof row.id, 'number');
      assert.strictEqual(typeof row.name, 'string');
      assert.strictEqual(typeof row.email, 'string');
      assert.strictEqual(typeof row.age, 'number');
      // Boolean comes as 0/1 from SQLite
      assert.ok(row.active === 1 || row.active === 0);
    });

    test('executes SELECT with WHERE clause and parameters', async () => {
      const result = await driver.query('SELECT * FROM users WHERE age > ?', [28]);
      assert.strictEqual(result.rowCount, 2);
      assert.ok(result.rows.every((r) => r.age > 28));
    });

    test('executes SELECT with multiple parameters', async () => {
      const result = await driver.query(
        'SELECT * FROM users WHERE age > ? AND active = ?',
        [25, 1]
      );
      assert.strictEqual(result.rowCount, 2);
      assert.ok(result.rows.every((r) => r.age > 25 && r.active === 1));
    });

    test('executes INSERT and returns lastInsertRowid', async () => {
      const result = await driver.query(
        'INSERT INTO users (name, email, age) VALUES (?, ?, ?)',
        ['David', 'david@example.com', 28]
      );
      assert.strictEqual(result.rowCount, 1);
      assert.ok(typeof result.lastInsertRowid === 'number');
      assert.ok(result.lastInsertRowid > 0);
    });

    test('executes UPDATE and returns changes count', async () => {
      const result = await driver.query(
        'UPDATE users SET active = ? WHERE age < ?',
        [0, 30]
      );
      assert.strictEqual(result.rowCount, 1); // Only Bob (age 25)
    });

    test('executes DELETE and returns changes count', async () => {
      const result = await driver.query('DELETE FROM users WHERE age > ?', [33]);
      assert.strictEqual(result.rowCount, 1); // Only Charlie (age 35)
    });

    test('prevents SQL injection with parameterized queries', async () => {
      // Attempt SQL injection via parameter
      const maliciousInput = "'; DROP TABLE users; --";
      const result = await driver.query(
        'SELECT * FROM users WHERE name = ?',
        [maliciousInput]
      );
      // Should return empty result, not execute the injection
      assert.strictEqual(result.rowCount, 0);

      // Verify table still exists
      const tables = await driver.listTables();
      assert.ok(tables.includes('users'));
    });

    test('handles NULL values correctly', async () => {
      await driver.query(
        'INSERT INTO users (name, email, age) VALUES (?, ?, ?)',
        ['Eve', null, null]
      );
      const result = await driver.query('SELECT * FROM users WHERE name = ?', ['Eve']);
      assert.strictEqual(result.rowCount, 1);
      assert.strictEqual(result.rows[0].email, null);
      assert.strictEqual(result.rows[0].age, null);
    });

    test('throws on invalid SQL', async () => {
      await assert.rejects(
        driver.query('INVALID SQL STATEMENT'),
        (err) => err instanceof DatabaseDriverError && err.code === 'QUERY_FAILED'
      );
    });

    test('throws when not connected', async () => {
      await driver.close();
      await assert.rejects(
        driver.query('SELECT 1'),
        (err) => err instanceof DatabaseDriverError && err.code === 'NOT_CONNECTED'
      );
    });
  });

  describe('queryAll() and queryOne()', () => {
    let driver;

    beforeEach(async () => {
      driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      await driver.query('CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT)');
      await driver.query('INSERT INTO test (value) VALUES (?)', ['a']);
      await driver.query('INSERT INTO test (value) VALUES (?)', ['b']);
    });

    afterEach(async () => {
      await driver.close();
    });

    test('queryAll returns array of rows', async () => {
      const rows = await driver.queryAll('SELECT * FROM test ORDER BY id');
      assert.strictEqual(rows.length, 2);
      assert.strictEqual(rows[0].value, 'a');
      assert.strictEqual(rows[1].value, 'b');
    });

    test('queryOne returns first row', async () => {
      const row = await driver.queryOne('SELECT * FROM test ORDER BY id');
      assert.ok(row);
      assert.strictEqual(row.value, 'a');
    });

    test('queryOne returns null for empty result', async () => {
      const row = await driver.queryOne('SELECT * FROM test WHERE id = 999');
      assert.strictEqual(row, null);
    });
  });

  describe('transactions', () => {
    let driver;

    beforeEach(async () => {
      driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      await driver.query('CREATE TABLE accounts (id INTEGER PRIMARY KEY, balance INTEGER)');
      await driver.query('INSERT INTO accounts (id, balance) VALUES (1, 100)');
      await driver.query('INSERT INTO accounts (id, balance) VALUES (2, 200)');
    });

    afterEach(async () => {
      await driver.close();
    });

    test('transaction() commits on success', async () => {
      await driver.transaction(async (tx) => {
        await tx.query('UPDATE accounts SET balance = balance - 50 WHERE id = 1');
        await tx.query('UPDATE accounts SET balance = balance + 50 WHERE id = 2');
      });

      const account1 = await driver.queryOne('SELECT balance FROM accounts WHERE id = 1');
      const account2 = await driver.queryOne('SELECT balance FROM accounts WHERE id = 2');
      assert.strictEqual(account1.balance, 50);
      assert.strictEqual(account2.balance, 250);
    });

    test('transaction() rolls back on error', async () => {
      await assert.rejects(
        driver.transaction(async (tx) => {
          await tx.query('UPDATE accounts SET balance = balance - 50 WHERE id = 1');
          throw new Error('Intentional error');
        })
      );

      const account1 = await driver.queryOne('SELECT balance FROM accounts WHERE id = 1');
      const account2 = await driver.queryOne('SELECT balance FROM accounts WHERE id = 2');
      assert.strictEqual(account1.balance, 100); // Unchanged
      assert.strictEqual(account2.balance, 200); // Unchanged
    });

    test('manual beginTransaction/commitTransaction/rollbackTransaction', async () => {
      await driver.beginTransaction();
      await driver.query('UPDATE accounts SET balance = balance - 30 WHERE id = 1');
      await driver.commitTransaction();

      let account1 = await driver.queryOne('SELECT balance FROM accounts WHERE id = 1');
      assert.strictEqual(account1.balance, 70);

      await driver.beginTransaction();
      await driver.query('UPDATE accounts SET balance = balance - 30 WHERE id = 1');
      await driver.rollbackTransaction();

      account1 = await driver.queryOne('SELECT balance FROM accounts WHERE id = 1');
      assert.strictEqual(account1.balance, 70); // Unchanged after rollback
    });

    test('nested transactions work (savepoints)', async () => {
      await driver.beginTransaction();
      await driver.query('UPDATE accounts SET balance = balance - 10 WHERE id = 1');

      // SQLite doesn't support true nested transactions, but savepoints work
      await driver.query('SAVEPOINT sp1');
      await driver.query('UPDATE accounts SET balance = balance - 10 WHERE id = 1');
      await driver.query('RELEASE SAVEPOINT sp1');

      await driver.commitTransaction();

      const account1 = await driver.queryOne('SELECT balance FROM accounts WHERE id = 1');
      assert.strictEqual(account1.balance, 80);
    });
  });

  describe('close()', () => {
    test('closes file database and releases handle', async () => {
      const fileDbPath = join(tempDir, 'close-test.db');
      const driver = new SQLiteDriver();
      await driver.connect({ path: fileDbPath });
      await driver.query('CREATE TABLE test (id INTEGER PRIMARY KEY)');
      await driver.close();

      // Should be able to open the file again (handle released)
      const driver2 = new SQLiteDriver();
      await driver2.connect({ path: fileDbPath });
      const tables = await driver2.listTables();
      assert.ok(tables.includes('test'));
      await driver2.close();
    });

    test('closes in-memory database', async () => {
      const driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      await driver.close();
      assert.strictEqual(driver.isConnected(), false);
    });

    test('multiple close calls are safe', async () => {
      const driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      await driver.close();
      await driver.close(); // Should not throw
      assert.strictEqual(driver.isConnected(), false);
    });

    test('throws on operations after close', async () => {
      const driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      await driver.close();

      await assert.rejects(
        driver.query('SELECT 1'),
        (err) => err instanceof DatabaseDriverError && err.code === 'NOT_CONNECTED'
      );
    });
  });

  describe('concurrent queries', () => {
    let driver;

    beforeEach(async () => {
      driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      await driver.query('CREATE TABLE counter (id INTEGER PRIMARY KEY, value INTEGER)');
      await driver.query('INSERT INTO counter (id, value) VALUES (1, 0)');
    });

    afterEach(async () => {
      await driver.close();
    });

    test('handles concurrent SELECT queries', async () => {
      const promises = Array(10)
        .fill(null)
        .map(() => driver.query('SELECT value FROM counter WHERE id = 1'));
      const results = await Promise.all(promises);

      assert.strictEqual(results.length, 10);
      results.forEach((r) => {
        assert.strictEqual(r.rowCount, 1);
        assert.strictEqual(r.rows[0].value, 0);
      });
    });

    test('handles concurrent parameterized queries', async () => {
      await driver.query('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)');

      const promises = Array(20)
        .fill(null)
        .map((_, i) => driver.query('INSERT INTO items (name) VALUES (?)', [`item-${i}`]));
      const results = await Promise.all(promises);

      assert.strictEqual(results.length, 20);
      results.forEach((r) => {
        assert.strictEqual(r.rowCount, 1);
        assert.ok(r.lastInsertRowid > 0);
      });

      const count = await driver.queryOne('SELECT COUNT(*) as cnt FROM items');
      assert.strictEqual(count.cnt, 20);
    });

    test('handles mixed read/write concurrent queries', async () => {
      await driver.query('CREATE TABLE log (id INTEGER PRIMARY KEY, message TEXT)');

      const writePromises = Array(10)
        .fill(null)
        .map((_, i) => driver.query('INSERT INTO log (message) VALUES (?)', [`log-${i}`]));

      const readPromises = Array(10)
        .fill(null)
        .map(() => driver.query('SELECT COUNT(*) as cnt FROM log'));

      await Promise.all([...writePromises, ...readPromises]);

      const finalCount = await driver.queryOne('SELECT COUNT(*) as cnt FROM log');
      assert.strictEqual(finalCount.cnt, 10);
    });
  });

  describe('PRAGMA and special queries', () => {
    let driver;

    beforeEach(async () => {
      driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
    });

    afterEach(async () => {
      await driver.close();
    });

    test('executes PRAGMA queries', async () => {
      const result = await driver.query('PRAGMA table_info(users)');
      // Table doesn't exist, should return empty
      assert.strictEqual(result.rowCount, 0);

      await driver.query('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)');
      const result2 = await driver.query('PRAGMA table_info(users)');
      assert.ok(result2.rowCount > 0);
      assert.ok(result2.columns.includes('name'));
      assert.ok(result2.columns.includes('type'));
    });

    test('executes EXPLAIN queries', async () => {
      await driver.query('CREATE TABLE test (id INTEGER PRIMARY KEY, value TEXT)');
      const result = await driver.query('EXPLAIN SELECT * FROM test');
      assert.ok(result.rowCount > 0);
    });
  });

  describe('getDatabase()', () => {
    test('returns DatabaseSync instance when connected', async () => {
      const driver = new SQLiteDriver();
      await driver.connect({ path: ':memory:' });
      const db = driver.getDatabase();
      assert.ok(db);
      assert.strictEqual(typeof db.prepare, 'function');
      assert.strictEqual(typeof db.exec, 'function');
      assert.strictEqual(typeof db.close, 'function');
      await driver.close();
    });

    test('returns null when not connected', async () => {
      const driver = new SQLiteDriver();
      const db = driver.getDatabase();
      assert.strictEqual(db, null);
    });
  });
});