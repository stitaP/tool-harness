// GridSight sheet and cell storage helpers (US0097).
// Sheets and cells live in the `sheets` and `cells` tables created by
// src/db/sqlite.mjs. This module provides the small API used by the workbook
// data routes: ensure/list sheets, upsert cells and recalculate formulas.

import { randomUUID } from 'node:crypto';
import { evaluateFormula, CYCLE_ERROR, DIVIDE_ERROR } from './formula.mjs';

/**
 * Get (or create) a sheet in a workbook.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} workbookId
 * @param {string} name
 * @returns {{ id: string, workbook_id: string, name: string, position: number }}
 */
export function ensureSheet(db, workbookId, name) {
  const existing = db
    .prepare('SELECT id, workbook_id, name, position FROM sheets WHERE workbook_id = ? AND name = ?')
    .get(workbookId, name);
  if (existing) return existing;
  const position = db
    .prepare('SELECT COUNT(*) AS n FROM sheets WHERE workbook_id = ?')
    .get(workbookId).n;
  const id = randomUUID();
  db.prepare('INSERT INTO sheets (id, workbook_id, name, position) VALUES (?, ?, ?, ?)')
    .run(id, workbookId, name, position);
  return db.prepare('SELECT id, workbook_id, name, position FROM sheets WHERE id = ?').get(id);
}

/** List the sheets of a workbook, ordered by position. */
export function listSheets(db, workbookId) {
  return db
    .prepare('SELECT id, workbook_id, name, position FROM sheets WHERE workbook_id = ? ORDER BY position, name')
    .all(workbookId);
}

/**
 * Bind a JS value for SQLite storage. Integers are stored as INTEGER (via
 * BigInt) so that numeric cell values round-trip as numbers instead of
 * floating point text such as '704000.0'.
 * @param {any} value
 */
function bindValue(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
  return value;
}

/**
 * Normalise a value read back from SQLite. The `cells.value` column is TEXT,
 * so computed formula results come back as numeric strings; those are turned
 * back into numbers. Imported text values are left untouched.
 * @param {any} value
 * @param {boolean} computed true when the cell holds a formula
 */
function readValue(value, computed = false) {
  if (typeof value === 'bigint') return Number(value);
  if (computed && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return value;
}

/**
 * Insert or update a cell.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} sheetId
 * @param {number} row 1-based
 * @param {number} col 1-based
 * @param {{ value?: any, formula?: string|null }} data
 */
export function upsertCell(db, sheetId, row, col, data = {}) {
  const existing = db
    .prepare('SELECT id FROM cells WHERE sheet_id = ? AND row = ? AND col = ?')
    .get(sheetId, row, col);
  const value = data.value === undefined ? null : data.value;
  const formula = data.formula ?? null;
  if (existing) {
    db.prepare('UPDATE cells SET value = ?, formula = ? WHERE id = ?')
      .run(bindValue(value), formula, existing.id);
    return existing.id;
  }
  const id = randomUUID();
  db.prepare('INSERT INTO cells (id, sheet_id, row, col, value, formula) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, sheetId, row, col, bindValue(value), formula);
  return id;
}

/** List the cells of a sheet ordered by row and column. */
export function listCells(db, sheetId) {
  return db
    .prepare('SELECT row, col, value, formula FROM cells WHERE sheet_id = ? ORDER BY row, col')
    .all(sheetId)
    .map((cell) => ({ ...cell, value: readValue(cell.value, Boolean(cell.formula)) }));
}

/**
 * Recalculate every formula cell of a sheet (and of any sheet referenced by a
 * formula). Circular references evaluate to '#CYCLE!'.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} sheetId
 * @returns {number} number of formula cells evaluated
 */
export function recalcSheet(db, sheetId) {
  const sheet = db.prepare('SELECT id, workbook_id, name FROM sheets WHERE id = ?').get(sheetId);
  if (!sheet) return 0;

  const sheetCache = new Map();
  const visiting = new Set();

  function cellsOfSheet(id) {
    if (!sheetCache.has(id)) {
      const rows = db.prepare('SELECT row, col, value, formula FROM cells WHERE sheet_id = ?').all(id);
      const map = new Map();
      for (const row of rows) {
        map.set(`${row.row}:${row.col}`, {
          ...row,
          value: readValue(row.value, Boolean(row.formula)),
        });
      }
      sheetCache.set(id, map);
    }
    return sheetCache.get(id);
  }

  function sheetByName(name) {
    return db.prepare('SELECT id, name FROM sheets WHERE workbook_id = ? AND name = ?').get(sheet.workbook_id, name);
  }

  function evaluateCell(targetSheetId, row, col) {
    const key = `${targetSheetId}:${row}:${col}`;
    if (visiting.has(key)) return CYCLE_ERROR;
    const cell = cellsOfSheet(targetSheetId).get(`${row}:${col}`);
    if (!cell) return null;
    if (!cell.formula) return cell.value;
    visiting.add(key);
    let result;
    try {
      result = evaluateFormula(cell.formula, {
        cell: (sheetName, r, c) => {
          const target = sheetName ? sheetByName(sheetName) : { id: targetSheetId };
          if (!target) return null;
          return evaluateCell(target.id, r, c);
        },
        range: (sheetName, start, end) => {
          const target = sheetName ? sheetByName(sheetName) : { id: targetSheetId };
          if (!target) return [];
          const values = [];
          for (let r = Math.min(start.row, end.row); r <= Math.max(start.row, end.row); r += 1) {
            for (let c = Math.min(start.col, end.col); c <= Math.max(start.col, end.col); c += 1) {
              const value = evaluateCell(target.id, r, c);
              // Numeric text (e.g. a CSV import) behaves like a number in
              // spreadsheet functions such as AVERAGE, MIN, MAX and COUNT.
              if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
                values.push(Number(value));
              } else {
                values.push(value);
              }
            }
          }
          return values;
        },
      });
    } catch (error) {
      result = `#ERROR: ${error.message}`;
    } finally {
      visiting.delete(key);
    }
    if (result === undefined) result = null;
    db.prepare('UPDATE cells SET value = ? WHERE sheet_id = ? AND row = ? AND col = ?')
      .run(bindValue(result), targetSheetId, row, col);
    return result;
  }

  const formulas = db
    .prepare('SELECT row, col FROM cells WHERE sheet_id = ? AND formula IS NOT NULL')
    .all(sheetId);
  for (const cell of formulas) evaluateCell(sheetId, cell.row, cell.col);
  return formulas.length;
}

/**
 * Parse a CSV text into rows of strings.
 * @param {string} text
 * @returns {string[][]}
 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const source = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') { field += '"'; i += 1; } else { inQuotes = false; }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') { inQuotes = true; continue; }
    if (char === ',') { row.push(field); field = ''; continue; }
    if (char === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += char;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== ''));
}

/**
 * Import CSV text into a workbook sheet.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} workbookId
 * @param {string} csvText
 * @param {string} sheetName
 * @returns {{ sheet: object, rows: number, cols: number }}
 */
export function importCsvIntoSheet(db, workbookId, csvText, sheetName = 'Sheet1') {
  const rows = parseCsv(csvText);
  const sheet = ensureSheet(db, workbookId, sheetName);
  let cols = 0;
  rows.forEach((row, rowIndex) => {
    cols = Math.max(cols, row.length);
    row.forEach((value, colIndex) => {
      upsertCell(db, sheet.id, rowIndex + 1, colIndex + 1, { value });
    });
  });
  recalcSheet(db, sheet.id);
  return { sheet, rows: rows.length, cols };
}

/**
 * Read the full data of a workbook (sheets with their cells).
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} workbookId
 */
export function workbookData(db, workbookId) {
  const sheets = listSheets(db, workbookId).map((sheet) => ({
    id: sheet.id,
    name: sheet.name,
    position: sheet.position,
    cells: listCells(db, sheet.id),
  }));
  return { sheets };
}

export { CYCLE_ERROR, DIVIDE_ERROR };
