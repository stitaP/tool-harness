// GridSight - Grid Viewport Component
// Pure helpers for computing which rows/columns of the grid are visible.
//
// Plain ES module, no build step. The helper is shared by the spreadsheet
// component so the header strips and the grid canvas always agree on the
// visible range.

/**
 * Compute the visible row/column range for a scrollable grid viewport.
 *
 * @param {object} options
 * @param {number} options.viewportWidth - visible width in pixels
 * @param {number} options.viewportHeight - visible height in pixels
 * @param {number} options.rowHeight - row height in pixels
 * @param {number} options.colWidth - column width in pixels
 * @param {number} [options.totalRows] - total number of rows
 * @param {number} [options.totalCols] - total number of columns
 * @param {number} [options.overscan] - extra rows/columns rendered off-screen
 * @returns {{visibleCols: number, visibleRows: number, totalRows: number, totalCols: number}}
 */
export function computeVisibleRange({
  viewportWidth = 0,
  viewportHeight = 0,
  rowHeight = 24,
  colWidth = 80,
  totalRows = 1000,
  totalCols = 26,
  overscan = 2,
} = {}) {
  const safeRowHeight = rowHeight > 0 ? rowHeight : 24;
  const safeColWidth = colWidth > 0 ? colWidth : 80;

  const visibleCols = Math.min(
    totalCols,
    Math.ceil(viewportWidth / safeColWidth) + overscan
  );
  const visibleRows = Math.min(
    totalRows,
    Math.ceil(viewportHeight / safeRowHeight) + overscan
  );

  return {
    visibleCols: Math.max(1, visibleCols),
    visibleRows: Math.max(1, visibleRows),
    totalRows,
    totalCols,
  };
}

export default computeVisibleRange;
