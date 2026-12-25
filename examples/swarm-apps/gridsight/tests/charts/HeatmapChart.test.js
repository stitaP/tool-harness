import test from 'node:test';
import assert from 'node:assert/strict';
import { HeatmapChart } from '../../src/charts/HeatmapChart.js';

// Helper to create a mock canvas context
function makeCtx(calls) {
  const ctx = {
    save: () => calls.push('save'),
    restore: () => calls.push('restore'),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    beginPath: () => calls.push('beginPath'),
    moveTo: (x, y) => calls.push({ name: 'moveTo', args: [x, y] }),
    lineTo: (x, y) => calls.push({ name: 'lineTo', args: [x, y] }),
    arc: (x, y, r, s, e) => calls.push({ name: 'arc', args: [x, y, r, s, e] }),
    rect: (x, y, w, h) => calls.push({ name: 'rect', args: [x, y, w, h] }),
    closePath: () => calls.push('closePath'),
    fill: () => calls.push({ name: 'fill', fillStyle: ctx.fillStyle }),
    stroke: (path) => calls.push({ name: 'stroke', strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth, path }),
    fillRect: (x, y, w, h) => calls.push({ name: 'fillRect', args: [x, y, w, h] }),
    createLinearGradient: (x, y, x2, y2) => {
      calls.push({ name: 'createLinearGradient', args: [x, y, x2, y2] });
      return {
        addColorStop: (ratio, color) => {
          calls.push({ name: 'addColorStop', args: [ratio, color] });
        },
      };
    },
  };
  return ctx;
}

// Test data: 10x10 categorical heatmap
const HEATMAP_10X10 = Array(10).fill(null).map(() => 
  Array(10).fill(null).map((_, i) => i + 1)
);

test('HeatmapChart: constructor requires valid data', () => {
  assert.throws(() => new HeatmapChart({}), /xCategories must be an array/);
  assert.throws(() => new HeatmapChart({ xCategories: [] }), /yCategories must be an array/);
  assert.throws(() => new HeatmapChart({ xCategories: [], yCategories: [] }), /data must be a 2D array/);
});

test('HeatmapChart: constructor sets defaults', () => {
  const chart = new HeatmapChart({
    xCategories: ['A', 'B'],
    yCategories: ['X', 'Y'],
    data: [[1, 2], [3, 4]],
  });
  assert.ok(chart instanceof HeatmapChart);
  assert.equal(chart.xCategories.length, 2);
  assert.equal(chart.yCategories.length, 2);
  assert.equal(chart.cellPadding, 2);
  assert.equal(chart.diverging, true);
});

test('HeatmapChart: 10x10 categorical heatmap', () => {
  const chart = new HeatmapChart({
    xCategories: Array.from({ length: 10 }, (_, i) => `Col${i}`),
    yCategories: Array.from({ length: 10 }, (_, i) => `Row${i}`),
    data: HEATMAP_10X10,
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  assert.equal(layout.cells.length, 100, 'Should have 100 cells for 10x10 grid');
  assert.equal(layout.xCategories.length, 10);
  assert.equal(layout.yCategories.length, 10);
});

test('HeatmapChart: diverging color scale with zero center', () => {
  const data = [
    [-5, -3, -1],
    [0, 2, 4],
  ];
  
  const chart = new HeatmapChart({
    xCategories: ['A', 'B', 'C'],
    yCategories: ['X', 'Y'],
    data,
    diverging: true,
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  // Domain should include zero and be symmetric
  assert.ok(layout.min <= -5, 'Min should be <= -5');
  assert.ok(layout.max >= 4, 'Max should be >= 4');
  
  // Check colors are different for negative and positive values
  const negativeCell = layout.cells.find(c => c.value === -5);
  const positiveCell = layout.cells.find(c => c.value === 4);
  
  assert.ok(negativeCell, 'Should find negative cell');
  assert.ok(positiveCell, 'Should find positive cell');
  assert.notEqual(negativeCell.color, positiveCell.color, 'Negative and positive should have different colors');
});

test('HeatmapChart: rectangular (non-square) cells', () => {
  const chart = new HeatmapChart({
    xCategories: ['A', 'B', 'C', 'D', 'E'], // 5 columns
    yCategories: ['X', 'Y'], // 2 rows
    data: [[1, 2, 3, 4, 5], [6, 7, 8, 9, 10]],
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  // Check cells have correct dimensions
  const cell = layout.cells[0];
  // With 5 columns and 2 rows in 300x300 plot, cells are 60x150 (width < height)
  assert.ok(cell.width < cell.height, 'Height should be greater than width for 5 columns and 2 rows');
  
  // All cells should have same dimensions
  for (const c of layout.cells) {
    assert.equal(c.width, cell.width, 'All cells should have same width');
    assert.equal(c.height, cell.height, 'All cells should have same height');
  }
});

test('HeatmapChart: missing data renders as transparent', () => {
  const chart = new HeatmapChart({
    xCategories: ['A', 'B', 'C'],
    yCategories: ['X', 'Y'],
    data: [[1, null, 3], [4, 5, undefined]],
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  // Find the cell with null/undefined value
  const nullCell = layout.cells.find(c => c.value === null || c.value === undefined);
  const validCell = layout.cells.find(c => c.value === 1);
  
  assert.ok(nullCell, 'Should find cell with null value');
  assert.equal(nullCell.color, 'transparent', 'Null cell should be transparent');
  assert.notEqual(validCell.color, 'transparent', 'Valid cell should have a color');
});

test('HeatmapChart: cells align exactly to category band centers', () => {
  const chart = new HeatmapChart({
    xCategories: ['A', 'B'],
    yCategories: ['X', 'Y'],
    data: [[1, 2], [3, 4]],
    cellPadding: 0,
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  const width = layout.width;
  const height = layout.height;
  const cellWidth = width / 2;
  const cellHeight = height / 2;
  
  // Check first cell (row 0, col 0)
  const cell00 = layout.cells[0];
  assert.equal(cell00.x, 56, 'Cell 0,0 x should be at left bound');
  assert.equal(cell00.y, 44, 'Cell 0,0 y should be at top bound');
  assert.equal(cell00.width, cellWidth, 'Cell width should be half plot width');
  assert.equal(cell00.height, cellHeight, 'Cell height should be half plot height');
  
  // Check second cell (row 0, col 1)
  const cell01 = layout.cells[1];
  assert.equal(cell01.x, 56 + cellWidth, 'Cell 0,1 x should be right of cell 0,0');
});

test('HeatmapChart: color interpolation matches scale at cell centers', () => {
  const chart = new HeatmapChart({
    xCategories: ['A', 'B'],
    yCategories: ['X', 'Y'],
    data: [[0, 100], [50, 75]],
    min: 0,
    max: 100,
    diverging: false,
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  // Value 0 should be first palette color
  const cell00 = layout.cells.find(c => c.value === 0);
  assert.equal(cell00.color, chart.palette[0], 'Value 0 should map to first palette color');
  
  // Value 100 should be last palette color
  const cell01 = layout.cells.find(c => c.value === 100);
  assert.equal(cell01.color, chart.palette[chart.palette.length - 1], 'Value 100 should map to last palette color');
  
  // Value 50 should be middle color
  const cell10 = layout.cells.find(c => c.value === 50);
  const expectedMiddleColor = chart.palette[Math.floor(chart.palette.length / 2)];
  assert.equal(cell10.color, expectedMiddleColor, 'Value 50 should map to middle palette color');
});

test('HeatmapChart: legend shows correct min/max with gradient', () => {
  const chart = new HeatmapChart({
    xCategories: ['A'],
    yCategories: ['X'],
    data: [[50]],
    min: 0,
    max: 100,
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  assert.ok(layout.legend, 'Layout should have legend');
  assert.equal(layout.legend.min, 0, 'Legend min should be 0');
  assert.equal(layout.legend.max, 100, 'Legend max should be 100');
  assert.ok(layout.legend.ticks.length > 0, 'Legend should have ticks');
  
  // Check first tick is min
  const firstTick = layout.legend.ticks[0];
  assert.equal(firstTick.value, 100, 'First tick should be max (top of legend)');
  
  // Check last tick is min
  const lastTick = layout.legend.ticks[layout.legend.ticks.length - 1];
  assert.equal(lastTick.value, 0, 'Last tick should be min (bottom of legend)');
});

test('HeatmapChart: hit-testing returns row/col indices and value', () => {
  const chart = new HeatmapChart({
    xCategories: ['A', 'B'],
    yCategories: ['X', 'Y'],
    data: [[10, 20], [30, 40]],
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  // Get cell at point (should be in first cell)
  const cellWidth = layout.width / 2;
  const cellHeight = layout.height / 2;
  
  // Click in the middle of first cell
  const hit = chart.getCellAtPoint(56 + cellWidth / 2, 44 + cellHeight / 2, layout);
  
  assert.ok(hit, 'Should find cell at point');
  assert.equal(hit.row, 0, 'Row should be 0');
  assert.equal(hit.col, 0, 'Col should be 0');
  assert.equal(hit.value, 10, 'Value should be 10');
  
  // Click in second cell (row 0, col 1)
  const hit2 = chart.getCellAtPoint(56 + cellWidth + cellWidth / 2, 44 + cellHeight / 2, layout);
  assert.ok(hit2, 'Should find cell at point');
  assert.equal(hit2.row, 0, 'Row should be 0');
  assert.equal(hit2.col, 1, 'Col should be 1');
  assert.equal(hit2.value, 20, 'Value should be 20');
});

test('HeatmapChart: hit-testing returns null for point outside cells', () => {
  const chart = new HeatmapChart({
    xCategories: ['A'],
    yCategories: ['X'],
    data: [[1]],
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  // Click outside the plot area
  const hit = chart.getCellAtPoint(0, 0, layout);
  assert.equal(hit, null, 'Should return null for point outside cells');
});

test('HeatmapChart: render draws cells', () => {
  const chart = new HeatmapChart({
    xCategories: ['A', 'B'],
    yCategories: ['X', 'Y'],
    data: [[1, 2], [3, 4]],
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  const calls = [];
  const ctx = makeCtx(calls);
  chart.render(ctx, layout);
  
  assert.ok(calls.includes('save'), 'Should call save');
  assert.ok(calls.includes('restore'), 'Should call restore');
  
  // Check fillRect was called for cells
  const fillRectCalls = calls.filter(c => c && c.name === 'fillRect');
  assert.ok(fillRectCalls.length >= 4, 'Should have at least 4 fillRect calls for 4 cells');
});

test('HeatmapChart: getColor returns correct color for value', () => {
  const chart = new HeatmapChart({
    xCategories: ['A'],
    yCategories: ['X'],
    data: [[50]],
    min: 0,
    max: 100,
    diverging: false,
  });
  
  const color = chart.getColor(50);
  assert.ok(typeof color === 'string', 'Color should be a string');
  assert.ok(color.startsWith('#'), 'Color should be a hex string');
});

test('HeatmapChart: getColor returns transparent for non-finite value', () => {
  const chart = new HeatmapChart({
    xCategories: ['A'],
    yCategories: ['X'],
    data: [[1]],
  });
  
  assert.equal(chart.getColor(NaN), 'transparent', 'NaN should return transparent');
  assert.equal(chart.getColor(Infinity), 'transparent', 'Infinity should return transparent');
  assert.equal(chart.getColor(null), 'transparent', 'null should return transparent');
  assert.equal(chart.getColor(undefined), 'transparent', 'undefined should return transparent');
});

test('HeatmapChart: render throws on invalid context', () => {
  const chart = new HeatmapChart({
    xCategories: ['A'],
    yCategories: ['X'],
    data: [[1]],
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  assert.throws(() => chart.render(null, layout), /A valid CanvasRenderingContext2D is required/);
  assert.throws(() => chart.render({}, layout), /A valid CanvasRenderingContext2D is required/);
});

test('HeatmapChart: empty categories and data', () => {
  const chart = new HeatmapChart({
    xCategories: [],
    yCategories: [],
    data: [],
  });
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  assert.equal(layout.cells.length, 0, 'Should have no cells for empty data');
  assert.equal(layout.xCategories.length, 0);
  assert.equal(layout.yCategories.length, 0);
});

test('HeatmapChart: custom palette', () => {
  const customPalette = ['#ff0000', '#00ff00', '#0000ff'];
  const chart = new HeatmapChart({
    xCategories: ['A', 'B', 'C'],
    yCategories: ['X'],
    data: [[0, 1, 2]],
    palette: customPalette,
    diverging: false,
  });
  
  assert.equal(chart.palette, customPalette, 'Should use custom palette');
  
  const layout = chart.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  const cell0 = layout.cells.find(c => c.value === 0);
  const cell1 = layout.cells.find(c => c.value === 1);
  const cell2 = layout.cells.find(c => c.value === 2);
  
  assert.equal(cell0.color, '#ff0000', 'Value 0 should be red');
  assert.equal(cell2.color, '#0000ff', 'Value 2 should be blue');
});

test('HeatmapChart: cell padding affects cell spacing', () => {
  const chart1 = new HeatmapChart({
    xCategories: ['A', 'B'],
    yCategories: ['X', 'Y'],
    data: [[1, 2], [3, 4]],
    cellPadding: 0,
  });
  
  const chart2 = new HeatmapChart({
    xCategories: ['A', 'B'],
    yCategories: ['X', 'Y'],
    data: [[1, 2], [3, 4]],
    cellPadding: 10,
  });
  
  const layout1 = chart1.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  const layout2 = chart2.computeLayout({ left: 56, top: 44, right: 356, bottom: 344 });
  
  // Higher padding should result in smaller cells
  assert.ok(layout2.cells[0].width < layout1.cells[0].width, 'Higher padding should reduce cell width');
});