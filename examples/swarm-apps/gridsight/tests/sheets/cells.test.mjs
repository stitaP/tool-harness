// Unit tests for the GridSight sheet/cell helpers (US0097).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../src/db/sqlite.mjs';
import {
  ensureSheet,
  importCsvIntoSheet,
  listCells,
  listSheets,
  parseCsv,
  recalcSheet,
  upsertCell,
  workbookData,
} from '../../src/sheets/cells.mjs';

function freshDb() {
  const db = openDatabase(':memory:');
  db.prepare("INSERT INTO workbooks (id, name) VALUES ('wb', 'Workbook')").run();
  return db;
}

test('parseCsv parses quoted fields and newlines', () => {
  const rows = parseCsv('a,b\n"x,1","he said ""hi"""\n');
  assert.deepEqual(rows, [['a', 'b'], ['x,1', 'he said "hi"']]);
});

test('ensureSheet creates a sheet once', () => {
  const db = freshDb();
  const first = ensureSheet(db, 'wb', 'Sheet1');
  const second = ensureSheet(db, 'wb', 'Sheet1');
  assert.equal(first.id, second.id);
  assert.equal(listSheets(db, 'wb').length, 1);
});

test('upsertCell inserts and updates cells', () => {
  const db = freshDb();
  const sheet = ensureSheet(db, 'wb', 'Sheet1');
  upsertCell(db, sheet.id, 1, 1, { value: 'hello' });
  upsertCell(db, sheet.id, 1, 1, { value: 'world' });
  const cells = listCells(db, sheet.id);
  assert.equal(cells.length, 1);
  assert.equal(cells[0].value, 'world');
});

test('importCsvIntoSheet loads rows and columns', () => {
  const db = freshDb();
  const result = importCsvIntoSheet(db, 'wb', 'a,b\n1,2\n3,4\n', 'Sheet1');
  assert.equal(result.rows, 3);
  assert.equal(result.cols, 2);
  const cells = listCells(db, result.sheet.id);
  assert.equal(cells.length, 6);
  assert.equal(cells[0].value, 'a');
});

test('recalcSheet evaluates formulas and detects cycles', () => {
  const db = freshDb();
  const sheet = ensureSheet(db, 'wb', 'Sheet1');
  upsertCell(db, sheet.id, 1, 1, { value: '10' });
  upsertCell(db, sheet.id, 2, 1, { value: '20' });
  upsertCell(db, sheet.id, 1, 3, { formula: '=SUM(A1:A2)' });
  upsertCell(db, sheet.id, 2, 3, { formula: '=C1*2' });
  recalcSheet(db, sheet.id);
  const cells = listCells(db, sheet.id);
  const sum = cells.find((c) => c.row === 1 && c.col === 3);
  const doubled = cells.find((c) => c.row === 2 && c.col === 3);
  assert.equal(sum.value, 30);
  assert.equal(doubled.value, 60);

  upsertCell(db, sheet.id, 1, 4, { formula: '=E1' });
  upsertCell(db, sheet.id, 1, 5, { formula: '=D1' });
  recalcSheet(db, sheet.id);
  const cycle = listCells(db, sheet.id).find((c) => c.row === 1 && c.col === 4);
  assert.equal(cycle.value, '#CYCLE!');
});

test('workbookData returns sheets with their cells', () => {
  const db = freshDb();
  importCsvIntoSheet(db, 'wb', 'a,b\n1,2\n', 'Sheet1');
  const data = workbookData(db, 'wb');
  assert.equal(data.sheets.length, 1);
  assert.equal(data.sheets[0].name, 'Sheet1');
  assert.equal(data.sheets[0].cells.length, 4);
});
