// GridSight workbook data API (US0097).
// Routes:
//   POST /api/workbooks/:id/import   { csv, sheet? }        -> 200 { sheet, rows, cols }
//   GET  /api/workbooks/:id/export?format=csv|xlsx          -> 200 file download
//   GET  /api/workbooks/:id/data                            -> 200 { sheets: [...] }
//
// The import route accepts the CSV either as a JSON string (`csv`) or as a
// base64 encoded string (`csvBase64`). The export route returns CSV or XLSX
// bytes; both are reachable through a read-only share link.

import { randomUUID } from 'node:crypto';
import { HttpError } from '../http/router.mjs';
import {
  ensureSheet,
  importCsvIntoSheet,
  listCells,
  listSheets,
  recalcSheet,
  upsertCell,
  workbookData,
} from '../sheets/cells.mjs';
import { createXlsx } from '../sheets/xlsx.mjs';
import { parseRef } from '../sheets/formula.mjs';
import { parseCSV, serializeCSV, detectDelimiter } from '../io/csv.ts';
import { parseMultipartFile } from '../io/multipart.mjs';
import { generatePrintHTML } from '../io/print.ts';

function workbookExists(db, workbookId) {
  return db.prepare('SELECT id FROM workbooks WHERE id = ?').get(workbookId);
}

function csvTextFromBody(body) {
  if (typeof body?.csv === 'string') return body.csv;
  if (typeof body?.csvBase64 === 'string') {
    return Buffer.from(body.csvBase64, 'base64').toString('utf8');
  }
  if (typeof body?.data === 'string') return body.data;
  return null;
}

/** Sheet name from an uploaded file name, without its extension. */
export function sheetNameFromFilename(filename) {
  const base = String(filename ?? '').split(/[\\/]/).pop() ?? '';
  const withoutExtension = base.replace(/\.[^.]+$/, '');
  return withoutExtension.trim() || 'Sheet1';
}

/** Rows of a sheet as plain strings, ready for serialization. */
export function sheetToRows(sheet) {
  const cells = sheet.cells ?? [];
  const maxRow = cells.reduce((max, c) => Math.max(max, c.row), 0);
  const maxCol = cells.reduce((max, c) => Math.max(max, c.col), 0);
  const rows = [];
  for (let row = 1; row <= maxRow; row += 1) {
    const values = [];
    for (let col = 1; col <= maxCol; col += 1) {
      const cell = cells.find((c) => c.row === row && c.col === col);
      const value = cell?.value ?? '';
      values.push(value === null || value === undefined ? '' : String(value));
    }
    rows.push(values);
  }
  return rows;
}

/** Create a workbook for an import that did not target an existing one. */
function createWorkbookForImport(db, name) {
  const id = randomUUID();
  db.prepare('INSERT INTO workbooks (id, name) VALUES (?, ?)').run(id, name);
  return id;
}

function sheetToCsv(sheet) {
  const rows = sheetToRows(sheet);
  return rows.length === 0 ? '' : `${serializeCSV(rows)}\n`;
}

/**
 * Build the workbook data handlers bound to a database.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createWorkbookDataHandlers(db) {
  return {
    /**
     * POST /api/workbooks/:id/import — import CSV/TSV into a sheet.
     *
     * Accepts either a JSON body ({ csv } / { csvBase64 } / { data }) or a
     * multipart/form-data upload with a file part. For an upload the sheet is
     * named after the uploaded file name (without its extension), or 'Sheet1'
     * when no name is available.
     */
    async importCsv(req, res) {
      const workbookId = req.params.id;
      const contentType = String(req.headers?.['content-type'] ?? '');

      if (contentType.toLowerCase().startsWith('multipart/form-data')) {
        const file = parseMultipartFile(req.rawBody ?? Buffer.alloc(0), contentType);
        if (!file) throw new HttpError(400, 'multipart file part is required');
        const text = file.data.toString('utf8');
        const delimiter = /\.tsv$/i.test(file.filename)
          ? '\t'
          : detectDelimiter(text.split('\n').slice(0, 10).join('\n'));
        const rows = parseCSV(text, delimiter);
        const sheetName = sheetNameFromFilename(file.filename);
        const targetId = workbookExists(db, workbookId) ? workbookId : createWorkbookForImport(db, sheetName);
        const sheet = ensureSheet(db, targetId, sheetName);
        let cols = 0;
        rows.forEach((row, rowIndex) => {
          cols = Math.max(cols, row.length);
          row.forEach((value, colIndex) => {
            upsertCell(db, sheet.id, rowIndex + 1, colIndex + 1, { value });
          });
        });
        recalcSheet(db, sheet.id);
        res.status(200).json({
          workbookId: targetId,
          sheet: { id: sheet.id, name: sheet.name },
          rows: rows.length,
          cols,
        });
        return;
      }

      if (!workbookExists(db, workbookId)) throw new HttpError(404, 'workbook not found');
      const csv = csvTextFromBody(req.body);
      if (csv === null) {
        throw new HttpError(400, 'csv (CSV text) or csvBase64 is required');
      }
      const sheetName = typeof req.body?.sheet === 'string' && req.body.sheet.trim()
        ? req.body.sheet.trim()
        : 'Sheet1';
      const result = importCsvIntoSheet(db, workbookId, csv, sheetName);
      res.status(200).json({
        sheet: { id: result.sheet.id, name: result.sheet.name },
        rows: result.rows,
        cols: result.cols,
      });
    },

    /** GET /api/workbooks/:id/data — sheets and cells of a workbook. */
    async getData(req, res) {
      const workbookId = req.params.id;
      if (!workbookExists(db, workbookId)) throw new HttpError(404, 'workbook not found');
      res.json(workbookData(db, workbookId));
    },

    /**
     * GET /api/workbooks/:id/export?format=csv|tsv|xlsx|print — export the workbook.
     *
     * CSV and TSV export the active sheet only (the first sheet, or the sheet
     * named by the `sheet` query parameter). XLSX exports every sheet.
     */
    async exportWorkbook(req, res) {
      const workbookId = req.params.id;
      if (!workbookExists(db, workbookId)) throw new HttpError(404, 'workbook not found');
      const format = String(req.query?.format ?? 'csv').toLowerCase();
      const sheets = listSheets(db, workbookId).map((sheet) => ({
        name: sheet.name,
        cells: listCells(db, sheet.id),
      }));

      if (format === 'xlsx') {
        const buffer = createXlsx(sheets);
        res.writeHead(200, {
          'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'content-length': buffer.length,
          'content-disposition': `attachment; filename="workbook-${workbookId}.xlsx"`,
        });
        res.end(buffer);
        return;
      }
      if (format === 'print') {
        const requested = typeof req.query?.sheet === 'string' ? req.query.sheet : null;
        const active = requested
          ? sheets.find((sheet) => sheet.name === requested)
          : sheets[0];
        if (!active) throw new HttpError(404, 'sheet not found');
        const pageSize = String(req.query?.pageSize ?? 'A4');
        const orientation = String(req.query?.orientation ?? 'portrait');
        if (!['A4', 'Letter'].includes(pageSize)) throw new HttpError(400, 'pageSize must be A4 or Letter');
        if (!['portrait', 'landscape'].includes(orientation)) throw new HttpError(400, 'orientation must be portrait or landscape');
        const html = generatePrintHTML(active, {
          pageSize,
          orientation,
          showGridlines: req.query?.showGridlines !== 'false',
          repeatHeaders: req.query?.repeatHeaders !== 'false',
        });
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-length': Buffer.byteLength(html),
          'content-disposition': 'attachment; filename="print.html"',
        });
        res.end(html);
        return;
      }
      if (format === 'csv' || format === 'tsv') {
        const requested = typeof req.query?.sheet === 'string' ? req.query.sheet : null;
        const active = requested
          ? sheets.find((sheet) => sheet.name === requested)
          : sheets[0];
        if (!active) throw new HttpError(404, 'sheet not found');
        const delimiter = format === 'tsv' ? '\t' : ',';
        const rows = sheetToRows(active);
        const text = rows.length === 0 ? '' : `${serializeCSV(rows, delimiter)}\n`;
        res.writeHead(200, {
          'content-type': format === 'tsv'
            ? 'text/tab-separated-values; charset=utf-8'
            : 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="workbook-${workbookId}.${format}"`,
        });
        res.end(text);
        return;
      }
      throw new HttpError(400, 'format must be csv, tsv, xlsx or print');
    },

    /**
     * PUT /api/workbooks/:id/cells — write cells (values and/or formulas) and
     * recalculate the affected sheet.
     */
    async putCells(req, res) {
      const workbookId = req.params.id;
      if (!workbookExists(db, workbookId)) throw new HttpError(404, 'workbook not found');
      const sheetName = typeof req.body?.sheet === 'string' && req.body.sheet.trim()
        ? req.body.sheet.trim()
        : 'Sheet1';
      const cells = Array.isArray(req.body?.cells) ? req.body.cells : [];
      if (cells.length === 0) throw new HttpError(400, 'cells must be a non-empty array');

      const sheet = ensureSheet(db, workbookId, sheetName);
      for (const cell of cells) {
        const ref = parseRef(cell?.cell ?? cell?.ref);
        if (!ref) throw new HttpError(400, `invalid cell reference: ${cell?.cell ?? cell?.ref}`);
        upsertCell(db, sheet.id, ref.row, ref.col, {
          value: cell.value,
          formula: cell.formula ?? null,
        });
      }
      recalcSheet(db, sheet.id);
      res.status(200).json({
        sheet: { id: sheet.id, name: sheet.name },
        cells: listCells(db, sheet.id),
      });
    },
  };
}

/**
 * Register the workbook data routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function registerWorkbookDataRoutes(router, db) {
  const handlers = createWorkbookDataHandlers(db);
  router.post('/api/workbooks/:id/import', handlers.importCsv);
  router.get('/api/workbooks/:id/data', handlers.getData);
  router.get('/api/workbooks/:id/export', handlers.exportWorkbook);
  router.put('/api/workbooks/:id/cells', handlers.putCells);
  return router;
}

export default { createWorkbookDataHandlers, registerWorkbookDataRoutes };
