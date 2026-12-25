// GridSight dashboard export to standalone HTML (US0037).
// Serializes dashboard layout, tile configs, and embedded data into a self-contained HTML file.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

/**
 * Export a dashboard as a standalone HTML file.
 * @param {Object} options - Export options
 * @param {Object} options.dashboardState - Dashboard state from getDashboardState()
 * @param {Object} options.workbook - Workbook instance with data
 * @param {string} options.title - Dashboard title
 * @returns {string} Complete HTML document as string
 */
export function exportDashboard(options = {}) {
  const {
    dashboardState = {},
    workbook = null,
    title = 'GridSight Dashboard',
  } = options;

  const { model, grid, binder } = dashboardState;

  // Collect tile configurations and data
  const tiles = collectTiles(model, binder, workbook);

  // Embed workbook data as JSON
  const workbookData = embedWorkbookData(workbook);

  // Read and inline CSS files
  const cssContent = inlineCSS();

  // Read and inline JavaScript modules
  const jsContent = inlineJS();

  // Generate the HTML
  return generateHTML({
    title,
    tiles,
    workbookData,
    cssContent,
    jsContent,
  });
}

/**
 * Collect all tiles with their configurations and data
 */
function collectTiles(model, binder, workbook) {
  if (!model || typeof model.getTiles !== 'function') {
    return [];
  }

  const tiles = model.getTiles();
  return tiles.map((tile) => {
    const tileData = {
      id: tile.id,
      type: tile.kind || tile.type,
      x: tile.x,
      y: tile.y,
      w: tile.w || tile.width,
      h: tile.h || tile.height,
      z: tile.z || tile.zIndex,
      config: { ...tile.config },
    };

    // Include filtered data if available
    if (tile.getFilteredData && typeof tile.getFilteredData === 'function') {
      tileData.data = tile.getFilteredData();
    } else if (tile.data) {
      tileData.data = tile.data;
    }

    // For slicer tiles, include value counts
    if (tile.getValueCounts && typeof tile.getValueCounts === 'function') {
      tileData.valueCounts = tile.getValueCounts();
    }

    return tileData;
  });
}

/**
 * Embed workbook data as JSON
 */
function embedWorkbookData(workbook) {
  if (!workbook) return null;

  const data = {};
  
  // Try to get all sheet data
  if (typeof workbook.getSheetNames === 'function') {
    const sheets = workbook.getSheetNames();
    for (const sheetName of sheets) {
      if (typeof workbook.getSheetData === 'function') {
        data[sheetName] = workbook.getSheetData(sheetName);
      }
    }
  } else if (typeof workbook.getAllData === 'function') {
    // Alternative API
    return workbook.getAllData();
  }

  return Object.keys(data).length > 0 ? data : null;
}

/**
 * Read and inline all CSS files needed for the dashboard
 */
function inlineCSS() {
  const cssFiles = [
    'public/dashboard/grid.css',
    'public/dashboard/slicer.css',
    'public/css/app.css',
  ];

  let combinedCSS = '';
  const baseDir = process.cwd();

  for (const file of cssFiles) {
    try {
      const filePath = resolve(baseDir, file);
      const content = readFileSync(filePath, 'utf-8');
      combinedCSS += `/* ${file} */\n${content}\n\n`;
    } catch (error) {
      console.warn(`Could not read CSS file ${file}:`, error.message);
    }
  }

  return combinedCSS;
}

/**
 * Read and inline all JavaScript modules needed for the dashboard
 */
function inlineJS() {
  const jsFiles = [
    'public/dashboard/tiles.js',
    'public/dashboard/grid.js',
    'public/dashboard/slicer.js',
    'public/dashboard/app.js',
  ];

  let combinedJS = '';
  const baseDir = process.cwd();

  for (const file of jsFiles) {
    try {
      const filePath = resolve(baseDir, file);
      const content = readFileSync(filePath, 'utf-8');
      // Remove export statements for inlining
      const inlined = content
        .replace(/^export\s+/gm, '')
        .replace(/^export\s+default\s+/gm, '');
      combinedJS += `// ${file}\n${inlined}\n\n`;
    } catch (error) {
      console.warn(`Could not read JS file ${file}:`, error.message);
    }
  }

  return combinedJS;
}

/**
 * Generate the complete HTML document
 */
function generateHTML({ title, tiles, workbookData, cssContent, jsContent }) {
  const tilesJSON = JSON.stringify(tiles, null, 2);
  const workbookJSON = workbookData ? JSON.stringify(workbookData, null, 2) : 'null';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
${cssContent}
  </style>
</head>
<body>
  <div id="dashboard-root" data-dashboard>
    <canvas id="dashboard-canvas" width="1200" height="800"></canvas>
  </div>

  <script type="application/json" id="dashboard-tiles">${tilesJSON}</script>
  <script type="application/json" id="dashboard-workbook">${workbookJSON}</script>

  <script type="module">
${jsContent}

// Initialize dashboard from embedded data
(async function initExportedDashboard() {
  const tilesData = JSON.parse(document.getElementById('dashboard-tiles').textContent);
  const workbookData = JSON.parse(document.getElementById('dashboard-workbook').textContent);

  // Recreate workbook-like object from embedded data
  const workbook = workbookData ? createWorkbookFromData(workbookData) : null;

  // Import initDashboard
  const { initDashboard, setWorkbook } = await import('./public/dashboard/app.js');
  
  const state = await initDashboard({
    canvasSelector: '#dashboard-canvas',
    initialTiles: tilesData,
  });

  if (workbook) {
    setWorkbook(workbook);
  }

  // Restore tile data
  restoreTileData(state, tilesData);
})();

function createWorkbookFromData(data) {
  return {
    getSheetNames() { return Object.keys(data); },
    getSheetData(name) { return data[name] || []; },
    getRangeValue(range) {
      // Simple range parsing: "Sheet1!A1:B10" or "A1:B10"
      const [sheetPart, cellPart] = range.includes('!') ? range.split('!') : ['', range];
      const sheetName = sheetPart || Object.keys(data)[0];
      const sheetData = data[sheetName] || [];
      return sheetData;
    },
    onCellChange() { return () => {}; },
    offCellChange() {},
  };
}

function restoreTileData(state, tilesData) {
  if (!state.binder) return;
  
  for (const tileData of tilesData) {
    const tile = state.model?.getTiles?.().find(t => t.id === tileData.id);
    if (tile && tileData.data) {
      tile.setData(tileData.data);
    }
  }
}
  </script>
</body>
</html>`;
}

/**
 * Write the exported HTML to a file
 * @param {string} html - HTML content
 * @param {string} outputPath - Output file path
 */
export function writeExportFile(html, outputPath) {
  writeFileSync(outputPath, html, 'utf-8');
}

export default { exportDashboard, writeExportFile };