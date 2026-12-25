// GridSight linked tables (US00112).
//
// A LinkedTable is a table of query results placed in a sheet at a target cell.
// It keeps the source metadata (connectionId, query) so the table can be
// refreshed later, and it knows its own range so a refresh can expand or
// contract the occupied cells.
//
// TODO_OWNER: the E2-S1 grid model does not exist yet; this module ships a
// minimal workbook JSON document store (WorkbookStore) that the grid model
// can replace later.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export const COLUMN_TYPES = Object.freeze({
  NUMBER: 'number',
  BOOLEAN: 'boolean',
  DATE: 'date',
  TEXT: 'text',
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** Convert a 0-based (row, col) pair to an A1-style cell reference. */
export function cellRef(row, col) {
  let letters = '';
  let n = col;
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return `${letters}${row + 1}`;
}

/** Parse an A1-style cell reference into a 0-based { row, col } pair. */
export function parseCellRef(ref) {
  if (typeof ref !== 'string') throw new TypeError('cell reference must be a string');
  const match = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!match) throw new Error(`Invalid cell reference: ${ref}`);
  let col = 0;
  const letters = match[1].toUpperCase();
  for (const ch of letters) col = col * 26 + (ch.charCodeAt(0) - 64);
  const row = Number(match[2]);
  if (!Number.isInteger(row) || row < 1) throw new Error(`Invalid cell reference: ${ref}`);
  return { row: row - 1, col: col - 1 };
}

/**
 * Infer the type of one column from its values.
 * @param {any[]} values
 * @returns {'number'|'boolean'|'date'|'text'}
 */
export function inferColumnType(values) {
  const present = (values ?? []).filter((v) => v !== null && v !== undefined && v !== '');
  if (present.length === 0) return COLUMN_TYPES.TEXT;
  if (present.every((v) => typeof v === 'number' && Number.isFinite(v))) return COLUMN_TYPES.NUMBER;
  if (present.every((v) => typeof v === 'boolean')) return COLUMN_TYPES.BOOLEAN;
  if (present.every((v) => typeof v === 'string' && DATE_RE.test(v))) return COLUMN_TYPES.DATE;
  return COLUMN_TYPES.TEXT;
}

/**
 * Build typed column metadata for a query result.
 * Driver metadata (result.metadata.columnTypes / result.columnTypes) wins;
 * otherwise the type is inferred from the returned values.
 * @param {string[]} columns
 * @param {any[][]} rows
 * @param {object} [metadata]
 * @returns {Array<{name: string, type: string}>}
 */
export function buildColumnMetadata(columns, rows, metadata = {}) {
  const declared = metadata?.columnTypes ?? metadata?.types ?? {};
  return (columns ?? []).map((name, index) => {
    const values = (rows ?? []).map((row) => (Array.isArray(row) ? row[index] : row?.[name]));
    const declaredType = declared[name] ?? declared[index];
    const type = declaredType
      ? String(declaredType).toLowerCase()
      : inferColumnType(values);
    return { name, type };
  });
}

/**
 * A table of query results linked to its source connection.
 */
export class LinkedTable {
  /**
   * @param {object} options
   * @param {string} options.connectionId
   * @param {string} options.query
   * @param {string} options.targetCell - A1-style anchor cell (e.g. "A1")
   * @param {Array<{name: string, type: string}>} [options.columns]
   * @param {any[][]} [options.rows]
   * @param {string} [options.id]
   * @param {string} [options.sheetId]
   * @param {string} [options.lastRefresh]
   * @param {number} [options.refreshIntervalMs] - scheduled refresh interval (US00113)
   * @param {boolean} [options.enabled] - whether the scheduled refresh is active (US00113)
   */
  constructor(options = {}) {
    if (!options.connectionId) throw new Error('connectionId is required');
    if (!options.query || typeof options.query !== 'string') throw new Error('query is required');
    this.id = options.id ?? randomUUID();
    this.connectionId = options.connectionId;
    this.query = options.query;
    this.targetCell = options.targetCell ?? 'A1';
    this.sheetId = options.sheetId ?? null;
    this.columns = options.columns ?? [];
    this.rows = options.rows ?? [];
    this.lastRefresh = options.lastRefresh ?? new Date().toISOString();
    this.refreshIntervalMs = options.refreshIntervalMs ?? null;
    this.enabled = options.enabled ?? true;
  }

  /** Number of data rows (headers excluded). */
  get rowCount() {
    return this.rows.length;
  }

  /** Number of columns. */
  get columnCount() {
    return this.columns.length;
  }

  /** Total occupied rows including the header row. */
  get height() {
    return this.columnCount > 0 ? this.rowCount + 1 : 0;
  }

  /** The occupied range of the table, anchored at targetCell. */
  get range() {
    const start = parseCellRef(this.targetCell);
    if (this.columnCount === 0) {
      return { startCell: this.targetCell, endCell: this.targetCell, startRow: start.row, startCol: start.col, endRow: start.row, endCol: start.col, rows: 0, columns: 0 };
    }
    const endRow = start.row + this.height - 1;
    const endCol = start.col + this.columnCount - 1;
    return {
      startCell: this.targetCell,
      endCell: cellRef(endRow, endCol),
      startRow: start.row,
      startCol: start.col,
      endRow,
      endCol,
      rows: this.height,
      columns: this.columnCount,
    };
  }

  /** Header labels. */
  get headers() {
    return this.columns.map((column) => column.name);
  }

  /**
   * Replace the table contents (used on refresh).
   * @param {Array<{name: string, type: string}>} columns
   * @param {any[][]} rows
   * @param {string} [lastRefresh]
   */
  update(columns, rows, lastRefresh = new Date().toISOString()) {
    this.columns = columns ?? [];
    this.rows = rows ?? [];
    this.lastRefresh = lastRefresh;
    return this;
  }

  /** Serializable metadata (persisted in the workbook JSON). */
  toJSON() {
    return {
      id: this.id,
      connectionId: this.connectionId,
      query: this.query,
      targetCell: this.targetCell,
      sheetId: this.sheetId,
      columns: this.columns.map((c) => ({ name: c.name, type: c.type })),
      rows: this.rows,
      rowCount: this.rowCount,
      columnCount: this.columnCount,
      range: this.range,
      lastRefresh: this.lastRefresh,
      refreshIntervalMs: this.refreshIntervalMs,
      enabled: this.enabled,
    };
  }

  /** Rebuild a LinkedTable from persisted metadata. */
  static fromJSON(data = {}) {
    return new LinkedTable({
      id: data.id,
      connectionId: data.connectionId,
      query: data.query,
      targetCell: data.targetCell,
      sheetId: data.sheetId ?? null,
      columns: data.columns ?? [],
      rows: data.rows ?? [],
      lastRefresh: data.lastRefresh,
      refreshIntervalMs: data.refreshIntervalMs ?? null,
      enabled: data.enabled ?? true,
    });
  }
}

/**
 * A minimal workbook document: sheets with cells plus linked table metadata.
 */
export class Workbook {
  /**
   * @param {object} [data]
   */
  constructor(data = {}) {
    this.id = data.id ?? randomUUID();
    this.name = data.name ?? 'Untitled workbook';
    this.sheets = data.sheets ?? [];
    this.linkedTables = (data.linkedTables ?? []).map((t) => LinkedTable.fromJSON(t));
  }

  /** Find a sheet by id or name; creates it when missing. */
  sheet(sheetIdOrName) {
    let sheet = this.sheets.find((s) => s.id === sheetIdOrName || s.name === sheetIdOrName);
    if (!sheet) {
      sheet = { id: sheetIdOrName ?? randomUUID(), name: sheetIdOrName ?? 'Sheet1', cells: {} };
      this.sheets.push(sheet);
    }
    if (!sheet.cells) sheet.cells = {};
    return sheet;
  }

  /**
   * Create a linked table at a target cell and write its cells into the sheet.
   * @param {object} options
   * @param {string} options.connectionId
   * @param {string} options.query
   * @param {string} options.targetCell
   * @param {Array<{name: string, type: string}>} options.columns
   * @param {any[][]} options.rows
   * @param {string} [options.sheetId]
   * @returns {LinkedTable}
   */
  createLinkedTable(options = {}) {
    const table = new LinkedTable(options);
    const sheet = this.sheet(options.sheetId ?? 'Sheet1');
    table.sheetId = sheet.id;
    this.linkedTables.push(table);
    this.writeTableToSheet(sheet, table);
    return table;
  }

  /** Find a linked table by id. */
  linkedTable(tableId) {
    return this.linkedTables.find((t) => t.id === tableId) ?? null;
  }

  /**
   * Refresh a linked table with new query results; the range expands or
   * contracts to match the new dimensions.
   * @param {string} tableId
   * @param {Array<{name: string, type: string}>} columns
   * @param {any[][]} rows
   * @returns {LinkedTable}
   */
  refreshLinkedTable(tableId, columns, rows) {
    const table = this.linkedTable(tableId);
    if (!table) throw new Error(`Linked table not found: ${tableId}`);
    const sheet = this.sheets.find((s) => s.id === table.sheetId) ?? this.sheet(table.sheetId ?? 'Sheet1');
    this.clearTableCells(sheet, table);
    table.update(columns, rows);
    this.writeTableToSheet(sheet, table);
    return table;
  }

  /** Write headers and rows of a table into a sheet's cells. */
  writeTableToSheet(sheet, table) {
    const start = parseCellRef(table.targetCell);
    table.columns.forEach((column, colIndex) => {
      sheet.cells[cellRef(start.row, start.col + colIndex)] = { value: column.name, type: 'text' };
    });
    table.rows.forEach((row, rowIndex) => {
      table.columns.forEach((column, colIndex) => {
        const value = Array.isArray(row) ? row[colIndex] : row?.[column.name];
        sheet.cells[cellRef(start.row + 1 + rowIndex, start.col + colIndex)] = {
          value: value ?? null,
          type: column.type,
        };
      });
    });
  }

  /** Remove the cells previously occupied by a table. */
  clearTableCells(sheet, table) {
    const range = table.range;
    for (let row = range.startRow; row <= range.endRow; row += 1) {
      for (let col = range.startCol; col <= range.endCol; col += 1) {
        delete sheet.cells[cellRef(row, col)];
      }
    }
  }

  /** Serializable workbook document (this is what is persisted as JSON). */
  toJSON() {
    return {
      id: this.id,
      name: this.name,
      sheets: this.sheets.map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        cells: sheet.cells ?? {},
      })),
      linkedTables: this.linkedTables.map((table) => table.toJSON()),
    };
  }
}

/**
 * Persists workbooks as JSON documents, one file per workbook.
 */
export class WorkbookStore {
  /**
   * @param {object} [options]
   * @param {string} [options.dir] - directory holding the workbook JSON files
   */
  constructor(options = {}) {
    this.dir = options.dir ?? join(process.cwd(), 'data', 'workbooks');
  }

  /** Path of the JSON file for a workbook id. */
  pathFor(workbookId) {
    return join(this.dir, `${workbookId}.json`);
  }

  /** Load a workbook (or null when it does not exist). */
  load(workbookId) {
    const path = this.pathFor(workbookId);
    if (!existsSync(path)) return null;
    return new Workbook(JSON.parse(readFileSync(path, 'utf8')));
  }

  /** Save a workbook to disk. */
  save(workbook) {
    mkdirSync(dirname(this.pathFor(workbook.id)), { recursive: true });
    writeFileSync(this.pathFor(workbook.id), JSON.stringify(workbook.toJSON(), null, 2), 'utf8');
    return workbook;
  }

  /** Create and persist a new workbook. */
  create(name = 'Untitled workbook') {
    const workbook = new Workbook({ name });
    return this.save(workbook);
  }
}

export default { LinkedTable, Workbook, WorkbookStore, buildColumnMetadata, inferColumnType, parseCellRef, cellRef };
