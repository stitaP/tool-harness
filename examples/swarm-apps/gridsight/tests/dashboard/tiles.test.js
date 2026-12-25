import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as tiles from '../../public/dashboard/tiles.js';

const {
  TileBase, ChartTile, KPITile, TableTile, SlicerTile, TextTile,
  createTile, getTileTypes, registerTileType, markdownToHtml,
} = tiles;

function context() {
  const calls = [];
  return {
    calls,
    save() { calls.push('save'); },
    restore() { calls.push('restore'); },
    fillRect(...args) { calls.push(['fillRect', ...args]); },
    strokeRect(...args) { calls.push(['strokeRect', ...args]); },
    fillText(...args) { calls.push(['fillText', ...args]); },
  };
}

const cases = [
  ['chart', ChartTile, 400, 300, { chartType: 'column' }],
  ['kpi', KPITile, 200, 120, { valueRange: 'Sheet1!B2' }],
  ['table', TableTile, 400, 300, { dataRange: 'Sheet1!A1:D20' }],
  ['slicer', SlicerTile, 200, 150, { columnRange: 'Sheet1!A2:A20' }],
  ['text', TextTile, 300, 100, { markdown: 'Hello' }],
];

test('registry exposes all five types and creates instances with owner-confirmed defaults', () => {
  assert.deepEqual(getTileTypes(), ['chart', 'kpi', 'table', 'slicer', 'text']);
  for (const [type, TileClass, w, h, config] of cases) {
    const tile = createTile(type, config);
    assert.ok(tile instanceof TileBase);
    assert.ok(tile instanceof TileClass);
    assert.equal(tile.type, type);
    assert.equal(tile.kind, type);
    assert.equal(tile.w, w);
    assert.equal(tile.h, h);
    assert.equal(tile.width, w);
    assert.equal(tile.height, h);
    assert.ok(tile.id);
    assert.equal(tile.x, 0);
    assert.equal(tile.y, 0);
    assert.equal(tile.z, 0);
  }
});

test('chart creation merges supplied config with defaults without mutating defaults', () => {
  const tile = createTile('chart', { chartType: 'column' });
  assert.deepEqual(tile.config, { chartType: 'column', dataRange: '', options: {} });
  const line = createTile('chart', { chartType: 'line', dataRange: 'A1:B8', options: { legend: false } });
  assert.equal(line.config.chartType, 'line');
  assert.equal(line.config.dataRange, 'A1:B8');
  assert.deepEqual(line.config.options, { legend: false });
  assert.equal(tile.config.chartType, 'column');
});

test('KPI schema includes valueRange as required plus label, format and trendRange', () => {
  const schema = KPITile.getConfigSchema();
  assert.equal(schema.type, 'object');
  assert.ok(schema.required.includes('valueRange'));
  for (const field of ['valueRange', 'label', 'format', 'trendRange']) {
    assert.ok(schema.properties[field], `missing ${field}`);
  }
  assert.deepEqual(createTile('kpi', { valueRange: 'B2' }).getConfigSchema(), schema);
  assert.throws(() => createTile('kpi'), /requires config\.valueRange/);
});

test('every tile exposes a JSON object schema with its required fields', () => {
  for (const [, TileClass] of cases) {
    const schema = TileClass.getConfigSchema();
    assert.equal(schema.type, 'object');
    assert.ok(Array.isArray(schema.required));
    assert.equal(typeof schema.properties, 'object');
    for (const field of schema.required) assert.ok(schema.properties[field]);
  }
  assert.throws(() => createTile('table'), /requires config\.dataRange/);
  assert.throws(() => createTile('slicer'), /requires config\.columnRange/);
});

test('slicer permits multiple values only in multiSelect mode', () => {
  const tile = createTile('slicer', {
    columnRange: 'A2:A10', values: ['East', 'West'], multiSelect: true,
  });
  assert.deepEqual(tile.config.values, ['East', 'West']);
  assert.match(tile.render(context()), /<select multiple>/);
  assert.throws(() => createTile('slicer', {
    columnRange: 'A2:A10', values: ['East', 'West'], multiSelect: false,
  }), /only when multiSelect is true/);
});

test('text tile renders safe markdown to HTML and escapes source HTML', () => {
  const tile = createTile('text', { markdown: '# Sales\n\n**Revenue** is *up* <script>x</script>', fontSize: 18 });
  const html = tile.render(context());
  assert.match(html, /<h1>Sales<\/h1>/);
  assert.match(html, /<strong>Revenue<\/strong> is <em>up<\/em>/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /font-size:18px/);
  assert.equal(markdownToHtml('one\n\ntwo'), '<p>one</p><p>two</p>');
});

test('all tile render methods draw and restore a Canvas context without errors', () => {
  for (const [type, , , , config] of cases) {
    const ctx = context();
    const html = createTile(type, config).render(ctx);
    assert.equal(typeof html, 'string');
    assert.equal(ctx.calls[0], 'save');
    assert.equal(ctx.calls.at(-1), 'restore');
    assert.ok(ctx.calls.some((call) => Array.isArray(call) && call[0] === 'fillRect'));
  }
});

test('layout overrides and grid aliases work', () => {
  const tile = createTile('text', { id: 'intro', x: 20, y: 40, w: 500, h: 160, z: 3, markdown: 'Hi' });
  assert.equal(tile.id, 'intro');
  assert.deepEqual([tile.x, tile.y, tile.width, tile.height, tile.zIndex], [20, 40, 500, 160, 3]);
  tile.width = 480;
  tile.height = 140;
  tile.zIndex = 4;
  assert.deepEqual([tile.w, tile.h, tile.z], [480, 140, 4]);
});

test('registry rejects unknown types and supports custom subclasses', () => {
  assert.throws(() => createTile('unknown'), /Unknown tile type: unknown/);
  class CustomTile extends TextTile {}
  registerTileType('custom', CustomTile);
  assert.ok(getTileTypes().includes('custom'));
  assert.ok(createTile('custom', { markdown: 'custom' }) instanceof CustomTile);
});

test('TypeScript module exports the same public tile API as the browser module', async () => {
  const source = await readFile(new URL('../../src/dashboard/tiles.ts', import.meta.url), 'utf8');
  for (const name of ['TileBase', 'ChartTile', 'KPITile', 'TableTile', 'SlicerTile', 'TextTile', 'registerTileType', 'createTile', 'getTileTypes']) {
    assert.match(source, new RegExp(`export (?:abstract )?(?:class|function) ${name}\\b`), name);
  }
  const css = await readFile(new URL('../../public/dashboard/tile-properties.css', import.meta.url), 'utf8');
  assert.match(css, /\.tile-properties\s*\{/);
  assert.match(css, /inset:\s*0 0 0 auto/);
});
