import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  Chart3DTile, Chart3DSurfaceTile, Chart3DScatterTile, Chart3DColumnTile,
  CHART3D_TYPES, CHART3D_SNAP_SIZE,
} from '../../public/js/dashboard/tiles/Chart3DTile.js';
import { TileBase, createTile, getTileTypes } from '../../public/dashboard/tiles.js';

class Renderer {
  constructor() { this.data = []; this.renders = 0; this.sizes = []; this.destroyed = false; }
  setData(data, chartType) { this.data.push({ data: structuredClone(data), chartType }); }
  render() { this.renders += 1; }
  resize(width, height) { this.sizes.push([width, height]); }
  destroy() { this.destroyed = true; }
}

function canvas() {
  return {
    width: 200, height: 200, style: {},
    toDataURL(type) { assert.equal(type, 'image/png'); return 'data:image/png;base64,cG5nLXNuYXBzaG90'; },
  };
}

function tile(type = 'chart3d-surface', extra = {}) {
  const renderer = new Renderer();
  const instance = createTile(type, {
    dataRange: 'Sheet1!A1:C3', renderer, canvas: canvas(), interaction: {}, ...extra,
  });
  return { tile: instance, renderer };
}

class Bus {
  constructor() { this.listeners = new Map(); }
  on(name, listener) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(listener);
    return () => this.listeners.get(name).delete(listener);
  }
  emit(name, detail) { for (const listener of this.listeners.get(name) ?? []) listener({ detail }); }
}

test('all three 3D chart types appear in the dashboard add-tile registry', () => {
  for (const type of CHART3D_TYPES) assert.ok(getTileTypes().includes(type), `${type} missing from add-tile menu`);
  assert.ok(createTile('chart3d-surface', { dataRange: 'A1:C3' }) instanceof Chart3DSurfaceTile);
  assert.ok(createTile('chart3d-scatter', { dataRange: 'A1:C3' }) instanceof Chart3DScatterTile);
  assert.ok(createTile('chart3d-column', { dataRange: 'A1:C3' }) instanceof Chart3DColumnTile);
  assert.ok(createTile('chart3d-surface', { dataRange: 'A1:C3' }) instanceof TileBase);
});

test('adding a surface tile renders sample data through the WebGL renderer', () => {
  const { tile: surface, renderer } = tile();
  surface.setData([[1, 2, 3], [4, 5, 6]]);
  assert.equal(renderer.data.at(-1).chartType, 'surface');
  assert.deepEqual(renderer.data.at(-1).data, { x: [0, 1, 2], y: [0, 1], z: [[1, 2, 3], [4, 5, 6]], seriesName: 'Value' });
  assert.equal(renderer.renders, 1);
  const html = surface.render();
  assert.match(html, /tile-chart3d/);
  assert.match(html, /data-chart-type="surface"/);
  assert.match(html, /data-point-count="2"/);
});

test('drag resize from 200x200 to 400x300 snaps exactly and resizes canvas and interaction layer', () => {
  const interaction = { sizes: [], resize(w, h) { this.sizes.push([w, h]); } };
  const { tile: surface, renderer } = tile('chart3d-surface', { w: 200, h: 200, interaction });
  assert.deepEqual(surface.resize(400, 300), { width: 400, height: 300 });
  assert.equal(CHART3D_SNAP_SIZE, 20);
  assert.deepEqual([surface.w, surface.h], [400, 300]);
  assert.deepEqual([surface.canvas.width, surface.canvas.height], [400, 300]);
  assert.deepEqual([surface.canvas.style.width, surface.canvas.style.height], ['400px', '300px']);
  assert.deepEqual(renderer.sizes, [[400, 300]]);
  assert.deepEqual(interaction.sizes, [[400, 300]]);
  assert.deepEqual(surface.resize(397, 291), { width: 400, height: 300 });
});

test('slicer filter events update chart data and clearing restores every row', () => {
  const bus = new Bus();
  const { tile: surface, renderer } = tile('chart3d-surface', { eventBus: bus });
  surface.setData([[1], [2], [3], [4]]);
  bus.emit('slicer-filter', { indices: [1, 3] });
  assert.deepEqual(surface.getFilteredData(), [[2], [4]]);
  assert.deepEqual(renderer.data.at(-1).data.z, [[2], [4]]);
  assert.equal(renderer.renders, 2);
  bus.emit('slicer-change', { clear: true });
  assert.equal(surface.getFilteredData().length, 4);
  assert.deepEqual(renderer.data.at(-1).data.z, [[1], [2], [3], [4]]);
});

test('GridModel-compatible setFilterIndices immediately updates the chart', () => {
  const { tile: surface, renderer } = tile();
  surface.setData([[10], [20], [30]]).setFilterIndices([0, 2]);
  assert.deepEqual(renderer.data.at(-1).data.z, [[10], [30]]);
});

test('config panel exposes chart type, data range, series and options and applies edits', () => {
  const { tile: surface, renderer } = tile();
  const panel = surface.getConfigPanel();
  assert.deepEqual(panel.fields.map((field) => field.name), ['chartType', 'dataRange', 'series', 'options']);
  surface.updateConfig({ chartType: 'scatter', dataRange: 'Sheet2!A1:D8', series: '{"name":"Revenue"}', options: '{"legend":false}' });
  assert.equal(surface.type, 'chart3d-scatter');
  assert.equal(surface.config.dataRange, 'Sheet2!A1:D8');
  assert.deepEqual(surface.config.series, { name: 'Revenue' });
  assert.deepEqual(surface.config.options, { legend: false });
  surface.setData([[7]]);
  assert.equal(renderer.data.at(-1).chartType, 'scatter');
  assert.equal(renderer.data.at(-1).data.seriesName, 'Revenue');
  assert.throws(() => surface.updateConfig({ chartType: 'pie' }), /Unsupported 3D chart type/);
});

test('config panel renders real controls in a browser DOM', () => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const { tile: surface } = tile();
  const form = surface.renderConfigPanel(dom.window.document);
  assert.equal(form.querySelectorAll('[data-config-field]').length, 4);
  const range = form.querySelector('[name="dataRange"]');
  range.value = 'Sheet1!B2:D9';
  range.dispatchEvent(new dom.window.Event('change'));
  assert.equal(surface.config.dataRange, 'Sheet1!B2:D9');
  const chartType = form.querySelector('[name="chartType"]');
  assert.deepEqual([...chartType.options].map((option) => option.value), ['surface', 'scatter', 'column']);
});

test('standalone HTML export inlines the WebGL PNG snapshot and filtered data without external assets', () => {
  const { tile: surface, renderer } = tile();
  surface.setData([[1, 2], [3, 4]]).setFilterIndices([1]);
  const before = renderer.renders;
  const html = surface.exportStandaloneHTML({ title: 'Sales <3D>' });
  assert.equal(renderer.renders, before + 1, 'export renders immediately before snapshot');
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<img id="chart3d-snapshot"[^>]+src="data:image\/png;base64,cG5nLXNuYXBzaG90"/);
  assert.match(html, /Sales &lt;3D&gt;/);
  assert.match(html, /<script type="application\/json" id="chart3d-data">/);
  const json = html.match(/<script type="application\/json" id="chart3d-data">([\s\S]*?)<\/script>/)[1];
  const payload = JSON.parse(json);
  assert.deepEqual(payload.data, [[3, 4]]);
  assert.deepEqual(payload.chartData.z, [[3, 4]]);
  assert.equal(payload.width, 400);
  assert.equal(payload.height, 300);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=/);
});

test('export escapes script-closing content in embedded data', () => {
  const { tile: surface } = tile();
  surface.setData([['</script><script>alert(1)</script>']]);
  const html = surface.exportStandaloneHTML();
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /\\u003c\/script>/);
});

test('destroy disconnects slicer listeners and releases interaction and renderer resources', () => {
  const bus = new Bus();
  let interactionDestroyed = false;
  const { tile: surface, renderer } = tile('chart3d-surface', {
    eventBus: bus, interaction: { destroy() { interactionDestroyed = true; } },
  });
  surface.destroy();
  assert.equal(interactionDestroyed, true);
  assert.equal(renderer.destroyed, true);
  assert.equal([...bus.listeners.values()].reduce((sum, listeners) => sum + listeners.size, 0), 0);
});
