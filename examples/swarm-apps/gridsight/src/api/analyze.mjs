// Analyze + ML evaluation API for the Analyze screen (US0244).
//
// POST /api/analyze      -> insights + fractal layout for a 2D table
// POST /api/ml/evaluate  -> evaluate one formula (e.g. =ML.FORECAST(...)) against a table
//
// Reuses the existing engines:
//   src/ml/insights.mjs          -> computeInsights
//   src/analyze/fractalLayout.mjs -> computeFractalLayout
//   src/formula/evaluator.mjs    -> Evaluator
//   src/ml/functions.ts          -> registerMLFunctions

import { computeInsights } from '../ml/insights.mjs';
import { computeFractalLayout } from '../analyze/fractalLayout.mjs';
import { Evaluator } from '../formula/evaluator.mjs';
import { FunctionRegistry } from '../formula/function-registry.ts';
import { registerMLFunctions } from '../ml/functions.ts';
import { Workbook } from '../grid/workbook.mjs';

/**
 * Convert a 2D table (first row = headers) into row objects.
 * @param {Array<Array>} table
 * @returns {Array<Object>}
 */
export function tableToRecords(table) {
  if (!Array.isArray(table) || table.length === 0) return [];
  const headers = (table[0] || []).map((h, i) => (h === null || h === undefined || h === '' ? `Column${i + 1}` : String(h)));
  return table.slice(1).map((row) => {
    const record = {};
    headers.forEach((header, i) => { record[header] = row?.[i] ?? null; });
    return record;
  });
}

/**
 * Coerce a cell value: numeric strings become numbers so the ML functions
 * (which require numeric matrices) can consume them.
 * @param {*} value
 * @returns {*}
 */
function coerceCellValue(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed !== '' && Number.isFinite(Number(trimmed))) return Number(trimmed);
  }
  return value;
}

/**
 * Build a workbook with one sheet holding the table (headers in row 1).
 * @param {Array<Array>} table
 * @param {string} sheetName
 * @returns {Workbook}
 */
export function tableToWorkbook(table, sheetName = 'Sheet1') {
  const workbook = new Workbook('Analyze');
  const sheet = workbook.getOrCreateSheet(sheetName);
  if (!Array.isArray(table)) return workbook;
  table.forEach((row, r) => {
    (row || []).forEach((value, c) => {
      if (value === null || value === undefined || value === '') return;
      sheet.setCell(r, c, coerceCellValue(value));
    });
  });
  return workbook;
}

/** Handle POST /api/analyze */
export async function handleAnalyze(req, res) {
  try {
    const { table, sheetName = 'Sheet1', range, options = {} } = req.body || {};
    if (!Array.isArray(table) || table.length < 2) {
      return res.status(400).json({ status: 'error', message: 'table with a header row and at least one data row is required' });
    }

    const records = tableToRecords(table);
    const insights = computeInsights(records, { ...options, sheetName });
    // records start below the header row: an outlier's row and cell are one row further down the table
    for (const o of insights.outliers ?? []) {
      o.rowIndex += 1;
      if (o.insightRef?.range) o.insightRef.range = o.insightRef.range.replace(/([A-Z]+)(\d+)/g, (_, col, row) => `${col}${Number(row) + 1}`);
    }
    const layoutNodes = computeFractalLayout(insights, options.layoutOptions ?? {});

    return res.status(200).json({ status: 'ok', insights, layoutNodes, range: range ?? null });
  } catch (error) {
    return res.status(500).json({ status: 'error', message: error.message || 'analysis failed' });
  }
}

/** Handle POST /api/ml/evaluate */
export async function handleMlEvaluate(req, res) {
  try {
    const { formula, table, sheetName = 'Sheet1' } = req.body || {};
    if (typeof formula !== 'string' || !formula.trim()) {
      return res.status(400).json({ status: 'error', message: 'formula is required' });
    }

    const workbook = tableToWorkbook(Array.isArray(table) ? table : [], sheetName);
    const sheet = workbook.getOrCreateSheet(sheetName);

    // Put the formula in a cell far away from the data so the spill has room.
    const targetRow = 0;
    const targetCol = 12;
    sheet.setFormula(targetRow, targetCol, formula);

    const registry = new FunctionRegistry();
    registerMLFunctions(registry);
    const evaluator = new Evaluator({ functionRegistry: registry });

    const value = evaluator.evaluateCell(workbook, sheetName, { row: targetRow, col: targetCol });
    const isError = typeof value === 'string' && value.startsWith('#');

    return res.status(200).json({
      status: isError ? 'error' : 'ok',
      formula,
      value: isError ? null : value,
      display: isError ? value : formatValue(value),
      message: isError ? value : undefined,
    });
  } catch (error) {
    return res.status(500).json({ status: 'error', message: error.message || 'evaluation failed' });
  }
}

function formatValue(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    const first = value[0];
    return Array.isArray(first) ? formatValue(first[0]) : formatValue(first);
  }
  if (typeof value === 'number') return String(Math.round(value * 1e6) / 1e6);
  return String(value);
}

/**
 * Register the analyze routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 */
export function registerAnalyzeRoutes(router) {
  router.post('/api/analyze', handleAnalyze);
  router.post('/api/ml/evaluate', handleMlEvaluate);
  return router;
}

export default registerAnalyzeRoutes;
