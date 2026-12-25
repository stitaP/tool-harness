/**
 * Integration tests for Analyze Panel and Fractal Map node click navigation (US0074)
 *
 * Tests that clicking nodes in the fractal map correctly navigates to
 * source charts (dashboard) or grid cells (spreadsheet).
 */

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

// Set up JSDOM environment FIRST, before any imports that use document
const dom = new JSDOM('<!DOCTYPE html><html><body>' +
  '<canvas id="fractal-canvas"></canvas>' +
  '<div id="insights-panel"></div>' +
  '<div id="tab-grid" class="tab">Grid</div>' +
  '<div id="tab-dashboard" class="tab">Dashboard</div>' +
  '<div id="tab-analyze" class="tab">Analyze</div>' +
  '<div id="panel-grid" class="panel active"><canvas id="spreadsheet-canvas"></canvas></div>' +
  '<div id="panel-dashboard" class="panel"><canvas id="dashboard-canvas"></canvas></div>' +
  '<div id="panel-analyze" class="panel"></div>' +
  '</body></html>', {
  url: 'http://localhost',
  pretendToBeVisual: true,
});

global.window = dom.window;
global.document = dom.window.document;
global.HTMLCanvasElement = dom.window.HTMLCanvasElement;
global.PointerEvent = dom.window.PointerEvent;
global.WheelEvent = dom.window.WheelEvent;
global.MouseEvent = dom.window.MouseEvent;
global.CustomEvent = dom.window.CustomEvent;
global.requestAnimationFrame = (cb) => setTimeout(cb, 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);

// Now import modules that depend on document
import { AnalyzePanel, createAnalyzePanel } from '../../public/analyze/panel.mjs';
import { GridSightApplication } from '../../public/app.js';
import { computeFractalLayout } from '../../src/analyze/fractalLayout.mjs';
import { computeInsights } from '../../src/ml/insights.mjs';

// Mock spreadsheet methods
const mockSpreadsheet = {
  container: dom.window.document.getElementById('spreadsheet-canvas'),
  element: dom.window.document.getElementById('spreadsheet-canvas'),
  workbook: null,
  sheets: new Map(),
  currentSheetIndex: 0,
  zoom: 1.0,
  switchSheet: function(index) {
    this.currentSheetIndex = index;
    return true;
  },
  scrollToCell: function(row, col) {
    this.lastScrolledTo = { row, col };
    return true;
  },
  setScrollPosition: function(x, y) {
    this.lastScrollPosition = { x, y };
    return true;
  },
  highlightRange: function(startRow, startCol, endRow, endCol, style) {
    this.lastHighlightedRange = { startRow, startCol, endRow, endCol, style };
    return true;
  },
  getSelection: function() {
    return this.lastSelection;
  },
  setSelection: function(startRow, startCol, endRow, endCol) {
    this.lastSelection = { startRow, startCol, endRow, endCol };
    return true;
  },
  setZoom: function(zoom) {
    this.zoom = zoom;
  },
  getActiveCell: function() {
    return { address: 'A1', value: '', formula: '' };
  },
  setActiveCellFormula: function(formula) {
    this.lastFormula = formula;
  },
  cancelEdit: function() {},
  previewFormula: function(formula) {},
  undo: function() {},
  redo: function() {},
  on: function(event, handler) {
    this.handlers = this.handlers || {};
    this.handlers[event] = handler;
  },
  setData: function(data) {
    this.data = data;
  },
};

// Mock dashboard grid
const mockDashboardGrid = {
  highlightTile: function(tileId) {
    this.lastHighlightedTile = tileId;
    return true;
  },
  setSelection: function(tileId) {
    this.lastSelectedTile = tileId;
    return true;
  },
  scrollToTile: function(tileId) {
    this.lastScrolledToTile = tileId;
    return true;
  },
  render: function() {},
  destroy: function() {},
};

const mockDashboardModel = {
  tiles: [
    { id: 'kmeans-scatter', kind: 'chart', config: { dataRange: 'A1:B100' } },
    { id: 'trend-line', kind: 'chart', config: { dataRange: 'A1:A100' } },
    { id: 'seasonal-decomp', kind: 'chart', config: { dataRange: 'A1:A100' } },
  ],
  getTiles: function() {
    return this.tiles;
  },
  toJSON: function() {
    return { tiles: this.tiles };
  },
};

const mockDataBinder = {
  bindGridModel: function(model) {},
  bindWorkbook: function(workbook) {},
  bindTile: function(tile, range) {},
  destroy: function() {},
};

// Sample table data for testing - designed to produce all insight types including outliers
const sampleTableData = [
  { A: 1, B: 10, C: 100, D: 5, target: 12 },
  { A: 2, B: 9, C: 90, D: 6, target: 15 },
  { A: 3, B: 11, C: 110, D: 4, target: 18 },
  { A: 4, B: 8, C: 80, D: 7, target: 22 },
  { A: 5, B: 12, C: 120, D: 3, target: 25 },
  { A: 6, B: 7, C: 70, D: 8, target: 30 },
  { A: 7, B: 13, C: 130, D: 2, target: 35 },
  { A: 8, B: 6, C: 60, D: 9, target: 40 },
  { A: 9, B: 14, C: 140, D: 1, target: 45 },
  { A: 10, B: 5, C: 50, D: 10, target: 50 },
  { A: 11, B: 15, C: 150, D: 11, target: 55 },
  { A: 12, B: 4, C: 40, D: 12, target: 60 },
  { A: 13, B: 16, C: 160, D: 13, target: 65 },
  { A: 14, B: 3, C: 30, D: 14, target: 70 },
  { A: 15, B: 17, C: 170, D: 15, target: 75 },
  { A: 16, B: 2, C: 20, D: 16, target: 80 },
  { A: 17, B: 18, C: 180, D: 17, target: 85 },
  { A: 18, B: 1, C: 10, D: 18, target: 90 },
  { A: 19, B: 19, C: 190, D: 19, target: 95 },
  { A: 20, B: 20, C: 200, D: 20, target: 100 },
  // Add outliers
  { A: 100, B: 100, C: 1000, D: 100, target: 1000 },  // Extreme outlier
  { A: -50, B: -50, C: -500, D: -50, target: -500 },  // Negative outlier
];

describe('AnalyzePanel - Node Click Navigation (US0074)', () => {
  let canvas;
  let analyzePanel;
  let app;
  let insights;
  let nodes;

  before(async () => {
    canvas = dom.window.document.getElementById('fractal-canvas');
    canvas.width = 800;
    canvas.height = 600;

    // Create app instance
    app = new GridSightApplication();
    // Initialize the app to set up switchTab
    await app.init({});
    app.gridSightApp = {
      spreadsheet: mockSpreadsheet,
      sheets: new Map([[0, sampleTableData]]),
      currentSheetIndex: 0,
      switchSheet: function(index) {
        this.currentSheetIndex = index;
      },
    };
    app.dashboardState = {
      grid: mockDashboardGrid,
      model: mockDashboardModel,
      binder: mockDataBinder,
    };

    // Create analyze panel with app reference
    analyzePanel = createAnalyzePanel({
      app: app,
      canvasSelector: '#fractal-canvas',
      insightsContainer: '#insights-panel',
    });

    // Compute insights and render fractal map
    insights = computeInsights(sampleTableData, { sheetName: 'Sheet1', targetColumn: 'target' });
    nodes = computeFractalLayout(insights);
    analyzePanel.fractalMap.draw(nodes);
  });

  after(() => {
    if (analyzePanel) {
      analyzePanel.destroy();
    }
  });

  describe('Correlation nodes', () => {
    it('have insightRef pointing to cell range (A1 notation)', () => {
      const correlationNodes = nodes.filter(n => n.insightType === 'correlation');
      assert.ok(correlationNodes.length > 0, 'Should have correlation nodes');

      for (const node of correlationNodes) {
        assert.ok(node.insightRef, `Node ${node.id} should have insightRef`);
        assert.equal(node.insightRef.type, 'cells', `Node ${node.id} insightRef.type should be 'cells'`);
        assert.ok(node.insightRef.range, `Node ${node.id} should have range`);
        assert.ok(node.insightRef.range.includes(':'), `Node ${node.id} range should be A1 notation with colon`);
        assert.ok(node.insightRef.sheetName, `Node ${node.id} should have sheetName`);
      }
    });

    it('clicking correlation node navigates to grid and highlights range', () => {
      const correlationNode = nodes.find(n => n.insightType === 'correlation');
      assert.ok(correlationNode, 'Should have at least one correlation node');

      const range = correlationNode.insightRef.range;
      const sheetName = correlationNode.insightRef.sheetName;

      // Track navigation calls
      let gridTabShown = false;
      let scrolledRange = null;
      let flashedRange = null;

      app.showGridTab = function(sheet) {
        gridTabShown = true;
        assert.equal(sheet, sheetName, 'Should switch to correct sheet');
      };
      app.scrollToRange = function(range) {
        scrolledRange = range;
      };
      app.flashCells = function(range) {
        flashedRange = range;
      };

      // Simulate node click
      const clickEvent = new CustomEvent('nodeClick', {
        detail: { node: correlationNode },
        bubbles: true,
        composed: true,
      });
      canvas.dispatchEvent(clickEvent);

      // Verify navigation happened
      assert.ok(gridTabShown, 'showGridTab should be called');
      assert.equal(scrolledRange, range, 'scrollToRange should be called with correct range');
      assert.equal(flashedRange, range, 'flashCells should be called with correct range');
    });
  });

  describe('Cluster nodes', () => {
    it('have insightRef pointing to a scatter chart tile ID', () => {
      const clusterNodes = nodes.filter(n => n.insightType === 'cluster');
      assert.ok(clusterNodes.length > 0, 'Should have cluster nodes');

      for (const node of clusterNodes) {
        assert.ok(node.insightRef, `Node ${node.id} should have insightRef`);
        assert.equal(node.insightRef.type, 'chart', `Node ${node.id} insightRef.type should be 'chart'`);
        assert.ok(node.insightRef.chartId, `Node ${node.id} should have chartId`);
      }
    });

    it('clicking cluster node navigates to dashboard and highlights chart tile', () => {
      const clusterNode = nodes.find(n => n.insightType === 'cluster');
      assert.ok(clusterNode, 'Should have at least one cluster node');

      const chartId = clusterNode.insightRef.chartId;

      // Track navigation calls
      let dashboardTabShown = false;
      let highlightedTile = null;

      app.showDashboardTab = function(id) {
        dashboardTabShown = true;
        assert.equal(id, chartId, 'Should switch to dashboard with correct chartId');
      };
      app.highlightTile = function(id) {
        highlightedTile = id;
      };

      // Simulate node click
      const clickEvent = new CustomEvent('nodeClick', {
        detail: { node: clusterNode },
        bubbles: true,
        composed: true,
      });
      canvas.dispatchEvent(clickEvent);

      // Verify navigation happened
      assert.ok(dashboardTabShown, 'showDashboardTab should be called');
      assert.equal(highlightedTile, chartId, 'highlightTile should be called with correct chartId');
    });
  });

  describe('Outlier nodes', () => {
    it('have insightRef pointing to outlier row ranges', () => {
      const outlierNodes = nodes.filter(n => n.insightType === 'outlier');
      assert.ok(outlierNodes.length > 0, 'Should have outlier nodes');

      for (const node of outlierNodes) {
        assert.ok(node.insightRef, `Node ${node.id} should have insightRef`);
        assert.equal(node.insightRef.type, 'cells', `Node ${node.id} insightRef.type should be 'cells'`);
        assert.ok(node.insightRef.range, `Node ${node.id} should have range`);
        // Outlier ranges should be single cell or small range
        assert.ok(node.insightRef.range.includes(':'), `Node ${node.id} range should be A1 notation`);
      }
    });

    it('clicking outlier node navigates to grid, scrolls to outlier rows, and flashes them', () => {
      const outlierNode = nodes.find(n => n.insightType === 'outlier');
      assert.ok(outlierNode, 'Should have at least one outlier node');

      const range = outlierNode.insightRef.range;
      const sheetName = outlierNode.insightRef.sheetName;

      // Track navigation calls
      let gridTabShown = false;
      let scrolledRange = null;
      let flashedRange = null;

      app.showGridTab = function(sheet) {
        gridTabShown = true;
        assert.equal(sheet, sheetName, 'Should switch to correct sheet');
      };
      app.scrollToRange = function(range) {
        scrolledRange = range;
      };
      app.flashCells = function(range) {
        flashedRange = range;
      };

      // Simulate node click
      const clickEvent = new CustomEvent('nodeClick', {
        detail: { node: outlierNode },
        bubbles: true,
        composed: true,
      });
      canvas.dispatchEvent(clickEvent);

      // Verify navigation happened
      assert.ok(gridTabShown, 'showGridTab should be called');
      assert.equal(scrolledRange, range, 'scrollToRange should be called with correct range');
      assert.equal(flashedRange, range, 'flashCells should be called with correct range');
    });
  });

  describe('Trend nodes', () => {
    it('have insightRef pointing to a line chart tile ID', () => {
      const trendNodes = nodes.filter(n => n.insightType === 'trend');
      assert.ok(trendNodes.length > 0, 'Should have trend nodes');

      for (const node of trendNodes) {
        assert.ok(node.insightRef, `Node ${node.id} should have insightRef`);
        assert.equal(node.insightRef.type, 'chart', `Node ${node.id} insightRef.type should be 'chart'`);
        assert.ok(node.insightRef.chartId, `Node ${node.id} should have chartId`);
      }
    });

    it('clicking trend node navigates to dashboard and highlights line chart tile', () => {
      const trendNode = nodes.find(n => n.insightType === 'trend');
      assert.ok(trendNode, 'Should have at least one trend node');

      const chartId = trendNode.insightRef.chartId;

      // Track navigation calls
      let dashboardTabShown = false;
      let highlightedTile = null;

      app.showDashboardTab = function(id) {
        dashboardTabShown = true;
        assert.equal(id, chartId, 'Should switch to dashboard with correct chartId');
      };
      app.highlightTile = function(id) {
        highlightedTile = id;
      };

      // Simulate node click
      const clickEvent = new CustomEvent('nodeClick', {
        detail: { node: trendNode },
        bubbles: true,
        composed: true,
      });
      canvas.dispatchEvent(clickEvent);

      // Verify navigation happened
      assert.ok(dashboardTabShown, 'showDashboardTab should be called');
      assert.equal(highlightedTile, chartId, 'highlightTile should be called with correct chartId');
    });
  });

  describe('Seasonality nodes', () => {
    it('have insightRef pointing to a decomposition chart tile ID', () => {
      const seasonalityNodes = nodes.filter(n => n.insightType === 'seasonality');
      // Seasonality may not always be detected, so this is conditional
      if (seasonalityNodes.length > 0) {
        for (const node of seasonalityNodes) {
          assert.ok(node.insightRef, `Node ${node.id} should have insightRef`);
          assert.equal(node.insightRef.type, 'chart', `Node ${node.id} insightRef.type should be 'chart'`);
          assert.ok(node.insightRef.chartId, `Node ${node.id} should have chartId`);
        }
      }
    });

    it('clicking seasonality node navigates to dashboard and highlights decomposition chart', () => {
      const seasonalityNode = nodes.find(n => n.insightType === 'seasonality');
      if (!seasonalityNode) {
        console.log('Skipping: no seasonality node detected in test data');
        return;
      }

      const chartId = seasonalityNode.insightRef.chartId;

      // Track navigation calls
      let dashboardTabShown = false;
      let highlightedTile = null;

      app.showDashboardTab = function(id) {
        dashboardTabShown = true;
        assert.equal(id, chartId, 'Should switch to dashboard with correct chartId');
      };
      app.highlightTile = function(id) {
        highlightedTile = id;
      };

      // Simulate node click
      const clickEvent = new CustomEvent('nodeClick', {
        detail: { node: seasonalityNode },
        bubbles: true,
        composed: true,
      });
      canvas.dispatchEvent(clickEvent);

      // Verify navigation happened
      assert.ok(dashboardTabShown, 'showDashboardTab should be called');
      assert.equal(highlightedTile, chartId, 'highlightTile should be called with correct chartId');
    });
  });

  describe('App tab navigation and grid/chart interaction', () => {
    let testApp;

    beforeEach(async () => {
      // Create a fresh app for each test to avoid interference
      testApp = new GridSightApplication();
      await testApp.init({});
      testApp.gridSightApp = {
        spreadsheet: mockSpreadsheet,
        sheets: new Map([[0, sampleTableData]]),
        currentSheetIndex: 0,
        switchSheet: function(index) {
          this.currentSheetIndex = index;
        },
      };
      testApp.dashboardState = {
        grid: mockDashboardGrid,
        model: mockDashboardModel,
        binder: mockDataBinder,
      };
    });

    it('showDashboardTab switches to dashboard tab', () => {
      testApp.showDashboardTab('test-chart');
      assert.equal(testApp.currentTab, 'dashboard', 'Should switch to dashboard tab');
    });

    it('showGridTab switches to grid tab and activates sheet', () => {
      testApp.currentTab = 'dashboard';
      testApp.showGridTab('Sheet1');
      assert.equal(testApp.currentTab, 'grid', 'Should switch to grid tab');
      assert.equal(testApp.gridSightApp.currentSheetIndex, 0, 'Should activate Sheet1 (index 0)');
    });

    it('scrollToRange parses A1 notation and scrolls to correct cell', () => {
      testApp.scrollToRange('A1:B100');
      assert.deepEqual(mockSpreadsheet.lastScrolledTo, { row: 0, col: 0 }, 'Should scroll to A1 (0,0)');

      testApp.scrollToRange('C5:D10');
      assert.deepEqual(mockSpreadsheet.lastScrolledTo, { row: 4, col: 2 }, 'Should scroll to C5 (4,2)');
    });

    it('flashCells highlights the specified range', () => {
      testApp.flashCells('A1:B10');
      assert.ok(mockSpreadsheet.lastHighlightedRange, 'Should highlight range');
      assert.equal(mockSpreadsheet.lastHighlightedRange.startRow, 0);
      assert.equal(mockSpreadsheet.lastHighlightedRange.startCol, 0);
      assert.equal(mockSpreadsheet.lastHighlightedRange.endRow, 9);
      assert.equal(mockSpreadsheet.lastHighlightedRange.endCol, 1);
      assert.equal(mockSpreadsheet.lastHighlightedRange.style, 'flash');
    });

    it('highlightTile finds and highlights the correct tile', () => {
      testApp.highlightTile('kmeans-scatter');
      assert.equal(mockDashboardGrid.lastHighlightedTile, 'kmeans-scatter');
    });

    it('_parseRange correctly parses various A1 notation formats', () => {
      // Single cell
      let parsed = testApp._parseRange('A1');
      assert.deepEqual(parsed, { startRow: 0, startCol: 0, endRow: 0, endCol: 0 });

      // Range
      parsed = testApp._parseRange('A1:B100');
      assert.deepEqual(parsed, { startRow: 0, startCol: 0, endRow: 99, endCol: 1 });

      // Multi-letter columns
      parsed = testApp._parseRange('AA1:AB10');
      assert.deepEqual(parsed, { startRow: 0, startCol: 26, endRow: 9, endCol: 27 });

      // Lowercase
      parsed = testApp._parseRange('a1:b10');
      assert.deepEqual(parsed, { startRow: 0, startCol: 0, endRow: 9, endCol: 1 });

      // Invalid
      assert.equal(testApp._parseRange('invalid'), null);
      assert.equal(testApp._parseRange(''), null);
      assert.equal(testApp._parseRange(null), null);
    });
  });

  describe('End-to-end integration', () => {
    it('full flow: compute insights -> render map -> click node -> navigate', async () => {
      // This test verifies the complete flow works together
      const testData = [
        { x: 1, y: 2, z: 3, target: 10 },
        { x: 2, y: 4, z: 6, target: 20 },
        { x: 3, y: 6, z: 9, target: 30 },
        { x: 4, y: 8, z: 12, target: 40 },
        { x: 5, y: 10, z: 15, target: 50 },
      ];

      const testInsights = computeInsights(testData, { sheetName: 'TestSheet', targetColumn: 'target' });
      const testNodes = computeFractalLayout(testInsights);

      // Verify all insight types that exist have proper insightRef
      const insightTypes = ['correlation', 'cluster', 'outlier', 'trend', 'seasonality'];
      for (const type of insightTypes) {
        const typeNodes = testNodes.filter(n => n.insightType === type);
        for (const node of typeNodes) {
          assert.ok(node.insightRef, `Node ${node.id} (${type}) should have insightRef`);
          assert.ok(['chart', 'cells'].includes(node.insightRef.type), `Node ${node.id} insightRef.type should be chart or cells`);
          if (node.insightRef.type === 'cells') {
            assert.ok(node.insightRef.range, `Node ${node.id} should have range`);
            assert.ok(node.insightRef.sheetName, `Node ${node.id} should have sheetName`);
          } else {
            assert.ok(node.insightRef.chartId, `Node ${node.id} should have chartId`);
          }
        }
      }

      // Render and test click
      analyzePanel.fractalMap.draw(testNodes);

      const correlationNode = testNodes.find(n => n.insightType === 'correlation');
      if (correlationNode) {
        let navigated = false;
        app.showGridTab = function() { navigated = true; };
        app.scrollToRange = function() {};
        app.flashCells = function() {};

        const clickEvent = new CustomEvent('nodeClick', {
          detail: { node: correlationNode },
          bubbles: true,
          composed: true,
        });
        canvas.dispatchEvent(clickEvent);

        assert.ok(navigated, 'Clicking correlation node should trigger navigation');
      }
    });
  });
});