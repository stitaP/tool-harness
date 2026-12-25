import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { GridModel } from '../../src/dashboard/grid.ts';
import { ChartTile, KPITile, TableTile, SlicerTile } from '../../public/dashboard/tiles.js';
import { SlicerPanel } from '../../public/dashboard/slicer.js';

const rows = [
  { A: 'X', B: 'P', value: 10 },
  { A: 'Y', B: 'P', value: 20 },
  { A: 'X', B: 'Q', value: 30 },
  { A: 'Z', B: 'P', value: 40 },
];

function context() {
  return { save() {}, restore() {}, fillRect() {}, strokeRect() {}, fillText() {} };
}

test('slicer computes unique values and counts from its column range', () => {
  const slicer = new SlicerTile({ columnRange: 'A1:A10' });
  assert.equal(slicer.config.multiSelect, true);
  assert.equal(slicer.h, 150);
  slicer.setColumnValues(['X', 'Y', 'X', 'Z']);
  assert.deepEqual(slicer.getValueCounts(), [
    { value: 'X', count: 2 }, { value: 'Y', count: 1 }, { value: 'Z', count: 1 },
  ]);
  const html = slicer.render(context());
  assert.match(html, /type="checkbox"/);
  assert.match(html, /X \(2\)/);
});

test('multi-select emits changes and single-select behaves like a radio', () => {
  const changes = [];
  const multiple = new SlicerTile({ columnRange: 'A1:A4', onChange: (values) => changes.push(values) });
  multiple.setColumnValues(['A', 'B', 'C']);
  multiple.setFilterValues(['A', 'B']);
  assert.deepEqual(multiple.config.values, ['A', 'B']);
  assert.deepEqual(changes, [['A', 'B']]);
  const single = new SlicerTile({ columnRange: 'A1:A4', multiSelect: false });
  single.setColumnValues(['A', 'B']);
  single.setFilterValues(['A']);
  single.setFilterValues(['B']);
  assert.deepEqual(single.config.values, ['B']);
  assert.match(single.render(context()), /type="radio"/);
});

test('selecting X filters chart data to two points and KPI sums two rows', () => {
  const model = new GridModel();
  model.setFilter('category', ['X'], 'A');
  const indices = model.applyFilters(rows);
  assert.deepEqual(indices, [0, 2]);
  const chart = new ChartTile({ chartType: 'column', dataRange: 'A1:C4' });
  chart.setData(rows);
  chart.setFilterIndices(indices);
  assert.deepEqual(chart.getFilteredData(), [rows[0], rows[2]]);
  assert.equal(chart.getFilteredData().length, 2);
  assert.match(chart.render(context()), /data-point-count="2"/);
  const kpi = new KPITile({ valueRange: 'value', label: 'Total' });
  kpi.setData(rows);
  kpi.setFilterIndices(indices);
  assert.equal(kpi.getValue(), 40);
  assert.match(kpi.render(context()), />40</);
});

test('two slicers combine with AND and clear all restores every row', () => {
  const model = new GridModel();
  model.setFilter('category', ['X'], 'A');
  model.setFilter('region', ['P'], 'B');
  assert.deepEqual(model.applyFilters(rows), [0]);
  assert.ok(model.activeFilters.get('category') instanceof Set);
  model.clearFilters();
  assert.deepEqual(model.applyFilters(rows), [0, 1, 2, 3]);
});

test('table subsets rows and array data uses columnRange letters', () => {
  const model = new GridModel();
  model.setFilter('category', ['X', 'Y'], 'A');
  const arrays = [['X', 1], ['Y', 2], ['Z', 3]];
  assert.deepEqual(model.applyFilters(arrays), [0, 1]);
  const table = new TableTile({ dataRange: 'A1:B3' });
  table.setData(arrays);
  table.setFilterIndices([0, 1]);
  assert.deepEqual(table.getFilteredData(), arrays.slice(0, 2));
  assert.match(table.render(context()), /data-row-count="2"/);
});

test('grid subscriptions update every data tile and ignore slicer tiles', () => {
  const model = new GridModel();
  const chart = new ChartTile({ id: 'chart', chartType: 'line' });
  const table = new TableTile({ id: 'table', dataRange: 'A1:C4' });
  const kpi = new KPITile({ id: 'kpi', valueRange: 'value' });
  const slicer = new SlicerTile({ id: 'slicer', columnRange: 'A1:A4' });
  for (const tile of [chart, table, kpi, slicer]) tile.setData(rows);
  model.bindTiles([chart, table, kpi, slicer]);
  model.setFilter('slicer', ['X'], 'A');
  assert.equal(chart.filterIndices.length, 2);
  assert.equal(table.filterIndices.length, 2);
  assert.equal(kpi.filterIndices.length, 2);
  assert.equal(slicer.filterIndices, null);
});

test('SlicerPanel renders searchable checkboxes, select-all and clear controls', () => {
  const dom = new JSDOM('<div id="slicer"></div>');
  const tile = new SlicerTile({ columnRange: 'A1:A4' });
  tile.setColumnValues(['X', 'Y', 'X', 'Z']);
  const panel = new SlicerPanel(dom.window.document.querySelector('#slicer'), tile);
  assert.equal(panel.element.querySelectorAll('input[type="checkbox"]').length, 3);
  panel.search('Y');
  assert.equal(panel.element.querySelectorAll('.slicer-option').length, 1);
  panel.search('');
  panel.selectAll();
  assert.deepEqual(tile.config.values, ['X', 'Y', 'Z']);
  panel.clear();
  assert.deepEqual(tile.config.values, []);
  panel.destroy();
});

test('SlicerPanel virtualizes lists over 100 values', () => {
  const dom = new JSDOM('<div id="slicer"></div>');
  const tile = new SlicerTile({ columnRange: 'A1:A150' });
  tile.setColumnValues(Array.from({ length: 150 }, (_, index) => `Value ${index}`));
  const panel = new SlicerPanel(dom.window.document.querySelector('#slicer'), tile);
  assert.ok(panel.element.querySelectorAll('.slicer-option').length < 150);
  assert.equal(panel.element.querySelector('.slicer-options').dataset.virtual, 'true');
  panel.destroy();
});
