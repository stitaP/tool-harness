// GridSight dashboard application (US0036).
// Initializes GridModel, loads tiles, sets up DataBinder, handles save/load.

import { GridModel } from '../src/dashboard/grid.ts';
import { createDataBinder } from '../src/dashboard/binding.ts';
import { createDashboardGrid } from './grid.js';
import { createTile, getTileTypes, registerTileType } from './tiles.js';
import { ChartTile, KPITile, TableTile, SlicerTile, TextTile } from './tiles.js';

// Register all tile types
registerTileType('chart', ChartTile);
registerTileType('kpi', KPITile);
registerTileType('table', TableTile);
registerTileType('slicer', SlicerTile);
registerTileType('text', TextTile);

/** Dashboard application state */
const state = {
  model: null,
  grid: null,
  binder: null,
  workbook: null,
  canvas: null,
  saveButton: null,
  loadButton: null,
  exportButton: null,
};

/** Initialize the dashboard application */
export async function initDashboard(options = {}) {
  const {
    canvasSelector = '#dashboard-canvas',
    saveButtonSelector = '#save-dashboard',
    loadButtonSelector = '#load-dashboard',
    exportButtonSelector = '#export-dashboard',
    workbook = null,
    initialTiles = [],
  } = options;

  // Get DOM elements
  state.canvas = document.querySelector(canvasSelector);
  state.saveButton = document.querySelector(saveButtonSelector);
  state.loadButton = document.querySelector(loadButtonSelector);
  state.exportButton = document.querySelector(exportButtonSelector);

  if (!state.canvas) {
    throw new Error(`Canvas not found: ${canvasSelector}`);
  }

  // Create GridModel
  state.model = new GridModel({
    width: state.canvas.width,
    height: state.canvas.height,
    tiles: initialTiles,
  });

  // Create DataBinder
  state.binder = createDataBinder();
  state.binder.bindGridModel(state.model);

  // Bind workbook if provided
  if (workbook) {
    state.workbook = workbook;
    state.binder.bindWorkbook(workbook);
  }

  // Create DashboardGrid (Canvas renderer)
  state.grid = createDashboardGrid(state.canvas, state.model, {
    onChange: (snapshot) => handleModelChange(snapshot),
    onSelect: (tileId) => handleTileSelect(tileId),
  });

  // Bind existing tiles to data ranges
  bindExistingTiles();

  // Set up button handlers
  if (state.saveButton) {
    state.saveButton.addEventListener('click', saveDashboard);
  }
  if (state.loadButton) {
    state.loadButton.addEventListener('click', loadDashboard);
  }
  if (state.exportButton) {
    state.exportButton.addEventListener('click', exportDashboard);
  }

  // Handle window resize
  window.addEventListener('resize', handleResize);

  return state;
}

/** Bind existing tiles in the model to their data ranges */
function bindExistingTiles() {
  const tiles = state.model.getTiles();
  for (const tile of tiles) {
    const dataRange = getTileDataRange(tile);
    if (dataRange) {
      // Create a browser-side tile instance for rendering
      const browserTile = createTile(tile.kind, {
        id: tile.id,
        x: tile.x,
        y: tile.y,
        w: tile.width,
        h: tile.height,
        z: tile.zIndex,
        dataRange,
        ...tile,
      });
      state.binder.bindTile(browserTile, dataRange);
    }
  }
}

/** Extract data range from a tile's config */
function getTileDataRange(tile) {
  // Tile config is stored in the tile object from the model
  // For chart tiles: config.dataRange, for KPI: config.valueRange, etc.
  if (tile.kind === 'chart') return tile.config?.dataRange;
  if (tile.kind === 'kpi') return tile.config?.valueRange;
  if (tile.kind === 'table') return tile.config?.dataRange;
  if (tile.kind === 'slicer') return tile.config?.columnRange;
  return null;
}

/** Handle model changes (tile moves, resizes, etc.) */
function handleModelChange(snapshot) {
  // Save to localStorage for persistence
  localStorage.setItem('gridsight-dashboard', JSON.stringify(snapshot));
  console.log('Dashboard saved:', snapshot);
}

/** Handle tile selection */
function handleTileSelect(tileId) {
  console.log('Tile selected:', tileId);
  // Could show tile properties panel here
}

/** Save dashboard to localStorage */
function saveDashboard() {
  const snapshot = state.model.toJSON();
  localStorage.setItem('gridsight-dashboard', JSON.stringify(snapshot));
  alert('Dashboard saved!');
}

/** Load dashboard from localStorage */
function loadDashboard() {
  const saved = localStorage.getItem('gridsight-dashboard');
  if (!saved) {
    alert('No saved dashboard found');
    return;
  }
  try {
    const snapshot = JSON.parse(saved);
    state.model = GridModel.fromJSON(snapshot);
    state.grid = createDashboardGrid(state.canvas, state.model, {
      onChange: handleModelChange,
      onSelect: handleTileSelect,
    });
    state.binder.bindGridModel(state.model);
    bindExistingTiles();
    alert('Dashboard loaded!');
  } catch (error) {
    console.error('Failed to load dashboard:', error);
    alert('Failed to load dashboard');
  }
}

/** Export dashboard as standalone HTML (deferred to later story) */
function exportDashboard() {
  // TODO: Implement standalone HTML export with inlined JS/CSS and embedded workbook JSON
  // This is deferred to a later story per US0036 requirements
  alert('Export to standalone HTML - coming in next story');
}

/** Handle window resize */
function handleResize() {
  if (state.canvas && state.model) {
    const rect = state.canvas.getBoundingClientRect();
    state.canvas.width = rect.width;
    state.canvas.height = rect.height;
    state.model.width = rect.width;
    state.model.height = rect.height;
    state.grid?.render();
  }
}

/** Set workbook for live data binding */
export function setWorkbook(workbook) {
  state.workbook = workbook;
  state.binder.bindWorkbook(workbook);
  // Re-bind all tiles with new workbook
  bindExistingTiles();
}

/** Get current dashboard state */
export function getDashboardState() {
  return {
    model: state.model,
    grid: state.grid,
    binder: state.binder,
    workbook: state.workbook,
  };
}

/** Clean up resources */
export function destroyDashboard() {
  state.grid?.destroy();
  state.binder?.destroy();
  state.model = null;
  state.grid = null;
  state.binder = null;
  state.workbook = null;
  window.removeEventListener('resize', handleResize);
}

// Auto-initialize if running in browser with data-dashboard attribute
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      const root = document.querySelector('[data-dashboard]') ?? document.body;
      initDashboard({ canvasSelector: root.querySelector('canvas') ?? '#dashboard-canvas' });
    });
  } else {
    const root = document.querySelector('[data-dashboard]') ?? document.body;
    initDashboard({ canvasSelector: root.querySelector('canvas') ?? '#dashboard-canvas' });
  }
}

export { state as dashboardState };