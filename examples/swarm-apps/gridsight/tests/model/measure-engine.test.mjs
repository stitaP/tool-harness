// Tests for the GridSight measure expression engine (US00217).

import test from 'node:test';
import assert from 'node:assert/strict';

import { DataModel } from '../../src/model/data-model.mjs';
import {
  MeasureEngine,
  MeasureParseError,
  FilterContext,
  tokenizeMeasure,
} from '../../src/model/measure-engine.mjs';

function buildModel() {
  const model = new DataModel();
  model.addTable({
    name: 'Sales',
    columns: ['Amount', 'Units', 'Region', 'Product', 'CustomerId'],
    rows: [
      [100, 1, 'West', 'Widget', 1],
      [200, 2, 'West', 'Gadget', 1],
      [300, 3, 'East', 'Widget', 2],
    ],
  });
  model.addTable({
    name: 'Region',
    columns: ['Name', 'Manager'],
    rows: [
      ['West', 'Ann'],
      ['East', 'Bob'],
    ],
  });
  model.addTable({
    name: 'Product',
    columns: ['Name', 'Category'],
    rows: [
      ['Widget', 'Tools'],
      ['Gadget', 'Electronics'],
    ],
  });
  model.addTable({
    name: 'Customer',
    columns: ['Id', 'Name'],
    rows: [
      [1, 'Acme'],
      [2, 'Globex'],
    ],
  });
  model.addRelationship({
    fromTable: 'Region', fromColumn: 'Name', toTable: 'Sales', toColumn: 'Region',
    cardinality: 'one-to-many',
  });
  model.addRelationship({
    fromTable: 'Product', fromColumn: 'Name', toTable: 'Sales', toColumn: 'Product',
    cardinality: 'one-to-many',
  });
  model.addRelationship({
    fromTable: 'Customer', fromColumn: 'Id', toTable: 'Sales', toColumn: 'CustomerId',
    cardinality: 'one-to-many',
  });
  model.addMeasure('Total Sales', 'SUM(Sales[Amount])');
  model.addMeasure('Average Unit Price', 'SUM(Sales[Amount]) / SUM(Sales[Units])');
  return model;
}

test('tokenizer keeps table[column] references apart from cell references', () => {
  const tokens = tokenizeMeasure('SUM(Sales[Amount])');
  assert.deepEqual(tokens.map((t) => t.type), [
    'identifier', 'punctuation', 'identifier', 'punctuation', 'identifier',
    'punctuation', 'punctuation', 'eof',
  ]);
  assert.equal(tokens[2].value, 'Sales');
  assert.equal(tokens[4].value, 'Amount');
});

test('parse() builds an AST for arithmetic and function calls', () => {
  const engine = new MeasureEngine(buildModel());
  const ast = engine.parse('SUM(Sales[Amount]) / SUM(Sales[Units])');
  assert.equal(ast.type, 'binary');
  assert.equal(ast.op, '/');
  assert.equal(ast.left.type, 'call');
  assert.equal(ast.left.name, 'SUM');
  assert.deepEqual(ast.left.args[0], { type: 'column', table: 'Sales', column: 'Amount' });
});

test('parse() rejects cell references and unknown syntax (no formula engine conflict)', () => {
  const engine = new MeasureEngine(buildModel());
  assert.throws(() => engine.parse('A1'), MeasureParseError);
  assert.throws(() => engine.parse('SUM(Sales[Amount]'), MeasureParseError);
  assert.throws(() => engine.parse('Sales[Amount] +'), MeasureParseError);
  assert.throws(() => engine.parse('SUM(Sales[Amount]) & 2'), MeasureParseError);
});

test('SUM(Sales[Amount]) returns the total', () => {
  const engine = new MeasureEngine(buildModel());
  assert.equal(engine.evaluate('SUM(Sales[Amount])'), 600);
  assert.equal(engine.evaluateMeasure('Total Sales'), 600);
  assert.equal(engine.evaluate('SUM(Sales[Units])'), 6);
  assert.equal(engine.evaluate('COUNT(Sales[Amount])'), 3);
  assert.equal(engine.evaluate('AVERAGE(Sales[Amount])'), 200);
  assert.equal(engine.evaluate('MIN(Sales[Amount])'), 100);
  assert.equal(engine.evaluate('MAX(Sales[Amount])'), 300);
});

test('arithmetic combines measures', () => {
  const engine = new MeasureEngine(buildModel());
  assert.equal(engine.evaluate('SUM(Sales[Amount]) / SUM(Sales[Units])'), 100);
  assert.equal(engine.evaluateMeasure('Average Unit Price'), 100);
  assert.equal(engine.evaluate('(SUM(Sales[Amount]) + 100) / 2'), 350);
});

test('CALCULATE(SUM(Sales[Amount]), Region[Name]="West") filters to 300', () => {
  const engine = new MeasureEngine(buildModel());
  assert.equal(engine.evaluate('CALCULATE(SUM(Sales[Amount]), Region[Name] = "West")'), 300);
  assert.equal(engine.evaluate('CALCULATE(SUM(Sales[Amount]), Region[Name] = "East")'), 300);
  assert.equal(
    engine.evaluate('CALCULATE(SUM(Sales[Amount]), Region[Name] = "West", Region[Name] = "East")'),
    300,
    'a later filter on the same column replaces the earlier one',
  );
});

test('CALCULATE extends an existing filter context', () => {
  const engine = new MeasureEngine(buildModel());
  const filterContext = new FilterContext([{ table: 'Region', column: 'Name', values: ['West'] }]);
  assert.equal(engine.evaluate('SUM(Sales[Amount])', { filterContext }), 300);
  assert.equal(
    engine.evaluate('CALCULATE(SUM(Sales[Amount]), Region[Name] = "East")', { filterContext }),
    300,
    'CALCULATE replaces the filter on the same column',
  );
  assert.equal(
    engine.evaluate('CALCULATE(SUM(Sales[Amount]), Product[Category] = "Tools")', { filterContext }),
    100,
    'West rows whose product category is Tools (Widget, 100)',
  );
});

test('ALL(Product[Category]) removes the category filter', () => {
  const engine = new MeasureEngine(buildModel());
  const filterContext = new FilterContext([{ table: 'Product', column: 'Category', values: ['Tools'] }]);
  assert.equal(engine.evaluate('SUM(Sales[Amount])', { filterContext }), 400);
  assert.equal(
    engine.evaluate('CALCULATE(SUM(Sales[Amount]), ALL(Product[Category]))', { filterContext }),
    600,
  );
  assert.equal(
    engine.evaluate('CALCULATE(SUM(Sales[Amount]), ALL(Product[Category]), Region[Name] = "West")', { filterContext }),
    300,
  );
});

test('FILTER(table, cond) returns the matching rows', () => {
  const engine = new MeasureEngine(buildModel());
  const rows = engine.evaluate('FILTER(Sales, Sales[Amount] > 150)');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.Amount), [200, 300]);
});

test('RELATED(Customer[Name]) follows the many-to-one relationship in a row context', () => {
  const engine = new MeasureEngine(buildModel());
  const salesRows = engine.model.getRows('Sales');
  const first = salesRows[0];
  assert.equal(
    engine.evaluate('RELATED(Customer[Name])', { rowContext: { table: 'Sales', row: first } }),
    'Acme',
  );
  assert.equal(
    engine.evaluate('RELATED(Customer[Name])', { rowContext: { table: 'Sales', row: salesRows[2] } }),
    'Globex',
  );
  assert.throws(
    () => engine.evaluate('RELATED(Customer[Name])'),
    /row context/,
  );
});

test('context transition turns the row context into filter context', () => {
  const engine = new MeasureEngine(buildModel());
  const salesRows = engine.model.getRows('Sales');
  assert.equal(
    engine.evaluate('SUM(Sales[Amount])', { rowContext: { table: 'Sales', row: salesRows[0] } }),
    100,
  );
  assert.equal(
    engine.evaluate('SUM(Sales[Amount])', { rowContext: { table: 'Sales', row: salesRows[2] } }),
    300,
  );
});

test('a measure works as a pivot value field', () => {
  const engine = new MeasureEngine(buildModel());
  const pivot = {
    table: 'Sales',
    rows: engine.model.getRows('Sales'),
    filters: [{ table: 'Region', column: 'Name', values: ['West'] }],
    values: [],
  };
  engine.attachMeasureToPivot(pivot, 'Total Sales');
  assert.equal(pivot.values.length, 1);
  assert.deepEqual(pivot.values[0], { field: 'Total Sales', type: 'measure', measure: 'Total Sales' });
  assert.equal(engine.evaluatePivotValue(pivot, pivot.values[0]), 300);

  const unfiltered = { table: 'Sales', rows: engine.model.getRows('Sales'), filters: [], values: [] };
  engine.attachMeasureToPivot(unfiltered, 'Total Sales');
  assert.equal(engine.evaluatePivotValue(unfiltered, unfiltered.values[0]), 600);
});

test('a measure works as a chart tile value source', () => {
  const engine = new MeasureEngine(buildModel());
  const tile = { type: 'chart', chartType: 'kpi' };
  engine.attachMeasureToChartTile(tile, 'Total Sales');
  assert.deepEqual(tile.valueSource, { type: 'measure', measure: 'Total Sales' });
  assert.equal(engine.evaluateChartTile(tile), 600);
  assert.throws(() => engine.attachMeasureToChartTile(tile, 'Nope'), /Unknown measure/);
});

test('unknown functions and columns raise clear errors', () => {
  const engine = new MeasureEngine(buildModel());
  assert.throws(() => engine.evaluate('MEDIAN(Sales[Amount])'), /Unknown function/);
  assert.throws(() => engine.evaluate('SUM(Sales[Nope])'), /Unknown column/);
  assert.throws(() => engine.evaluateMeasure('Nope'), /Unknown measure/);
});
