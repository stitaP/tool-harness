// GridSight grid renderer shim with comment indicator support (US0094).
// Provides cell rendering with comment indicator integration.

import {
  addCommentIndicator,
  removeCommentIndicator,
  updateCellCommentIndicator,
  initCommentIndicators,
  CSS_CLASSES,
  COMMENT_INDICATOR_COLOR,
  COMMENT_INDICATOR_SIZE,
} from './grid-comments.mjs';

/**
 * Render a cell with optional comment indicator
 * @param {Object} cellData - Cell data object
 * @param {string} cellData.cell - Cell reference (e.g., 'A1')
 * @param {string} cellData.value - Cell value
 * @param {Array} cellData.comments - Array of comments for this cell
 * @returns {HTMLTableCellElement} Rendered cell element
 */
export function renderCell(cellData) {
  const td = document.createElement('td');
  td.dataset.cell = cellData.cell;
  td.contentEditable = 'true';
  td.textContent = cellData.value ?? '';
  
  // Add comment indicator if cell has comments
  if (cellData.comments && cellData.comments.length > 0) {
    addCommentIndicator(td, true);
  }
  
  return td;
}

/**
 * Render a row of cells
 * @param {number} rowIndex - Row index (1-based)
 * @param {Array} cellsData - Array of cell data objects
 * @returns {HTMLTableRowElement} Rendered row element
 */
export function renderRow(rowIndex, cellsData) {
  const tr = document.createElement('tr');
  
  // Row header
  const rowHeader = document.createElement('th');
  rowHeader.textContent = String(rowIndex);
  tr.appendChild(rowHeader);
  
  // Cells
  cellsData.forEach(cellData => {
    const td = renderCell(cellData);
    tr.appendChild(td);
  });
  
  return tr;
}

/**
 * Render the grid table header
 * @param {number} numCols - Number of columns
 * @returns {HTMLTableSectionElement} Rendered thead element
 */
export function renderHeader(numCols) {
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  
  // Corner cell
  const corner = document.createElement('th');
  corner.textContent = '';
  headRow.appendChild(corner);
  
  // Column headers
  for (let c = 0; c < numCols; c++) {
    const th = document.createElement('th');
    th.textContent = colToLetter(c);
    headRow.appendChild(th);
  }
  
  thead.appendChild(headRow);
  return thead;
}

/**
 * Render the complete grid table
 * @param {Object} options
 * @param {Array} options.sheets - Array of sheet objects
 * @param {number} options.activeSheetIndex - Active sheet index
 * @param {number} options.rows - Number of rows
 * @param {number} options.cols - Number of columns
 * @param {Object} options.commentsByCell - Map of cellRef -> comments array
 * @returns {HTMLTableElement} Rendered table element
 */
export function renderGrid({ sheets, activeSheetIndex, rows = 50, cols = 26, commentsByCell = {} }) {
  const table = document.createElement('table');
  table.className = 'spreadsheet-table';
  
  const currentSheet = sheets[activeSheetIndex];
  if (!currentSheet) {
    return table;
  }
  
  // Render header
  table.appendChild(renderHeader(cols));
  
  // Render body
  const tbody = document.createElement('tbody');
  
  for (let r = 0; r < rows; r++) {
    const rowIndex = r + 1;
    const cellsData = [];
    
    for (let c = 0; c < cols; c++) {
      const cellRef = `${colToLetter(c)}${rowIndex}`;
      const cellData = currentSheet.data?.find(d => d.cell === cellRef);
      const comments = commentsByCell[cellRef] || [];
      
      cellsData.push({
        cell: cellRef,
        value: cellData?.value ?? '',
        comments,
      });
    }
    
    tbody.appendChild(renderRow(rowIndex, cellsData));
  }
  
  table.appendChild(tbody);
  return table;
}

/**
 * Update comment indicators for all cells in a grid
 * @param {HTMLTableElement} table - Grid table element
 * @param {Object} commentsByCell - Map of cellRef -> comments array
 */
export function updateGridCommentIndicators(table, commentsByCell) {
  initCommentIndicators(table, commentsByCell);
}

/**
 * Update comment indicator for a specific cell
 * @param {HTMLTableElement} table - Grid table element
 * @param {string} cellRef - Cell reference (e.g., 'A1')
 * @param {Array} comments - Array of comments for this cell
 */
export function updateCellCommentIndicatorInGrid(table, cellRef, comments) {
  const cellEl = table.querySelector(`td[data-cell="${cellRef}"]`);
  if (cellEl) {
    updateCellCommentIndicator(cellEl, comments);
  }
}

/**
 * Convert column index to letter (A, B, ..., Z, AA, AB, ...)
 * @param {number} col - Column index (0-based)
 * @returns {string} Column letter
 */
export function colToLetter(col) {
  let letter = '';
  while (col >= 0) {
    letter = String.fromCharCode(65 + (col % 26)) + letter;
    col = Math.floor(col / 26) - 1;
  }
  return letter;
}

/**
 * Convert column letter to index
 * @param {string} letter - Column letter
 * @returns {number} Column index (0-based)
 */
export function letterToCol(letter) {
  let col = 0;
  for (let i = 0; i < letter.length; i++) {
    col = col * 26 + (letter.charCodeAt(i) - 64);
  }
  return col - 1;
}

/**
 * Parse cell reference into row and column
 * @param {string} cellRef - Cell reference (e.g., 'A1')
 * @returns {Object} { row, col } (1-based row, 0-based col)
 */
export function parseCellRef(cellRef) {
  const match = cellRef.match(/^([A-Z]+)(\d+)$/);
  if (!match) return null;
  return {
    col: letterToCol(match[1]),
    row: parseInt(match[2], 10),
  };
}

/**
 * Create a grid renderer instance with comment support
 * @param {Object} options
 * @param {HTMLElement} options.container - Container element
 * @param {Object} options.workbook - Workbook data
 * @param {Object} options.commentsByCell - Comments by cell
 * @returns {Object} Grid renderer instance
 */
export function createGridRenderer({ container, workbook, commentsByCell = {} }) {
  let currentSheetIndex = workbook.activeSheetIndex ?? 0;
  let currentCommentsByCell = { ...commentsByCell };
  
  function render() {
    const table = renderGrid({
      sheets: workbook.sheets,
      activeSheetIndex: currentSheetIndex,
      rows: 50,
      cols: 26,
      commentsByCell: currentCommentsByCell,
    });
    
    container.innerHTML = '';
    container.appendChild(table);
  }
  
  function setComments(commentsByCell) {
    currentCommentsByCell = { ...commentsByCell };
    const table = container.querySelector('table');
    if (table) {
      updateGridCommentIndicators(table, currentCommentsByCell);
    }
  }
  
  function updateCellComment(cellRef, comments) {
    currentCommentsByCell[cellRef] = comments;
    const table = container.querySelector('table');
    if (table) {
      updateCellCommentIndicatorInGrid(table, cellRef, comments);
    }
  }
  
  function setActiveSheet(index) {
    currentSheetIndex = index;
    render();
  }
  
  // Initial render
  render();
  
  return {
    render,
    setComments,
    updateCellComment,
    setActiveSheet,
    getContainer: () => container,
  };
}
