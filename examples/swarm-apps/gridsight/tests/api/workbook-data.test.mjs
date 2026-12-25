// API tests for the workbook data routes (US0097): import, data, export and
// cell writes with formula recalculation.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0097-api-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');

const { createServer } = await import('../../server.mjs');
const { createWorkbookDataHandlers } = await import('../../src/api/workbook-data.mjs');

let server;
let base;

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  rmSync(tmpDir, { recursive: true, force: true });
});

async function createWorkbook(name) {
  const res = await fetch(`${base}/api/workbooks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  assert.equal(res.status, 201);
  return res.json();
}

test('POST /api/workbooks/:id/import loads CSV data', async () => {
  const workbook = await createWorkbook('Import');
  const res = await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ csv: 'a,b\n1,2\n', sheet: 'Sheet1' }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.rows, 2);
  assert.equal(body.cols, 2);
  assert.equal(body.sheet.name, 'Sheet1');
});

test('POST /api/workbooks/:id/import rejects a missing CSV', async () => {
  const workbook = await createWorkbook('No CSV');
  const res = await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(res.status, 400);
});

test('GET /api/workbooks/:id/data returns sheets and cells', async () => {
  const workbook = await createWorkbook('Data');
  await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ csv: 'a,b\n1,2\n' }),
  });
  const res = await fetch(`${base}/api/workbooks/${workbook.id}/data`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.sheets.length, 1);
  assert.equal(body.sheets[0].cells.length, 4);
});

test('PUT /api/workbooks/:id/cells recalculates formulas', async () => {
  const workbook = await createWorkbook('Formulas');
  await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ csv: 'a,b\n10,20\n' }),
  });
  const res = await fetch(`${base}/api/workbooks/${workbook.id}/cells`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sheet: 'Sheet1', cells: [{ cell: 'C1', formula: '=SUM(A2:B2)' }] }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  const cell = body.cells.find((c) => c.row === 1 && c.col === 3);
  assert.equal(cell.value, 30);
});

test('GET /api/workbooks/:id/export returns csv and xlsx', async () => {
  const workbook = await createWorkbook('Export');
  await fetch(`${base}/api/workbooks/${workbook.id}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ csv: 'a,b\n1,2\n' }),
  });

  const csvRes = await fetch(`${base}/api/workbooks/${workbook.id}/export?format=csv`);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-type') ?? '', /text\/csv/);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('a,b'));

  const xlsxRes = await fetch(`${base}/api/workbooks/${workbook.id}/export?format=xlsx`);
  assert.equal(xlsxRes.status, 200);
  const bytes = Buffer.from(await xlsxRes.arrayBuffer());
  assert.equal(bytes.subarray(0, 2).toString('latin1'), 'PK');
});

test('GET /api/workbooks/:id/export rejects an unknown format', async () => {
  const workbook = await createWorkbook('Bad format');
  const res = await fetch(`${base}/api/workbooks/${workbook.id}/export?format=pdf`);
  assert.equal(res.status, 400);
});

test('workbook data routes return 404 for a missing workbook', async () => {
  const res = await fetch(`${base}/api/workbooks/does-not-exist/data`);
  assert.equal(res.status, 404);
});

test('createWorkbookDataHandlers exposes the expected handlers', () => {
  const handlers = createWorkbookDataHandlers({});
  assert.equal(typeof handlers.importCsv, 'function');
  assert.equal(typeof handlers.getData, 'function');
  assert.equal(typeof handlers.exportWorkbook, 'function');
  assert.equal(typeof handlers.putCells, 'function');
});
