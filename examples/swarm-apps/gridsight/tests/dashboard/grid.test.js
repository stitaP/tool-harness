import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GridModel, SNAP_SIZE, RESIZE_HANDLES } from '../../src/dashboard/grid.ts';

function tileAt(model, id) {
  const tile = model.getTiles().find((item) => item.id === id);
  assert.ok(tile, `expected tile ${id}`);
  return tile;
}

test('addTile stores a tile at the snapped position with its requested size', () => {
  const model = new GridModel();
  const tile = model.addTile({ id: 'chart', x: 10, y: 10, width: 200, height: 150 });
  assert.equal(SNAP_SIZE, 20);
  assert.deepEqual(
    { x: tile.x, y: tile.y, width: tile.width, height: tile.height },
    { x: 0, y: 0, width: 200, height: 150 },
  );
  assert.deepEqual(model.getTiles(), [tile]);
});

test('removeTile removes only the requested tile and reports missing ids', () => {
  const model = new GridModel();
  model.addTile({ id: 'a' });
  model.addTile({ id: 'b' });
  assert.equal(model.removeTile('a'), true);
  assert.equal(model.removeTile('a'), false);
  assert.deepEqual(model.getTiles().map((tile) => tile.id), ['b']);
});

test('drag by (25,30) moves the tile to snapped position (20,20)', () => {
  const model = new GridModel();
  model.addTile({ id: 'chart', x: 0, y: 0, width: 200, height: 150 });
  model.beginDrag('chart', 50, 50);
  model.updateDrag(75, 80);
  model.endDrag();
  const tile = tileAt(model, 'chart');
  assert.equal(tile.x, 20);
  assert.equal(tile.y, 20);
  assert.equal(model.dragState, null);
});

test('moveTile snaps direct moves and never places tiles above or left of canvas', () => {
  const model = new GridModel();
  model.addTile({ id: 'chart' });
  model.moveTile('chart', 25, 30);
  assert.deepEqual([tileAt(model, 'chart').x, tileAt(model, 'chart').y], [20, 20]);
  model.moveTile('chart', -50, -50);
  assert.deepEqual([tileAt(model, 'chart').x, tileAt(model, 'chart').y], [0, 0]);
});

test('bottom-right resize by (35,25) snaps size to (240,160)', () => {
  const model = new GridModel();
  model.addTile({ id: 'chart', x: 0, y: 0, width: 200, height: 150 });
  model.beginResize('chart', 'se', 200, 150);
  model.updateResize(235, 175);
  model.endResize();
  const tile = tileAt(model, 'chart');
  assert.equal(tile.width, 240);
  assert.equal(tile.height, 160);
  assert.equal(model.resizeState, null);
});

test('north-west resize snaps both dimensions and the anchored position', () => {
  const model = new GridModel();
  model.addTile({ id: 'chart', x: 100, y: 100, width: 200, height: 150 });
  model.beginResize('chart', 'nw', 100, 100);
  model.updateResize(125, 130);
  const tile = tileAt(model, 'chart');
  assert.deepEqual(
    { x: tile.x, y: tile.y, width: tile.width, height: tile.height },
    { x: 120, y: 120, width: 180, height: 130 },
  );
});

test('all eight resize handles are available and invalid handles are rejected', () => {
  assert.deepEqual([...RESIZE_HANDLES], ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
  const model = new GridModel();
  model.addTile({ id: 'chart' });
  assert.throws(() => model.beginResize('chart', 'middle', 0, 0), /Unknown resize handle/);
});

test('z-order management brings tiles forward and sends them backward', () => {
  const model = new GridModel();
  model.addTile({ id: 'a' });
  model.addTile({ id: 'b' });
  model.addTile({ id: 'c' });
  assert.ok(tileAt(model, 'c').zIndex > tileAt(model, 'b').zIndex);
  model.bringToFront('a');
  assert.ok(tileAt(model, 'a').zIndex > tileAt(model, 'c').zIndex);
  model.sendToBack('b');
  assert.ok(tileAt(model, 'b').zIndex < tileAt(model, 'c').zIndex);
});

test('serialization round-trip preserves positions, sizes and z-order', () => {
  const model = new GridModel({ width: 900, height: 600 });
  model.addTile({ id: 'chart', x: 25, y: 30, width: 240, height: 160, kind: 'chart', title: 'Revenue' });
  model.addTile({ id: 'kpi', x: 300, y: 40, width: 180, height: 100, kind: 'kpi', title: 'Sales' });
  model.bringToFront('chart');
  const restored = GridModel.fromJSON(JSON.stringify(model.toJSON()));
  assert.deepEqual(restored.getTiles(), model.getTiles());
  assert.deepEqual(restored.toJSON(), model.toJSON());
});

test('returned tiles are copies so callers cannot mutate the registry', () => {
  const model = new GridModel();
  const added = model.addTile({ id: 'chart', x: 0, y: 0 });
  added.x = 500;
  model.getTiles()[0].y = 500;
  assert.deepEqual([tileAt(model, 'chart').x, tileAt(model, 'chart').y], [0, 0]);
});
