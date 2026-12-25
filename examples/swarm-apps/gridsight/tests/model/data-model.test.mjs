// Tests for the GridSight semantic data model (US00217).

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DataModel,
  Relationship,
  ReferentialIntegrityError,
  CARDINALITIES,
} from '../../src/model/data-model.mjs';

function buildModel() {
  const model = new DataModel();
  model.addTable({
    name: 'Customers',
    columns: ['Id', 'Name', 'Region'],
    rows: [
      [1, 'Acme', 'West'],
      [2, 'Globex', 'East'],
    ],
  });
  model.addTable({
    name: 'Orders',
    columns: ['Id', 'CustomerId', 'Amount'],
    rows: [
      [10, 1, 100],
      [11, 1, 250],
      [12, 2, 75],
    ],
  });
  return model;
}

test('Relationship stores fromTable/fromColumn/toTable/toColumn/cardinality', () => {
  const relationship = new Relationship({
    fromTable: 'Customers',
    fromColumn: 'Id',
    toTable: 'Orders',
    toColumn: 'CustomerId',
    cardinality: CARDINALITIES.ONE_TO_MANY,
  });
  assert.equal(relationship.fromTable, 'Customers');
  assert.equal(relationship.fromColumn, 'Id');
  assert.equal(relationship.toTable, 'Orders');
  assert.equal(relationship.toColumn, 'CustomerId');
  assert.equal(relationship.cardinality, 'one-to-many');
  assert.deepEqual(relationship.oneSide, { table: 'Customers', column: 'Id' });
  assert.deepEqual(relationship.manySide, { table: 'Orders', column: 'CustomerId' });
});

test('Relationship rejects incomplete definitions and unknown cardinality', () => {
  assert.throws(() => new Relationship({ fromTable: 'A', fromColumn: 'x' }), /requires/);
  assert.throws(() => new Relationship({
    fromTable: 'A', fromColumn: 'x', toTable: 'A', toColumn: 'y',
  }), /itself/);
  assert.throws(() => new Relationship({
    fromTable: 'A', fromColumn: 'x', toTable: 'B', toColumn: 'y', cardinality: 'many-to-many',
  }), /Unknown cardinality/);
});

test('DataModel.addTable() stores typed columns and rows', () => {
  const model = buildModel();
  const customers = model.getTable('Customers');
  assert.ok(customers);
  assert.deepEqual(customers.columns.map((c) => c.name), ['Id', 'Name', 'Region']);
  assert.equal(customers.columns[0].type, 'number');
  assert.equal(customers.columns[1].type, 'text');
  assert.equal(customers.rowCount ?? customers.rows.length, 2);
  assert.deepEqual(model.getRows('Orders')[0], { Id: 10, CustomerId: 1, Amount: 100 });
});

test('DataModel.addRelationship() links Orders to Customers one-to-many', () => {
  const model = buildModel();
  const relationship = model.addRelationship({
    fromTable: 'Customers',
    fromColumn: 'Id',
    toTable: 'Orders',
    toColumn: 'CustomerId',
    cardinality: CARDINALITIES.ONE_TO_MANY,
  });
  assert.ok(relationship instanceof Relationship);
  assert.equal(model.relationships.length, 1);
  const related = model.getRelatedTables('Orders');
  assert.equal(related.length, 1);
  assert.equal(related[0].table, 'Customers');
  assert.equal(related[0].role, 'one');
  assert.equal(related[0].direction, 'one-to-many');
  assert.equal(model.getRelatedTables('Customers')[0].table, 'Orders');
  assert.equal(model.getRelatedTables('Customers')[0].role, 'many');
});

test('addRelationship() rejects unknown tables and columns', () => {
  const model = buildModel();
  assert.throws(() => model.addRelationship({
    fromTable: 'Nope', fromColumn: 'Id', toTable: 'Orders', toColumn: 'CustomerId',
  }), /unknown table/);
  assert.throws(() => model.addRelationship({
    fromTable: 'Customers', fromColumn: 'Nope', toTable: 'Orders', toColumn: 'CustomerId',
  }), /unknown column/);
});

test('Relationships enforce referential integrity on load', () => {
  const model = new DataModel();
  assert.throws(() => model.loadTables(
    [
      { name: 'Customers', columns: ['Id'], rows: [[1]] },
      { name: 'Orders', columns: ['CustomerId'], rows: [[1], [99]] },
    ],
    [{ fromTable: 'Customers', fromColumn: 'Id', toTable: 'Orders', toColumn: 'CustomerId' }],
  ), ReferentialIntegrityError);

  const good = new DataModel();
  good.loadTables(
    [
      { name: 'Customers', columns: ['Id'], rows: [[1]] },
      { name: 'Orders', columns: ['CustomerId'], rows: [[1], [1]] },
    ],
    [{ fromTable: 'Customers', fromColumn: 'Id', toTable: 'Orders', toColumn: 'CustomerId' }],
  );
  const validation = good.validate();
  assert.equal(validation.ok, true);
  assert.deepEqual(validation.errors, []);
});

test('validate() reports the unmatched key values', () => {
  const model = buildModel();
  model.addRelationship({
    fromTable: 'Customers', fromColumn: 'Id', toTable: 'Orders', toColumn: 'CustomerId',
  });
  model.getTable('Orders').rows.push([13, 42, 10]);
  const validation = model.validate();
  assert.equal(validation.ok, false);
  assert.equal(validation.errors.length, 1);
  assert.deepEqual(validation.errors[0].missing, [42]);
  assert.equal(validation.errors[0].side, 'Orders[CustomerId]');
});

test('DataModel stores named measures', () => {
  const model = new DataModel();
  model.addMeasure('Total Sales', 'SUM(Sales[Amount])');
  assert.equal(model.getMeasure('Total Sales'), 'SUM(Sales[Amount])');
  assert.equal(model.getMeasure('total sales'), 'SUM(Sales[Amount])');
  assert.deepEqual(model.getMeasureNames(), ['Total Sales']);
  assert.throws(() => model.addMeasure('Bad', ''), /expression string/);
});
