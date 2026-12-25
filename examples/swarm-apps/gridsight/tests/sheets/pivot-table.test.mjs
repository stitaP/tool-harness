import test from 'node:test';
import assert from 'node:assert/strict';
import { PivotTable, PivotFieldList, aggregate } from '../../src/sheets/pivot-table.mjs';

const source = [
  ['Region', 'Product', 'Quarter', 'Sales', 'Units'],
  ['East', 'A', 'Q1', 10, 2],
  ['East', 'A', 'Q2', 20, 3],
  ['East', 'B', 'Q1', 5, 1],
  ['West', 'A', 'Q1', 15, 4],
  ['West', 'B', 'Q1', 30, 5],
  ['West', 'B', 'Q2', 25, 6],
];

function config(extra = {}) {
  return { sourceRange: source, rowFields: ['Region'], valueFields: [{ field: 'Sales', agg: 'sum' }], ...extra };
}

test('simple sum pivot by one row field', () => {
  assert.deepEqual(new PivotTable(config()).compute(), [
    ['Region', 'Sum of Sales'],
    ['East', 35],
    ['West', 70],
    ['Grand Total', 105],
  ]);
});

test('all aggregation types use numeric values and distinct counts correctly', () => {
  const values = [10, 20, 20, '', null, 'ignored'];
  assert.equal(aggregate(values, 'sum'), 50);
  assert.equal(aggregate(values, 'count'), 4);
  assert.equal(aggregate(values, 'average'), 50 / 3);
  assert.equal(aggregate(values, 'avg'), 50 / 3);
  assert.equal(aggregate(values, 'min'), 10);
  assert.equal(aggregate(values, 'max'), 20);
  assert.equal(aggregate(values, 'distinctcount'), 3);
  const result = new PivotTable(config({ valueFields: [
    { field: 'Sales', agg: 'sum' }, { field: 'Sales', agg: 'count' },
    { field: 'Sales', agg: 'average' }, { field: 'Sales', agg: 'min' },
    { field: 'Sales', agg: 'max' }, { field: 'Product', agg: 'distinctcount' },
  ] })).compute();
  assert.deepEqual(result[1], ['East', 35, 3, 35 / 3, 5, 20, 2]);
  assert.deepEqual(result[2], ['West', 70, 3, 70 / 3, 15, 30, 2]);
});

test('multi-level row and column fields create hierarchy and subtotals', () => {
  const result = new PivotTable(config({ rowFields: ['Region', 'Product'], colFields: ['Quarter'] })).compute();
  assert.deepEqual(result[0], ['Region', 'Product', 'Q1', 'Q2', 'Grand Total Sum of Sales']);
  assert.deepEqual(result[1], ['East', 'A', 10, 20, 30]);
  assert.deepEqual(result[2], ['East', 'B', 5, 0, 5]);
  assert.deepEqual(result[3], ['East Total', '', 15, 20, 35]);
  assert.deepEqual(result[4], ['West', 'A', 15, 0, 15]);
  assert.deepEqual(result[5], ['West', 'B', 30, 25, 55]);
  assert.deepEqual(result[6], ['West Total', '', 45, 25, 70]);
  assert.deepEqual(result[7], ['Grand Total', '', 60, 45, 105]);
});

test('filters apply before aggregation', () => {
  const result = new PivotTable(config({ filters: [{ field: 'Region', operator: 'eq', value: 'East' }] })).compute();
  assert.deepEqual(result, [['Region', 'Sum of Sales'], ['East', 35], ['Grand Total', 35]]);
  const excluded = new PivotTable(config({ filters: [{ field: 'Product', operator: 'neq', value: 'B' }] })).compute();
  assert.deepEqual(excluded.slice(1), [['East', 30], ['West', 15], ['Grand Total', 45]]);
});

test('sorting works on row labels and values in either direction', () => {
  const descending = new PivotTable(config({ sort: [{ field: 'Sales', direction: 'desc' }] })).compute();
  assert.deepEqual(descending.slice(1, 3).map((row) => row[0]), ['West', 'East']);
  const labels = new PivotTable(config({ sort: [{ field: 'Region', direction: 'desc' }] })).compute();
  assert.deepEqual(labels.slice(1, 3).map((row) => row[0]), ['West', 'East']);
  const ascending = new PivotTable(config({ sort: [{ field: 'Sales', direction: 'asc' }] })).compute();
  assert.deepEqual(ascending.slice(1, 3).map((row) => row[0]), ['East', 'West']);
});

test('subtotals match manual calculations and can be disabled', () => {
  const result = new PivotTable(config({ rowFields: ['Region', 'Product'] })).compute();
  assert.deepEqual(result.find((row) => row[0] === 'East Total'), ['East Total', '', 35]);
  assert.deepEqual(result.find((row) => row[0] === 'West Total'), ['West Total', '', 70]);
  const plain = new PivotTable(config({ rowFields: ['Region', 'Product'], subtotals: false, grandTotals: false })).compute();
  assert.equal(plain.some((row) => String(row[0]).includes('Total')), false);
});

test('range reports spill dimensions and field list supports drag/drop configuration', () => {
  assert.deepEqual(new PivotTable(config()).range('C3'), { startCell: 'C3', endCell: 'D6', rows: 4, columns: 2 });
  const fields = new PivotFieldList({ sourceRange: source });
  fields.moveField('Region', 'rows');
  fields.moveField('Quarter', 'columns');
  fields.moveField('Sales', 'values', { agg: 'average' });
  const next = fields.getConfig();
  assert.deepEqual(next.rowFields, ['Region']);
  assert.deepEqual(next.colFields, ['Quarter']);
  assert.deepEqual(next.valueFields, [{ field: 'Sales', agg: 'average' }]);
  assert.equal(new PivotTable(next).compute()[2][1], 22.5);
});
