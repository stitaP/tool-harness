// GridSight insights API endpoint (US0077)
// POST /api/insights - compute insights for a workbook table and return fractal layout

import { db } from '../db/sqlite.mjs';
import { listSheets, listCells } from '../sheets/cells.mjs';
import { computeFractalLayout } from '../analyze/fractalLayout.mjs';
import { computeInsights as computeRealInsights } from '../ml/insights.mjs';

/**
 * Extract a table range as a 2D array from sheet cells.
 * @param {Array} cells - array of {row, col, value} objects
 * @param {string} range - A1 notation range (e.g., "A1:E100")
 * @returns {Array<Array>} 2D array of values
 */
function extractRange(cells, range) {
  if (!range) {
    // Return all cells as 2D array
    const maxRow = Math.max(...cells.map(c => c.row), 0);
    const maxCol = Math.max(...cells.map(c => c.col), 0);
    const grid = [];
    for (let r = 1; r <= maxRow; r++) {
      const row = [];
      for (let c = 1; c <= maxCol; c++) {
        const cell = cells.find(cel => cel.row === r && cel.col === c);
        row.push(cell ? cell.value : null);
      }
      grid.push(row);
    }
    return grid;
  }

  // Parse A1 notation range (simple implementation)
  const match = range.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
  if (!match) return [];

  const [, startCol, startRow, endCol, endRow] = match;
  const colToNum = (col) => col.charCodeAt(0) - 'A'.charCodeAt(0) + 1;
  const startC = colToNum(startCol);
  const endC = colToNum(endCol);
  const startR = parseInt(startRow, 10);
  const endR = parseInt(endRow, 10);

  const grid = [];
  for (let r = startR; r <= endR; r++) {
    const row = [];
    for (let c = startC; c <= endC; c++) {
      const cell = cells.find(cel => cel.row === r && cel.col === c);
      row.push(cell ? cell.value : null);
    }
    grid.push(row);
  }
  return grid;
}

/**
 * Compute insights from a 2D table using the real insights engine.
 * @param {Array<Array>} table - 2D array of values
 * @returns {Object} insights object
 */
function computeInsights(table) {
  if (!table || table.length === 0) {
    return { correlations: [], clusters: [], outliers: [], trends: [], seasonality: [] };
  }

  // Convert 2D array to array of objects for computeRealInsights
  const headers = table[0] || [];
  const dataRows = table.slice(1);
  const tableData = dataRows.map(row => {
    const obj = {};
    headers.forEach((header, i) => {
      obj[header] = row[i];
    });
    return obj;
  });

  try {
    return computeRealInsights(tableData, { sheetName: 'Sheet1' });
  } catch (error) {
    console.error('Insights computation error:', error);
    return { correlations: [], clusters: [], outliers: [], trends: [], seasonality: [] };
  }
}

/**
 * Handle POST /api/insights request.
 * @param {object} req - HTTP request with body {workbookId, sheetName, tableRange, options}
 * @param {object} res - HTTP response
 */
export async function handleInsights(req, res) {
  try {
    const { workbookId, sheetName, tableRange, options } = req.body || {};

    if (!workbookId || !sheetName) {
      return res.status(400).json({
        status: 'error',
        message: 'workbookId and sheetName are required'
      });
    }

    // Load workbook and sheet
    const sheets = listSheets(db, workbookId);
    const sheet = sheets.find(s => s.name === sheetName);

    if (!sheet) {
      return res.status(404).json({
        status: 'error',
        message: `Sheet '${sheetName}' not found in workbook`
      });
    }

    // Get cells for the sheet
    const cells = listCells(db, sheet.id);

    // Extract table range
    const table = extractRange(cells, tableRange);

    if (table.length === 0) {
      return res.status(400).json({
        status: 'error',
        message: 'No data found in the specified range'
      });
    }

    // Compute insights
    const insights = computeInsights(table);

    // Compute fractal layout
    const layoutNodes = computeFractalLayout(insights, options);

    return res.status(200).json({
      status: 'ok',
      insights,
      layoutNodes
    });

  } catch (error) {
    console.error('Insights API error:', error);
    return res.status(500).json({
      status: 'error',
      message: error.message || 'Internal server error'
    });
  }
}

/**
 * Register the insights routes on a Router instance.
 * @param {import('../http/router.mjs').Router} router
 */
export function registerInsightsRoutes(router) {
  router.post('/api/insights', handleInsights);
  return router;
}