// GridSight scheduled refresh for linked tables (US00113).
//
// The scheduler re-runs the query of a linked table at a configured interval
// and writes the result back into the workbook sheet. It reuses the linked
// table model (src/sheets/linked-table.mjs) and the query runner
// (src/api/connections/load-table.mjs) instead of re-implementing them.
//
// Design notes:
//   * Timers are injectable so tests can drive them without waiting.
//   * Schedules are persisted as JSON so they survive a server restart.
//   * A refresh only writes the cells whose value actually changed.
//   * A failing query is logged and the schedule is kept.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { Workbook, WorkbookStore, cellRef, parseCellRef } from '../sheets/linked-table.mjs';
import { runQuery as defaultRunQuery } from '../api/connections/load-table.mjs';
import { getConnection } from '../db/sqlite.mjs';

/** Smallest allowed refresh interval (30 seconds). */
export const MIN_REFRESH_INTERVAL_MS = 30_000;

/** Default refresh interval used when a table does not configure one. */
export const DEFAULT_REFRESH_INTERVAL_MS = 60_000;

/**
 * Build the key used for a schedule.
 * @param {string} workbookId
 * @param {string} tableId
 * @returns {string}
 */
export function scheduleKey(workbookId, tableId) {
  return `${workbookId}:${tableId}`;
}

/**
 * Validate a refresh interval.
 * @param {number} intervalMs
 * @returns {number} the validated interval
 */
export function validateRefreshInterval(intervalMs) {
  const value = Number(intervalMs);
  if (!Number.isFinite(value) || value <= 0) {
    const error = new Error('refreshIntervalMs must be a positive number');
    error.status = 400;
    throw error;
  }
  if (value < MIN_REFRESH_INTERVAL_MS) {
    const error = new Error(`refreshIntervalMs must be at least ${MIN_REFRESH_INTERVAL_MS} ms`);
    error.status = 400;
    throw error;
  }
  return Math.floor(value);
}

/**
 * Compute the cell map (A1 ref -> { value, type }) a table occupies.
 * @param {{targetCell: string, columns: Array<{name: string, type: string}>, rows: any[][]}} table
 * @returns {Map<string, {value: any, type: string}>}
 */
export function tableCellMap(table) {
  const start = parseCellRef(table.targetCell);
  const cells = new Map();
  table.columns.forEach((column, colIndex) => {
    cells.set(cellRef(start.row, start.col + colIndex), { value: column.name, type: 'text' });
  });
  table.rows.forEach((row, rowIndex) => {
    table.columns.forEach((column, colIndex) => {
      const value = Array.isArray(row) ? row[colIndex] : row?.[column.name];
      cells.set(cellRef(start.row + 1 + rowIndex, start.col + colIndex), {
        value: value ?? null,
        type: column.type,
      });
    });
  });
  return cells;
}

/**
 * Background scheduler that refreshes linked tables on an interval.
 */
export class RefreshScheduler {
  /**
   * @param {object} [options]
   * @param {WorkbookStore} [options.store] - workbook store used to load/save workbooks
   * @param {object} [options.db] - node:sqlite database holding the connections
   * @param {Function} [options.runQuery] - (connection, sql, params) => { columns, rows }
   * @param {string} [options.schedulesPath] - JSON file holding the persisted schedules
   * @param {object} [options.logger] - object with info/warn/error methods
   * @param {object} [options.timers] - { setInterval, clearInterval } injection point
   */
  constructor(options = {}) {
    this.store = options.store ?? new WorkbookStore({ dir: options.dir });
    this.db = options.db ?? null;
    this.runQuery = options.runQuery ?? defaultRunQuery;
    this.logger = options.logger ?? console;
    this.timers = options.timers ?? { setInterval, clearInterval };
    this.schedulesPath = options.schedulesPath ?? join(this.store.dir, '..', 'refresh-schedules.json');
    /** @type {Map<string, object>} */
    this.schedules = new Map();
    /** @type {Map<string, any>} */
    this.timerHandles = new Map();
    this.started = false;
  }

  /** All schedules as plain objects. */
  list() {
    return [...this.schedules.values()].map((schedule) => ({ ...schedule }));
  }

  /** One schedule, or null. */
  get(workbookId, tableId) {
    const schedule = this.schedules.get(scheduleKey(workbookId, tableId));
    return schedule ? { ...schedule } : null;
  }

  /**
   * Register (or update) a schedule.
   * @param {object} options
   * @param {string} options.workbookId
   * @param {string} options.tableId
   * @param {number} [options.refreshIntervalMs]
   * @param {boolean} [options.enabled]
   * @param {string} [options.connectionId]
   * @returns {object} the stored schedule
   */
  schedule(options = {}) {
    const { workbookId, tableId } = options;
    if (!workbookId || !tableId) {
      const error = new Error('workbookId and tableId are required');
      error.status = 400;
      throw error;
    }
    const refreshIntervalMs = validateRefreshInterval(
      options.refreshIntervalMs ?? this.get(workbookId, tableId)?.refreshIntervalMs ?? DEFAULT_REFRESH_INTERVAL_MS,
    );
    const key = scheduleKey(workbookId, tableId);
    const previous = this.schedules.get(key);
    const schedule = {
      workbookId,
      tableId,
      connectionId: options.connectionId ?? previous?.connectionId ?? null,
      refreshIntervalMs,
      enabled: options.enabled === undefined ? (previous?.enabled ?? true) : Boolean(options.enabled),
      lastRefresh: previous?.lastRefresh ?? null,
      lastError: previous?.lastError ?? null,
    };
    this.schedules.set(key, schedule);
    this.persist();
    this.applyTimer(schedule);
    this.writeTableMetadata(schedule);
    return { ...schedule };
  }

  /**
   * Remove a schedule.
   * @param {string} workbookId
   * @param {string} tableId
   * @returns {boolean} true when a schedule was removed
   */
  unschedule(workbookId, tableId) {
    const key = scheduleKey(workbookId, tableId);
    const existed = this.schedules.delete(key);
    this.clearTimer(key);
    if (existed) this.persist();
    return existed;
  }

  /** Start the scheduler: load persisted schedules and arm their timers. */
  start() {
    this.load();
    for (const schedule of this.schedules.values()) this.applyTimer(schedule);
    this.started = true;
    return this;
  }

  /** Stop the scheduler: clear all timers (schedules stay persisted). */
  stop() {
    for (const key of [...this.timerHandles.keys()]) this.clearTimer(key);
    this.started = false;
    return this;
  }

  /** Load persisted schedules from disk. */
  load() {
    if (!existsSync(this.schedulesPath)) return this.list();
    try {
      const raw = JSON.parse(readFileSync(this.schedulesPath, 'utf8'));
      const entries = Array.isArray(raw) ? raw : (raw.schedules ?? []);
      for (const entry of entries) {
        if (!entry?.workbookId || !entry?.tableId) continue;
        const key = scheduleKey(entry.workbookId, entry.tableId);
        this.schedules.set(key, {
          workbookId: entry.workbookId,
          tableId: entry.tableId,
          connectionId: entry.connectionId ?? null,
          refreshIntervalMs: Number(entry.refreshIntervalMs) || DEFAULT_REFRESH_INTERVAL_MS,
          enabled: entry.enabled !== false,
          lastRefresh: entry.lastRefresh ?? null,
          lastError: entry.lastError ?? null,
        });
      }
    } catch (err) {
      this.logger.error?.(`[refresh-scheduler] could not read schedules: ${err.message}`);
    }
    return this.list();
  }

  /** Persist the schedules to disk. */
  persist() {
    try {
      mkdirSync(dirname(this.schedulesPath), { recursive: true });
      writeFileSync(
        this.schedulesPath,
        JSON.stringify({ schedules: this.list() }, null, 2),
        'utf8',
      );
    } catch (err) {
      this.logger.error?.(`[refresh-scheduler] could not persist schedules: ${err.message}`);
    }
  }

  /** Arm (or re-arm) the timer of one schedule. */
  applyTimer(schedule) {
    const key = scheduleKey(schedule.workbookId, schedule.tableId);
    this.clearTimer(key);
    if (!schedule.enabled) return;
    const handle = this.timers.setInterval(() => {
      this.runScheduled(schedule.workbookId, schedule.tableId).catch((err) => {
        this.logger.error?.(`[refresh-scheduler] refresh failed: ${err.message}`);
      });
    }, schedule.refreshIntervalMs);
    if (handle && typeof handle.unref === 'function') handle.unref();
    this.timerHandles.set(key, handle);
  }

  /** Clear the timer of one schedule. */
  clearTimer(key) {
    const handle = this.timerHandles.get(key);
    if (handle !== undefined) {
      this.timers.clearInterval(handle);
      this.timerHandles.delete(key);
    }
  }

  /**
   * Refresh one table, logging (but not rethrowing) query failures.
   * @param {string} workbookId
   * @param {string} tableId
   * @returns {Promise<object>} the refresh result
   */
  async runScheduled(workbookId, tableId) {
    try {
      const result = await this.refreshLinkedTable(workbookId, tableId);
      const schedule = this.schedules.get(scheduleKey(workbookId, tableId));
      if (schedule) {
        schedule.lastRefresh = result.lastRefresh;
        schedule.lastError = null;
        this.persist();
      }
      return result;
    } catch (err) {
      const schedule = this.schedules.get(scheduleKey(workbookId, tableId));
      if (schedule) {
        schedule.lastError = err.message;
        this.persist();
      }
      this.logger.error?.(`[refresh-scheduler] refresh of ${workbookId}/${tableId} failed: ${err.message}`);
      throw err;
    }
  }

  /**
   * Re-query a linked table and update its sheet range.
   * Only cells whose value changed are written.
   * @param {string} workbookId
   * @param {string} tableId
   * @param {object} [options]
   * @param {string} [options.query] - optional query override
   * @returns {Promise<{table: object, changed: string[], removed: string[], lastRefresh: string}>}
   */
  async refreshLinkedTable(workbookId, tableId, options = {}) {
    const workbook = this.store.load(workbookId);
    if (!workbook) {
      const error = new Error('Workbook not found');
      error.status = 404;
      throw error;
    }
    const table = workbook.linkedTable(tableId);
    if (!table) {
      const error = new Error('Linked table not found');
      error.status = 404;
      throw error;
    }
    const connection = this.db ? getConnection(this.db, table.connectionId) : null;
    if (this.db && !connection) {
      const error = new Error('Connection not found');
      error.status = 404;
      throw error;
    }
    const statement = options.query && String(options.query).trim() ? String(options.query) : table.query;
    const result = await this.runQuery(connection, statement, []);
    const columns = result.columns ?? [];
    const rows = result.rows ?? [];

    const sheet = workbook.sheets.find((s) => s.id === table.sheetId) ?? workbook.sheet(table.sheetId ?? 'Sheet1');
    if (!sheet.cells) sheet.cells = {};

    const oldRange = table.range;
    const oldRefs = [];
    for (let row = oldRange.startRow; row <= oldRange.endRow; row += 1) {
      for (let col = oldRange.startCol; col <= oldRange.endCol; col += 1) {
        oldRefs.push(cellRef(row, col));
      }
    }

    const next = { ...table, columns, rows };
    const nextCells = tableCellMap(next);

    const changed = [];
    for (const [ref, cell] of nextCells) {
      const current = sheet.cells[ref];
      if (!current || current.value !== cell.value || current.type !== cell.type) {
        sheet.cells[ref] = { value: cell.value, type: cell.type };
        changed.push(ref);
      }
    }
    const removed = [];
    for (const ref of oldRefs) {
      if (!nextCells.has(ref)) {
        delete sheet.cells[ref];
        removed.push(ref);
      }
    }

    const lastRefresh = new Date().toISOString();
    table.update(columns, rows, lastRefresh);
    if (statement !== table.query) table.query = statement;
    this.store.save(workbook);

    return {
      table: table.toJSON(),
      changed,
      removed,
      lastRefresh,
    };
  }

  /**
   * Store the schedule on the linked table metadata so it is persisted with
   * the workbook document as well.
   */
  writeTableMetadata(schedule) {
    try {
      const workbook = this.store.load(schedule.workbookId);
      if (!workbook) return;
      const table = workbook.linkedTable(schedule.tableId);
      if (!table) return;
      table.refreshIntervalMs = schedule.refreshIntervalMs;
      table.enabled = schedule.enabled;
      this.store.save(workbook);
    } catch (err) {
      this.logger.error?.(`[refresh-scheduler] could not store table metadata: ${err.message}`);
    }
  }
}

export default { RefreshScheduler, MIN_REFRESH_INTERVAL_MS, DEFAULT_REFRESH_INTERVAL_MS, scheduleKey, validateRefreshInterval, tableCellMap };
