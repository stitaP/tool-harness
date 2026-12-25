// GridSight workbook CRUD API (US0014).
// REST handlers for /api/workbooks backed by the SQLite storage layer (US0012):
//   GET /api/workbooks        -> 200 [workbook, ...]
//   POST /api/workbooks       -> 201 workbook   (body: { name })
//   GET /api/workbooks/:id    -> 200 workbook | 404
//   PUT /api/workbooks/:id    -> 200 workbook   (body: { name }) | 404
//
// Handlers are plain (req, res) functions so they plug into the Router (US0013).

import { randomUUID } from 'node:crypto';
import { HttpError } from '../http/router.mjs';
import {
  ensureSheet,
  listCells,
  listSheets,
  recalcSheet,
  upsertCell,
} from '../sheets/cells.mjs';
import { parseRef } from '../sheets/formula.mjs';
import { XLSXReader } from '../io/xlsx.ts';

const COLUMNS = 'id, name, created_at, updated_at';

function validateName(name) {
  return typeof name === 'string' && name.trim().length > 0;
}

/**
 * Build the workbook CRUD handlers bound to a DatabaseSync instance.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createWorkbookHandlers(db) {
  const statements = {
    list: db.prepare(`SELECT ${COLUMNS} FROM workbooks ORDER BY created_at, id`),
    get: db.prepare(`SELECT ${COLUMNS} FROM workbooks WHERE id = ?`),
    insert: db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)'),
    update: db.prepare(
      `UPDATE workbooks SET name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
    ),
  };

  return {
    /** GET /api/workbooks — list all workbooks. */
    async listWorkbooks(req, res) {
      res.json(statements.list.all());
    },

    /** POST /api/workbooks — create a workbook from { name }. */
    async createWorkbook(req, res) {
      const name = req.body?.name;
      if (!validateName(name)) {
        throw new HttpError(400, 'name is required and must be a non-empty string');
      }
      const id = randomUUID();
      const userId = req.user?.id ?? null;
      statements.insert.run(id, name.trim());
      if (userId !== null) {
        db.prepare(
          'INSERT OR REPLACE INTO workbook_ownership (workbook_id, user_id) VALUES (?, ?)',
        ).run(id, userId);
      }
      const workbook = statements.get.get(id);
      res.status(201).json(workbook);
    },

    /** POST /api/workbooks/:id/import - replace workbook data from an XLSX upload. */
    async importWorkbook(req, res) {
      const id = req.params.id;
      const existing = statements.get.get(id);
      if (!existing) throw new HttpError(404, 'workbook not found');
      const bytes = req.rawBody
        ?? (typeof req.body?.data === 'string' ? Buffer.from(req.body.data, 'base64') : null);
      if (!bytes || bytes.length === 0) throw new HttpError(400, 'an XLSX file is required');

      let imported;
      try {
        imported = new XLSXReader().read(bytes);
      } catch (error) {
        throw new HttpError(400, `invalid XLSX: ${error.message}`);
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM sheets WHERE workbook_id = ?').run(id);
        for (const importedSheet of imported.sheets) {
          const sheet = ensureSheet(db, id, importedSheet.name);
          for (const cell of importedSheet.cells) {
            const value = cell.value instanceof Date ? cell.value.toISOString() : cell.value;
            upsertCell(db, sheet.id, cell.row, cell.col, { value, formula: cell.formula });
          }
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      const workbook = statements.get.get(id);
      const sheets = listSheets(db, id).map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        position: sheet.position,
        cells: listCells(db, sheet.id),
      }));
      res.status(200).json({ ...workbook, sheets });
    },

    /** GET /api/workbooks/:id - read one workbook (with its sheets and cells). */
    async getWorkbook(req, res) {
      const workbook = statements.get.get(req.params.id);
      if (!workbook) throw new HttpError(404, 'workbook not found');
      const sheets = listSheets(db, workbook.id).map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        position: sheet.position,
        cells: listCells(db, sheet.id),
      }));
      res.json({ ...workbook, sheets });
    },

    /**
     * PUT /api/workbooks/:id - rename a workbook and/or write cells.
     * Body: { name?, sheet?, cells?: [{ cell, value?, formula? }] }
     * Formulas are recalculated before the response is sent.
     */
    async updateWorkbook(req, res) {
      const id = req.params.id;
      const existing = statements.get.get(id);
      if (!existing) throw new HttpError(404, 'workbook not found');
      const body = req.body ?? {};
      const cells = Array.isArray(body.cells) ? body.cells : [];

      if (body.name !== undefined) {
        if (!validateName(body.name)) {
          throw new HttpError(400, 'name is required and must be a non-empty string');
        }
        statements.update.run(body.name.trim(), id);
      } else if (cells.length === 0) {
        throw new HttpError(400, 'name is required and must be a non-empty string');
      }

      if (cells.length > 0) {
        const sheetName = typeof body.sheet === 'string' && body.sheet.trim()
          ? body.sheet.trim()
          : 'Sheet1';
        const sheet = ensureSheet(db, id, sheetName);
        for (const cell of cells) {
          const ref = parseRef(cell?.cell ?? cell?.ref);
          if (!ref) throw new HttpError(400, `invalid cell reference: ${cell?.cell ?? cell?.ref}`);
          upsertCell(db, sheet.id, ref.row, ref.col, {
            value: cell.value,
            formula: cell.formula ?? null,
          });
        }
        recalcSheet(db, sheet.id);
      }

      const workbook = statements.get.get(id);
      const sheets = listSheets(db, id).map((s) => ({
        id: s.id,
        name: s.name,
        position: s.position,
        cells: listCells(db, s.id),
      }));
      res.status(200).json({ ...workbook, sheets });
    },
  };
}

/**
 * Register the workbook routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function registerWorkbookRoutes(router, db) {
  const handlers = createWorkbookHandlers(db);
  router.get('/api/workbooks', handlers.listWorkbooks);
  router.post('/api/workbooks', handlers.createWorkbook);
  router.get('/api/workbooks/:id', handlers.getWorkbook);
  router.put('/api/workbooks/:id', handlers.updateWorkbook);
  router.post('/api/workbooks/:id/import', handlers.importWorkbook);
  return router;
}
