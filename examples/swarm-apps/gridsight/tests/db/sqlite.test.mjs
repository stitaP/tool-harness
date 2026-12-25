import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase, backup, migrate, SCHEMA_VERSION, DEFAULT_DB_PATH } from '../../src/db/sqlite.mjs';

let dir;
let dbPath;
let db;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'gridsight-db-test-'));
  dbPath = join(dir, 'test.db');
  db = openDatabase(dbPath);
});

after(() => {
  db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('schema creation', () => {
  test('core tables exist with expected columns', () => {
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
    ).all().map((r) => r.name);
    for (const t of ['workbooks', 'sheets', 'cells', 'schema_version']) {
      assert.ok(tables.includes(t), `missing table ${t}`);
    }

    const workbookCols = db.prepare("PRAGMA table_info(workbooks)").all().map((c) => c.name);
    assert.deepEqual(workbookCols, ['id', 'name', 'created_at', 'updated_at']);

    const sheetCols = db.prepare("PRAGMA table_info(sheets)").all().map((c) => c.name);
    assert.deepEqual(sheetCols, ['id', 'workbook_id', 'name', 'position', 'created_at']);

    const cellCols = db.prepare("PRAGMA table_info(cells)").all().map((c) => c.name);
    assert.deepEqual(cellCols, ['id', 'sheet_id', 'row', 'col', 'value', 'formula', 'updated_at']);
  });

  test('foreign key constraints are declared on sheets and cells', () => {
    const sheetFks = db.prepare('PRAGMA foreign_key_list(sheets)').all();
    assert.equal(sheetFks.length, 1);
    assert.equal(sheetFks[0].table, 'workbooks');
    assert.equal(sheetFks[0].from, 'workbook_id');
    assert.equal(sheetFks[0].to, 'id');

    const cellFks = db.prepare('PRAGMA foreign_key_list(cells)').all();
    assert.equal(cellFks.length, 1);
    assert.equal(cellFks[0].table, 'sheets');
    assert.equal(cellFks[0].from, 'sheet_id');
    assert.equal(cellFks[0].to, 'id');
  });

  test('schema_version table exists with initial version 1', () => {
    const rows = db.prepare('SELECT version FROM schema_version ORDER BY version').all();
    assert.deepEqual(rows.map((r) => r.version), [SCHEMA_VERSION]);
    assert.equal(SCHEMA_VERSION, 1);
  });
});

describe('WAL mode and foreign keys', () => {
  test('database file is created at the given path and journal_mode is WAL', () => {
    assert.ok(existsSync(dbPath), 'database file was not created');
    const mode = db.prepare('PRAGMA journal_mode').get();
    assert.equal(String(mode.journal_mode).toLowerCase(), 'wal');
  });

  test('foreign_keys pragma is ON', () => {
    const fk = db.prepare('PRAGMA foreign_keys').get();
    assert.equal(fk.foreign_keys, 1);
  });
});

describe('basic CRUD with FK integrity', () => {
  test('insert workbook, sheet and cell', () => {
    db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run('wb-1', 'Budget');
    db.prepare('INSERT INTO sheets (id, workbook_id, name, position) VALUES (?, ?, ?, ?)')
      .run('sh-1', 'wb-1', 'Sheet1', 0);
    db.prepare('INSERT INTO cells (id, sheet_id, row, col, value) VALUES (?, ?, ?, ?, ?)')
      .run('c-1', 'sh-1', 1, 1, '42');

    const wb = db.prepare('SELECT * FROM workbooks WHERE id = ?').get('wb-1');
    assert.equal(wb.name, 'Budget');
    const cell = db.prepare('SELECT * FROM cells WHERE id = ?').get('c-1');
    assert.equal(cell.value, '42');
    assert.equal(cell.sheet_id, 'sh-1');
  });

  test('update and delete work', () => {
    db.prepare("UPDATE cells SET value = ? WHERE id = ?").run('43', 'c-1');
    assert.equal(db.prepare('SELECT value FROM cells WHERE id = ?').get('c-1').value, '43');
    db.prepare('DELETE FROM cells WHERE id = ?').run('c-1');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cells').get().n, 0);
  });

  test('foreign key violation is rejected', () => {
    assert.throws(
      () => db.prepare('INSERT INTO sheets (id, workbook_id, name) VALUES (?, ?, ?)')
        .run('sh-orphan', 'no-such-workbook', 'Orphan'),
      /FOREIGN KEY constraint failed/i,
    );
    assert.throws(
      () => db.prepare('INSERT INTO cells (id, sheet_id, row, col) VALUES (?, ?, ?, ?)')
        .run('c-orphan', 'no-such-sheet', 1, 1),
      /FOREIGN KEY constraint failed/i,
    );
  });

  test('ON DELETE CASCADE removes sheets and cells with their workbook', () => {
    db.prepare('INSERT INTO cells (id, sheet_id, row, col, value) VALUES (?, ?, ?, ?, ?)')
      .run('c-2', 'sh-1', 2, 1, 'x');
    db.prepare('DELETE FROM workbooks WHERE id = ?').run('wb-1');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sheets WHERE workbook_id = ?').get('wb-1').n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM cells WHERE sheet_id = ?').get('sh-1').n, 0);
  });
});

describe('backup()', () => {
  test('produces a valid, identical copy while WAL is active', () => {
    db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run('wb-backup', 'BackupMe');
    const dest = join(dir, 'backup.db');
    backup(db, dest);
    assert.ok(existsSync(dest) && statSync(dest).size > 0, 'backup file missing or empty');

    const copy = new DatabaseSync(dest);
    try {
      const rows = copy.prepare('SELECT id, name FROM workbooks ORDER BY id').all();
      const orig = db.prepare('SELECT id, name FROM workbooks ORDER BY id').all();
      assert.deepEqual(rows, orig);
      const versions = copy.prepare('SELECT version FROM schema_version').all();
      assert.deepEqual(versions.map((r) => r.version), [1]);
    } finally {
      copy.close();
    }
  });
});

describe('concurrent reads', () => {
  test('parallel reads do not block or fail', async () => {
    const reads = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        Promise.resolve().then(() =>
          db.prepare('SELECT COUNT(*) AS n FROM workbooks').get().n
        ).then((n) => ({ i, n })),
      ),
    );
    assert.equal(reads.length, 20);
    for (const r of reads) assert.equal(typeof r.n, 'number');
  });
});

describe('migrate()', () => {
  test('is idempotent and reports the current version', () => {
    assert.equal(migrate(db), SCHEMA_VERSION);
    assert.equal(migrate(db), SCHEMA_VERSION);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM schema_version').get().n, 1);
  });
});

describe('default database path', () => {
  test('module default path points at data/gridsight.db', () => {
    assert.ok(DEFAULT_DB_PATH.endsWith(join('data', 'gridsight.db')));
  });
});
