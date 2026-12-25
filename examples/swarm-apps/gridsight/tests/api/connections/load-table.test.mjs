import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createHttpServer } from 'node:http';

import { Router } from '../../../src/http/router.mjs';
import { openDatabase, saveConnection } from '../../../src/db/sqlite.mjs';
import {
  createLoadTableHandlers,
  registerLoadTableRoutes,
  loadTable,
} from '../../../src/api/connections/load-table.mjs';
import {
  LinkedTable,
  Workbook,
  WorkbookStore,
  buildColumnMetadata,
  inferColumnType,
  parseCellRef,
  cellRef,
} from '../../../src/sheets/linked-table.mjs';

const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us00112-'));
const store = new WorkbookStore({ dir: join(tmpDir, 'workbooks') });

let db;
let router;
let handlers;
let server;
let baseUrl;
let sqliteConnectionId;
let postgresConnectionId;

async function call(method, path, body) {
  const options = { method, headers: { 'content-type': 'application/json' } };
  if (body) options.body = JSON.stringify(body);
  const response = await fetch(new URL(path, baseUrl), options);
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = text; }
  return { statusCode: response.status, body: data };
}

describe('load query results into a sheet as a linked table (US00112)', () => {
  before(async () => {
    db = openDatabase(':memory:');
    sqliteConnectionId = saveConnection(db, {
      id: 'conn-sqlite',
      name: 'SQLite',
      driver: 'sqlite',
      config: { filename: ':memory:' },
    }).id;
    postgresConnectionId = saveConnection(db, {
      id: 'conn-postgres',
      name: 'Postgres',
      driver: 'postgres',
      config: { host: 'localhost', port: 5432, database: 'test', username: 'test' },
    }).id;

    handlers = createLoadTableHandlers({ db, store });
    router = new Router();
    router.post('/api/connections/:id/query', handlers.queryTableHandler);
    registerLoadTableRoutes(router, { db, store });
    server = createHttpServer(router.listener());
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('loads a SQLite query as a table at A1', async () => {
    const workbook = store.create('SQLite workbook');
    const res = await call('POST', `/api/connections/${sqliteConnectionId}/load-table`, {
      query: 'SELECT 1 AS id, \'Ada\' AS name',
      targetCell: 'A1',
      workbookId: workbook.id,
    });

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.status, 'ok');
    const table = res.body.table;
    assert.equal(table.targetCell, 'A1');
    assert.equal(table.connectionId, sqliteConnectionId);
    assert.equal(table.query, 'SELECT 1 AS id, \'Ada\' AS name');
    assert.deepEqual(table.headers ?? table.columns.map((c) => c.name), ['id', 'name']);
    assert.equal(table.rowCount, 1);
    assert.equal(table.columnCount, 2);
    assert.equal(table.range.startCell, 'A1');
    assert.equal(table.range.endCell, 'B2');
    assert.ok(table.lastRefresh);
  });

  it('loads a PostgreSQL query as a table at C5', async () => {
    const workbook = store.create('Postgres workbook');
    const res = await call('POST', `/api/connections/${postgresConnectionId}/load-table`, {
      query: 'SELECT 1 AS x, 2 AS y',
      targetCell: 'C5',
      workbookId: workbook.id,
    });

    assert.equal(res.statusCode, 201);
    const table = res.body.table;
    assert.equal(table.targetCell, 'C5');
    assert.equal(table.connectionId, postgresConnectionId);
    assert.deepEqual(table.columns.map((c) => c.name), ['x', 'y']);
    assert.equal(table.range.startCell, 'C5');
    assert.equal(table.range.endCell, 'D6');
    assert.equal(table.range.startRow, 4);
    assert.equal(table.range.startCol, 2);
  });

  it('returns typed column metadata inferred from the driver result', async () => {
    const res = await call('POST', `/api/connections/${sqliteConnectionId}/query`, {
      sql: 'SELECT 1 AS amount, \'x\' AS label',
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.columns, [
      { name: 'amount', type: 'number' },
      { name: 'label', type: 'text' },
    ]);
    assert.equal(res.body.rowCount, 1);
    assert.deepEqual(res.body.rows[0], [1, 'x']);
  });

  it('infers column types from values and from driver metadata', () => {
    assert.equal(inferColumnType([1, 2, 3]), 'number');
    assert.equal(inferColumnType([true, false]), 'boolean');
    assert.equal(inferColumnType(['2024-01-02']), 'date');
    assert.equal(inferColumnType(['a', 'b']), 'text');
    assert.equal(inferColumnType([]), 'text');

    const fromMetadata = buildColumnMetadata(['a', 'b'], [[1, 'x']], { columnTypes: { a: 'integer' } });
    assert.deepEqual(fromMetadata, [
      { name: 'a', type: 'integer' },
      { name: 'b', type: 'text' },
    ]);
  });

  it('persists linked table metadata in the workbook JSON', async () => {
    const workbook = store.create('Persisted workbook');
    const res = await call('POST', `/api/connections/${sqliteConnectionId}/load-table`, {
      query: 'SELECT 7 AS n',
      targetCell: 'B2',
      workbookId: workbook.id,
    });
    assert.equal(res.statusCode, 201);

    const raw = JSON.parse(readFileSync(store.pathFor(workbook.id), 'utf8'));
    assert.equal(raw.linkedTables.length, 1);
    assert.equal(raw.linkedTables[0].connectionId, sqliteConnectionId);
    assert.equal(raw.linkedTables[0].query, 'SELECT 7 AS n');
    assert.equal(raw.linkedTables[0].targetCell, 'B2');
    assert.deepEqual(raw.linkedTables[0].columns, [{ name: 'n', type: 'number' }]);

    const reloaded = store.load(workbook.id);
    assert.equal(reloaded.linkedTables.length, 1);
    assert.equal(reloaded.linkedTables[0].connectionId, sqliteConnectionId);
  });

  it('expands and contracts the table range on refresh', async () => {
    // A file-backed SQLite source so the underlying data can change between
    // refreshes.
    const sourcePath = join(tmpDir, 'source.db');
    const source = openDatabase(sourcePath);
    source.exec('CREATE TABLE IF NOT EXISTS items (n INTEGER)');
    source.prepare('INSERT INTO items (n) VALUES (?)').run(1);
    source.close();

    const connId = saveConnection(db, {
      id: 'conn-refresh',
      name: 'Refresh source',
      driver: 'sqlite',
      config: { filename: sourcePath },
    }).id;

    const workbook = store.create('Refresh workbook');
    const created = await call('POST', `/api/connections/${connId}/load-table`, {
      query: 'SELECT n FROM items ORDER BY n',
      targetCell: 'A1',
      workbookId: workbook.id,
    });
    assert.equal(created.statusCode, 201);
    const tableId = created.body.table.id;
    assert.equal(created.body.table.rowCount, 1);
    assert.equal(created.body.table.range.endCell, 'A2');

    // Expand: a second row appears in the source.
    const source2 = openDatabase(sourcePath);
    source2.prepare('INSERT INTO items (n) VALUES (?)').run(2);
    source2.close();
    const expanded = await call('POST', `/api/connections/${connId}/refresh`, {
      workbookId: workbook.id,
      tableId,
    });
    assert.equal(expanded.statusCode, 200);
    assert.equal(expanded.body.table.rowCount, 2);
    assert.equal(expanded.body.table.range.endCell, 'A3');

    // Contract: the extra row is removed from the source.
    const source3 = openDatabase(sourcePath);
    source3.exec('DELETE FROM items WHERE n = 2');
    source3.close();
    const contracted = await call('POST', `/api/connections/${connId}/refresh`, {
      workbookId: workbook.id,
      tableId,
    });
    assert.equal(contracted.statusCode, 200);
    assert.equal(contracted.body.table.rowCount, 1);
    assert.equal(contracted.body.table.range.endCell, 'A2');
  });

  it('reports errors for unknown connections, missing query and missing workbook', async () => {
    const missing = await call('POST', '/api/connections/nope/load-table', { query: 'SELECT 1' });
    assert.equal(missing.statusCode, 404);

    const noQuery = await call('POST', `/api/connections/${sqliteConnectionId}/load-table`, { workbookId: 'x' });
    assert.equal(noQuery.statusCode, 400);

    const noWorkbook = await call('POST', `/api/connections/${sqliteConnectionId}/load-table`, { query: 'SELECT 1' });
    assert.equal(noWorkbook.statusCode, 400);

    const badCell = await call('POST', `/api/connections/${sqliteConnectionId}/load-table`, {
      query: 'SELECT 1', workbookId: 'x', targetCell: 'not-a-cell',
    });
    assert.equal(badCell.statusCode, 400);
  });

  it('exposes a LinkedTable class and a client-side loadTable function', async () => {
    assert.equal(typeof loadTable, 'function');
    assert.equal(typeof LinkedTable, 'function');
    const table = new LinkedTable({
      connectionId: 'c1',
      query: 'SELECT 1',
      targetCell: 'C5',
      columns: [{ name: 'a', type: 'number' }],
      rows: [[1]],
    });
    assert.equal(table.connectionId, 'c1');
    assert.equal(table.query, 'SELECT 1');
    assert.ok(table.lastRefresh);
    assert.equal(table.range.startCell, 'C5');
    assert.equal(table.range.endCell, 'C6');
    assert.deepEqual(table.headers, ['a']);
    assert.equal(cellRef(0, 0), 'A1');
    assert.deepEqual(parseCellRef('C5'), { row: 4, col: 2 });

    const workbook = new Workbook({ id: 'wb', name: 'wb' });
    const created = workbook.createLinkedTable({
      connectionId: 'c1',
      query: 'SELECT 1',
      targetCell: 'A1',
      columns: [{ name: 'a', type: 'number' }],
      rows: [[1]],
    });
    assert.equal(workbook.linkedTables.length, 1);
    assert.equal(workbook.sheet('Sheet1').cells.A1.value, 'a');
    assert.equal(workbook.sheet('Sheet1').cells.A2.value, 1);
    assert.equal(created.range.endCell, 'A2');
  });
});
