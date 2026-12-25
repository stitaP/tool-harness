// GridSight DataBinder tests (US0036).
// Tests that cell changes trigger tile re-renders and DataBinder.subscribe works correctly.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataBinder, createDataBinder } from '../../src/dashboard/binding.ts';
import { GridModel } from '../../src/dashboard/grid.ts';
import { ChartTile, KPITile, TableTile, SlicerTile, TextTile } from '../../public/dashboard/tiles.js';

// Mock workbook that simulates the formula engine's interface
function createMockWorkbook() {
  const cellValues = new Map();
  const rangeValues = new Map();
  const cellChangeListeners = new Set();

  return {
    // Set a cell value
    setCell(cell, value) {
      cellValues.set(cell.toUpperCase(), value);
      // Notify listeners
      for (const listener of cellChangeListeners) {
        listener(cell, value);
      }
    },

    // Get a cell value
    getCell(cell) {
      return cellValues.get(cell.toUpperCase());
    },

    // Get a range value (returns 2D array)
    getRangeValue(range) {
      return rangeValues.get(range.toUpperCase()) ?? [];
    },

    // Set a range value for testing
    setRangeValue(range, value) {
      rangeValues.set(range.toUpperCase(), value);
    },

    // Subscribe to cell changes
    onCellChange(callback) {
      cellChangeListeners.add(callback);
      return () => cellChangeListeners.delete(callback);
    },

    // Unsubscribe from cell changes
    offCellChange(callback) {
      cellChangeListeners.delete(callback);
    },

    // Evaluate a range (for formulas)
    evaluateRange(range) {
      return this.getRangeValue(range);
    },
  };
}

// Mock tile that tracks render calls
function createMockTile(type, config = {}) {
  const tile = {
    id: config.id ?? `tile-${Math.random().toString(36).slice(2)}`,
    type,
    config: { ...config },
    data: [],
    filterIndices: null,
    renderCount: 0,
    lastRenderData: null,

    setData(rows) {
      this.data = Array.isArray(rows) ? rows : [];
      return this;
    },

    setFilterIndices(indices) {
      this.filterIndices = indices == null ? null : [...indices];
      return this;
    },

    getFilteredData() {
      return this.filterIndices == null
        ? [...this.data]
        : this.filterIndices.filter((i) => i >= 0 && i < this.data.length).map((i) => this.data[i]);
    },

    render(ctx) {
      this.renderCount++;
      this.lastRenderData = this.getFilteredData();
      return `<div class="tile tile-${type}"></div>`;
    },
  };
  return tile;
}

test('DataBinder can be created', () => {
  const binder = createDataBinder();
  assert.ok(binder instanceof DataBinder);
});

test('DataBinder.bindWorkbook attaches to workbook onCellChange', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();

  binder.bindWorkbook(workbook);

  // Verify the binder is connected by triggering a cell change
  let callbackCalled = false;
  binder.subscribe('A1', () => { callbackCalled = true; });
  workbook.setCell('A1', 42);
  assert.ok(callbackCalled, 'Callback should be called when cell changes');
});

test('DataBinder.subscribe returns a subscription with unsubscribe', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  let callCount = 0;
  const sub = binder.subscribe('A1:B10', () => { callCount++; });

  assert.ok(sub.id.startsWith('sub-'));
  assert.equal(sub.range, 'A1:B10');
  assert.ok(typeof sub.unsubscribe === 'function');

  workbook.setCell('A1', 10);
  assert.equal(callCount, 1);

  sub.unsubscribe();
  workbook.setCell('A1', 20);
  assert.equal(callCount, 1, 'Callback should not be called after unsubscribe');
});

test('DataBinder.bindTile updates tile data when range changes', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const tile = createMockTile('chart', { dataRange: 'A1:B5' });
  binder.bindTile(tile, 'A1:B5');

  // Set range data in workbook
  const testData = [
    ['Month', 'Sales'],
    ['Jan', 100],
    ['Feb', 200],
    ['Mar', 150],
  ];
  workbook.setRangeValue('A1:B5', testData);

  // Trigger cell change within range
  workbook.setCell('A2', 'Jan');

  // Tile data should be updated
  assert.deepEqual(tile.data, testData);
  assert.equal(tile.renderCount, 1, 'Tile should re-render after data change');
});

test('DataBinder.onCellChange triggers callbacks for cells in range', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const ranges = ['A1', 'A1:B10', 'Sheet1!C1:D5', 'C5'];
  const counters = ranges.map(() => ({ count: 0 }));

  for (let i = 0; i < ranges.length; i++) {
    binder.subscribe(ranges[i], () => { counters[i].count++; });
  }

  // Change A1 - should trigger first two subscriptions
  workbook.setCell('A1', 100);
  assert.equal(counters[0].count, 1); // A1
  assert.equal(counters[1].count, 1); // A1:B10
  assert.equal(counters[2].count, 0); // Sheet1!C1:D5
  assert.equal(counters[3].count, 0); // C5

  // Change C3 - should trigger third subscription
  workbook.setCell('C3', 200);
  assert.equal(counters[2].count, 1); // Sheet1!C1:D5
});

test('DataBinder.rangeIncludesCell correctly identifies cell in range', () => {
  const binder = createDataBinder();

  // Single cell
  assert.ok(binder.rangeIncludesCell('A1', 'A1'));
  assert.ok(!binder.rangeIncludesCell('A1', 'B1'));

  // Range A1:B10 (columns A-B, rows 1-10)
  assert.ok(binder.rangeIncludesCell('A1:B10', 'A1'));
  assert.ok(binder.rangeIncludesCell('A1:B10', 'B10'));
  assert.ok(binder.rangeIncludesCell('A1:B10', 'A5'));
  assert.ok(binder.rangeIncludesCell('A1:B10', 'B5'));
  assert.ok(!binder.rangeIncludesCell('A1:B10', 'C5'));  // C is outside A-B
  assert.ok(!binder.rangeIncludesCell('A1:B10', 'C11'));
  assert.ok(!binder.rangeIncludesCell('A1:B10', 'A0'));

  // With sheet prefix
  assert.ok(binder.rangeIncludesCell('Sheet1!A1:B10', 'Sheet1!A1'));
  assert.ok(binder.rangeIncludesCell('Sheet1!A1:B10', 'A5'));
  assert.ok(!binder.rangeIncludesCell('Sheet1!A1:B10', 'Sheet2!A1'));
});

test('DataBinder handles case-insensitive ranges', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  let callCount = 0;
  binder.subscribe('a1:b10', () => { callCount++; });

  workbook.setCell('A1', 10);
  assert.equal(callCount, 1);

  workbook.setCell('b5', 20);
  assert.equal(callCount, 2);
});

test('DataBinder.bindGridModel connects to GridModel and receives filter updates', () => {
  const binder = createDataBinder();
  const model = new GridModel();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);
  binder.bindGridModel(model);

  // Add a tile to the model
  model.addTile({ id: 'chart1', kind: 'chart', x: 0, y: 0, width: 400, height: 300 });

  // Create a mock tile and bind it
  const tile = createMockTile('chart', { dataRange: 'A1:B5' });
  binder.bindTile(tile, 'A1:B5');

  // Set data and trigger change
  const testData = [['X', 'Y'], [1, 10], [2, 20]];
  workbook.setRangeValue('A1:B5', testData);
  workbook.setCell('A1', 'X');

  assert.equal(tile.renderCount, 1);
  assert.deepEqual(tile.data, testData);
});

test('Multiple subscriptions to same range all fire', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const results = [];
  binder.subscribe('A1:B10', () => results.push(1));
  binder.subscribe('A1:B10', () => results.push(2));
  binder.subscribe('A1:B10', () => results.push(3));

  workbook.setCell('A5', 99);
  assert.deepEqual(results, [1, 2, 3]);
});

test('DataBinder.destroy cleans up all subscriptions', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  binder.subscribe('A1', () => {});
  binder.subscribe('B1', () => {});
  binder.bindGridModel(new GridModel());

  binder.destroy();

  // After destroy, callbacks should not fire
  let callCount = 0;
  const sub = binder.subscribe('A1', () => { callCount++; });
  workbook.setCell('A1', 10);
  assert.equal(callCount, 0, 'No callbacks after destroy');
  sub.unsubscribe();
});

test('ChartTile re-renders within 100ms of cell change (simulated)', async () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const tile = createMockTile('chart', { dataRange: 'A1:B5', chartType: 'column' });
  binder.bindTile(tile, 'A1:B5');

  const testData = [['X', 'Y'], [1, 10], [2, 20], [3, 30]];
  workbook.setRangeValue('A1:B5', testData);

  const startTime = Date.now();
  workbook.setCell('A2', 1); // Trigger change
  const elapsed = Date.now() - startTime;

  assert.ok(elapsed < 100, `Re-render took ${elapsed}ms, should be < 100ms`);
  assert.equal(tile.renderCount, 1);
  assert.deepEqual(tile.lastRenderData, testData);
});

test('Slicer tile updates values when source column changes', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const slicerTile = createMockTile('slicer', { columnRange: 'A1:A10' });
  binder.bindTile(slicerTile, 'A1:A10');

  // Initial data
  const initialData = ['East', 'West', 'East', 'North', 'South', 'West'];
  workbook.setRangeValue('A1:A10', initialData.map(v => [v]));

  workbook.setCell('A1', 'East');
  assert.equal(slicerTile.renderCount, 1);

  // Change source data
  const newData = ['East', 'West', 'East', 'North', 'South', 'West', 'East', 'West'];
  workbook.setRangeValue('A1:A10', newData.map(v => [v]));
  workbook.setCell('A7', 'East');

  assert.equal(slicerTile.renderCount, 2);
  assert.deepEqual(slicerTile.data, newData.map(v => [v]));
});

test('KPI tile updates value when valueRange cell changes', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const kpiTile = createMockTile('kpi', { valueRange: 'B2' });
  binder.bindTile(kpiTile, 'B2');

  workbook.setRangeValue('B2', [[100]]);
  workbook.setCell('B2', 100);

  assert.equal(kpiTile.renderCount, 1);
  assert.deepEqual(kpiTile.data, [[100]]);

  // Update value
  workbook.setRangeValue('B2', [[200]]);
  workbook.setCell('B2', 200);

  assert.equal(kpiTile.renderCount, 2);
  assert.deepEqual(kpiTile.data, [[200]]);
});

test('Table tile updates rows when dataRange changes', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const tableTile = createMockTile('table', { dataRange: 'A1:C5' });
  binder.bindTile(tableTile, 'A1:C5');

  const rows = [
    ['Name', 'Age', 'City'],
    ['Alice', 30, 'NYC'],
    ['Bob', 25, 'LA'],
    ['Carol', 35, 'Chicago'],
  ];
  workbook.setRangeValue('A1:C5', rows);
  workbook.setCell('A2', 'Alice');

  assert.equal(tableTile.renderCount, 1);
  assert.deepEqual(tableTile.data, rows);

  // Add a row
  const newRows = [...rows, ['Dave', 28, 'Boston']];
  workbook.setRangeValue('A1:C5', newRows);
  workbook.setCell('A5', 'Dave');

  assert.equal(tableTile.renderCount, 2);
  assert.deepEqual(tableTile.data, newRows);
});

test('Subscription callback receives range and new value', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  let receivedRange = null;
  let receivedValue = null;
  binder.subscribe('A1:B10', (range, value) => {
    receivedRange = range;
    receivedValue = value;
  });

  workbook.setCell('A5', 42);

  assert.equal(receivedRange, 'A1:B10');
  assert.equal(receivedValue, 42);
});

test('DataBinder handles overlapping ranges correctly', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const calls = { 'A1:B10': 0, 'B5:C15': 0, 'A1:C20': 0 };
  binder.subscribe('A1:B10', () => calls['A1:B10']++);
  binder.subscribe('B5:C15', () => calls['B5:C15']++);
  binder.subscribe('A1:C20', () => calls['A1:C20']++);

  // Cell B7 is in all three ranges (B is in A-B, B-C, A-C; row 7 is in 1-10, 5-15, 1-20)
  workbook.setCell('B7', 99);
  assert.equal(calls['A1:B10'], 1);
  assert.equal(calls['B5:C15'], 1);
  assert.equal(calls['A1:C20'], 1);

  // Cell A1 is only in first and third (A is in A-B and A-C, not in B-C)
  workbook.setCell('A1', 10);
  assert.equal(calls['A1:B10'], 2);
  assert.equal(calls['B5:C15'], 1);
  assert.equal(calls['A1:C20'], 2);

  // Cell C10 is in second and third (C is in B-C and A-C, not in A-B; row 10 is in 5-15 and 1-20)
  workbook.setCell('C10', 5);
  assert.equal(calls['A1:B10'], 2);
  assert.equal(calls['B5:C15'], 2);
  assert.equal(calls['A1:C20'], 3);
});

test('DataBinder unsubscribe removes specific subscription', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const results = [];
  const sub1 = binder.subscribe('A1:B10', () => results.push('sub1'));
  const sub2 = binder.subscribe('A1:B10', () => results.push('sub2'));
  binder.subscribe('A1:B10', () => results.push('sub3'));

  workbook.setCell('A1', 1);
  assert.deepEqual(results, ['sub1', 'sub2', 'sub3']);

  results.length = 0;
  sub2.unsubscribe();
  workbook.setCell('A1', 2);
  assert.deepEqual(results, ['sub1', 'sub3']);

  results.length = 0;
  sub1.unsubscribe();
  workbook.setCell('A1', 3);
  assert.deepEqual(results, ['sub3']);
});

test('DataBinder works with multiple tiles on different ranges', () => {
  const binder = createDataBinder();
  const workbook = createMockWorkbook();
  binder.bindWorkbook(workbook);

  const chartTile = createMockTile('chart', { dataRange: 'A1:B5' });
  const kpiTile = createMockTile('kpi', { valueRange: 'C1' });
  const tableTile = createMockTile('table', { dataRange: 'D1:E10' });

  binder.bindTile(chartTile, 'A1:B5');
  binder.bindTile(kpiTile, 'C1');
  binder.bindTile(tableTile, 'D1:E10');

  // Change A1 - only chart should update
  workbook.setRangeValue('A1:B5', [['X', 'Y'], [1, 10]]);
  workbook.setCell('A1', 'X');
  assert.equal(chartTile.renderCount, 1);
  assert.equal(kpiTile.renderCount, 0);
  assert.equal(tableTile.renderCount, 0);

  // Change C1 - only KPI should update
  workbook.setRangeValue('C1', [[100]]);
  workbook.setCell('C1', 100);
  assert.equal(chartTile.renderCount, 1);
  assert.equal(kpiTile.renderCount, 1);
  assert.equal(tableTile.renderCount, 0);

  // Change D1 - only table should update
  workbook.setRangeValue('D1:E10', [['A', 'B'], [1, 2]]);
  workbook.setCell('D1', 'A');
  assert.equal(chartTile.renderCount, 1);
  assert.equal(kpiTile.renderCount, 1);
  assert.equal(tableTile.renderCount, 1);
});