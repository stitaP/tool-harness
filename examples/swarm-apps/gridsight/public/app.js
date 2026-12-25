/**
 * GridSight Main Application (US0074)
 *
 * Provides tab navigation and grid/chart interaction methods for the
 * Analyze panel to navigate from fractal map nodes to source evidence.
 *
 * @module public/app.js
 */

import { createAnalyzePanel } from './analyze/panel.mjs';

// GridSightApp is imported dynamically to avoid document dependency at module load time
let GridSightApp = null;
async function getGridSightApp() {
  if (!GridSightApp) {
    const module = await import('./js/app.mjs');
    GridSightApp = module.GridSightApp;
  }
  return GridSightApp;
}

/** Main application class that integrates all components */
export class GridSightApplication {
  constructor() {
    this.gridSightApp = null;
    this.dashboardState = null;
    this.analyzePanel = null;
    this.currentTab = 'grid'; // 'grid' or 'dashboard'
    this.workbook = null;
  }

  /**
   * Initialize the application
   * @param {Object} options - Configuration options
   */
  async init(options = {}) {
    // Initialize the main GridSightApp (spreadsheet) - dynamically to avoid document dependency
    const GridSightAppClass = await getGridSightApp();
    this.gridSightApp = new GridSightAppClass();

    // Initialize dashboard state (mock for testing, real implementation would use initDashboard)
    this.dashboardState = {
      grid: null,
      model: null,
      binder: null,
    };

    // Initialize analyze panel
    this.analyzePanel = createAnalyzePanel({
      app: this,
      canvasSelector: options.analyzeCanvasSelector || '#fractal-canvas',
      insightsContainer: options.analyzeInsightsContainer || '#insights-panel',
    });

    // Set up tab navigation
    this._setupTabNavigation();

    // Make app globally accessible for debugging
    window.gridSightApplication = this;

    return this;
  }

  /**
   * Set up tab navigation between grid and dashboard
   * @private
   */
  _setupTabNavigation() {
    const gridTab = document.getElementById('tab-grid');
    const dashboardTab = document.getElementById('tab-dashboard');
    const analyzeTab = document.getElementById('tab-analyze');

    const gridPanel = document.getElementById('panel-grid');
    const dashboardPanel = document.getElementById('panel-dashboard');
    const analyzePanel = document.getElementById('panel-analyze');

    const switchTab = (tabName) => {
      // Update tab buttons
      [gridTab, dashboardTab, analyzeTab].forEach((tab) => {
        if (tab) tab.classList.remove('active');
      });
      // Update panels
      [gridPanel, dashboardPanel, analyzePanel].forEach((panel) => {
        if (panel) panel.classList.remove('active');
      });

      // Activate selected tab
      const activeTab = document.getElementById(`tab-${tabName}`);
      const activePanel = document.getElementById(`panel-${tabName}`);
      if (activeTab) activeTab.classList.add('active');
      if (activePanel) activePanel.classList.add('active');

      this.currentTab = tabName;
    };

    if (gridTab) {
      gridTab.addEventListener('click', () => switchTab('grid'));
    }
    if (dashboardTab) {
      dashboardTab.addEventListener('click', () => switchTab('dashboard'));
    }
    if (analyzeTab) {
      analyzeTab.addEventListener('click', () => switchTab('analyze'));
    }

    // Expose switchTab for external use
    this.switchTab = switchTab;
  }

  /**
   * Switch to dashboard tab and optionally highlight a chart tile
   * @param {string} chartId - The chart tile ID to highlight
   */
  showDashboardTab(chartId) {
    this.switchTab('dashboard');

    // Highlight the tile after a short delay to allow tab switch
    setTimeout(() => {
      this.highlightTile(chartId);
    }, 100);
  }

  /**
   * Switch to grid tab
   * @param {string} sheetName - The sheet name to activate
   */
  showGridTab(sheetName) {
    this.switchTab('grid');

    // Activate the sheet
    if (this.gridSightApp && typeof this.gridSightApp.switchSheet === 'function') {
      // Find sheet index by name
      const sheetNames = Array.from(this.gridSightApp.sheets.keys()).map(
        (i) => `Sheet${i + 1}`
      );
      const sheetIndex = sheetNames.indexOf(sheetName);
      if (sheetIndex >= 0) {
        this.gridSightApp.switchSheet(sheetIndex);
      }
    }
  }

  /**
   * Scroll to a specific range in the grid
   * @param {string} range - Cell range in A1 notation (e.g., 'A1:B100')
   */
  scrollToRange(range) {
    if (!this.gridSightApp || !this.gridSightApp.spreadsheet) {
      console.warn('Spreadsheet not available for scrollToRange');
      return;
    }

    const spreadsheet = this.gridSightApp.spreadsheet;

    // Parse A1 notation range (e.g., 'A1:B100' or 'A5')
    const parsed = this._parseRange(range);
    if (!parsed) {
      console.warn('Invalid range format:', range);
      return;
    }

    const { startRow, startCol, endRow, endCol } = parsed;

    // Scroll to the start of the range
    if (typeof spreadsheet.scrollToCell === 'function') {
      spreadsheet.scrollToCell(startRow, startCol);
    } else if (typeof spreadsheet.setScrollPosition === 'function') {
      // Approximate pixel position based on cell size
      const cellWidth = 100; // default cell width
      const cellHeight = 24; // default cell height
      spreadsheet.setScrollPosition(startCol * cellWidth, startRow * cellHeight);
    }
  }

  /**
   * Flash cells in a range to highlight them
   * @param {string} range - Cell range in A1 notation (e.g., 'A1:B100')
   */
  flashCells(range) {
    if (!this.gridSightApp || !this.gridSightApp.spreadsheet) {
      console.warn('Spreadsheet not available for flashCells');
      return;
    }

    const spreadsheet = this.gridSightApp.spreadsheet;
    const parsed = this._parseRange(range);
    if (!parsed) {
      console.warn('Invalid range format:', range);
      return;
    }

    const { startRow, startCol, endRow, endCol } = parsed;

    // Add flash highlight class to cells in range
    if (typeof spreadsheet.highlightRange === 'function') {
      spreadsheet.highlightRange(startRow, startCol, endRow, endCol, 'flash');
    } else {
      // Fallback: use a temporary selection
      this._flashRangeFallback(spreadsheet, startRow, startCol, endRow, endCol);
    }
  }

  /**
   * Highlight a chart tile in the dashboard
   * @param {string} chartId - The chart tile ID
   */
  highlightTile(chartId) {
    if (!this.dashboardState || !this.dashboardState.grid) {
      console.warn('Dashboard grid not available for highlightTile');
      return;
    }

    const grid = this.dashboardState.grid;
    const model = this.dashboardState.model;

    if (!model) return;

    // Find the tile by ID
    const tiles = model.getTiles();
    const tile = tiles.find((t) => t.id === chartId);

    if (!tile) {
      console.warn('Tile not found:', chartId);
      return;
    }

    // Highlight the tile in the grid renderer
    if (typeof grid.highlightTile === 'function') {
      grid.highlightTile(chartId);
    } else if (typeof grid.setSelection === 'function') {
      grid.setSelection(chartId);
    }

    // Also scroll the tile into view if needed
    if (typeof grid.scrollToTile === 'function') {
      grid.scrollToTile(chartId);
    }
  }

  /**
   * Parse A1 notation range into row/col indices
   * @param {string} range - Range in A1 notation (e.g., 'A1:B100' or 'A5')
   * @returns {Object|null} Parsed range with startRow, startCol, endRow, endCol (0-indexed)
   * @private
   */
  _parseRange(range) {
    if (!range || typeof range !== 'string') return null;

    // Handle single cell (e.g., 'A5') or range (e.g., 'A1:B100')
    const parts = range.split(':');
    const startCell = parts[0].trim().toUpperCase();
    const endCell = parts[1] ? parts[1].trim().toUpperCase() : startCell;

    const parseCell = (cell) => {
      const match = cell.match(/^([A-Z]+)(\d+)$/);
      if (!match) return null;
      const colStr = match[1];
      const rowStr = match[2];

      // Convert column letters to 0-indexed column number
      let col = 0;
      for (let i = 0; i < colStr.length; i++) {
        col = col * 26 + (colStr.charCodeAt(i) - 64);
      }
      col -= 1; // Convert to 0-indexed

      const row = parseInt(rowStr, 10) - 1; // Convert to 0-indexed

      return { row, col };
    };

    const start = parseCell(startCell);
    const end = parseCell(endCell);

    if (!start || !end) return null;

    return {
      startRow: Math.min(start.row, end.row),
      startCol: Math.min(start.col, end.col),
      endRow: Math.max(start.row, end.row),
      endCol: Math.max(start.col, end.col),
    };
  }

  /**
   * Fallback flash implementation using selection
   * @private
   */
  _flashRangeFallback(spreadsheet, startRow, startCol, endRow, endCol) {
    // Store original selection
    const originalSelection = spreadsheet.getSelection?.();

    // Select the range
    if (typeof spreadsheet.setSelection === 'function') {
      spreadsheet.setSelection(startRow, startCol, endRow, endCol);
    }

    // Add a temporary highlight class
    const container = spreadsheet.container || spreadsheet.element;
    if (container) {
      container.classList.add('range-flash');
      setTimeout(() => {
        container.classList.remove('range-flash');
        // Restore original selection
        if (originalSelection && typeof spreadsheet.setSelection === 'function') {
          spreadsheet.setSelection(
            originalSelection.startRow,
            originalSelection.startCol,
            originalSelection.endRow,
            originalSelection.endCol
          );
        }
      }, 1500);
    }
  }

  /**
   * Set the workbook for data binding
   * @param {Object} workbook - The workbook object
   */
  setWorkbook(workbook) {
    this.workbook = workbook;
    if (this.gridSightApp && this.gridSightApp.spreadsheet) {
      this.gridSightApp.spreadsheet.workbook = workbook;
    }
    // setWorkbook would be called here if dashboard was initialized
  }

  /**
   * Compute insights and render fractal map
   * @param {Array} tableData - Table data
   * @param {Object} options - Options for computeInsights
   */
  async computeInsights(tableData, options = {}) {
    if (this.analyzePanel) {
      return this.analyzePanel.computeInsights(tableData, options);
    }
  }

  /**
   * Clean up resources
   */
  destroy() {
    if (this.analyzePanel) {
      this.analyzePanel.destroy();
      this.analyzePanel = null;
    }
    if (this.dashboardState) {
      // Dashboard cleanup would go here
      this.dashboardState = null;
    }
    this.gridSightApp = null;
  }
}

/**
 * Create and initialize the GridSight application
 * @param {Object} options - Configuration options
 * @returns {Promise<GridSightApplication>}
 */
export async function createApp(options = {}) {
  const app = new GridSightApplication();
  await app.init(options);
  return app;
}

// Auto-initialize if running in browser
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      createApp();
    });
  } else {
    createApp();
  }
}

export default GridSightApplication;