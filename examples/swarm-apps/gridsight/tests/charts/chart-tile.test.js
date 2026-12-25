// US0047 — tests for ChartTile (public/charts/chart-tile.js)
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ChartTile } from '../../public/charts/chart-tile.js';

/** Minimal event-bus workbook mock: on/off/emit + getRangeData. */
class MockWorkbook {
  constructor(data) {
    this._handlers = new Map();
    this._data = data || {};
    this.getRangeDataCalls = [];
  }
  on(event, handler) {
    if (!this._handlers.has(event)) this._handlers.set(event, new Set());
    this._handlers.get(event).add(handler);
  }
  off(event, handler) {
    const set = this._handlers.get(event);
    if (set) set.delete(handler);
  }
  emit(event, payload) {
    const set = this._handlers.get(event);
    if (set) for (const h of [...set]) h(payload);
  }
  listenerCount(event) {
    const set = this._handlers.get(event);
    return set ? set.size : 0;
  }
  async getRangeData(rangeRef) {
    this.getRangeDataCalls.push({ ...rangeRef });
    return this._data;
  }
}

const RANGE = { sheetId: 's1', startRow: 0, startCol: 0, endRow: 3, endCol: 2 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeTile(overrides = {}) {
  const engine = { renderCalls: [], render(data, opts) { this.renderCalls.push({ data, opts }); } };
  const tile = new ChartTile({
    chartType: 'column',
    chartOptions: { title: 't' },
    debounceMs: 100,
    chartEngine: engine,
    ...overrides,
  });
  return { tile, engine };
}

const edit = (sheetId, row, col) => ({ sheetId, startRow: row, startCol: col, endRow: row, endCol: col });

test('constructor requires chartType and defaults debounceMs to 100', () => {
  assert.throws(() => new ChartTile({}), /chartType is required/);
  const { tile } = makeTile({ debounceMs: undefined });
  assert.equal(tile.debounceMs, 100);
});

test('bindToWorkbook registers a range-changed listener on the workbook', () => {
  const { tile } = makeTile();
  const wb = new MockWorkbook();
  assert.equal(wb.listenerCount('range-changed'), 0);
  tile.bindToWorkbook(wb, RANGE);
  assert.equal(wb.listenerCount('range-changed'), 1);
  tile.destroy();
  assert.equal(wb.listenerCount('range-changed'), 0);
});

test('edit cell A1 (in range) -> updateChart called once after debounceMs', async () => {
  const { tile, engine } = makeTile();
  const wb = new MockWorkbook({ values: [['Cat', 'Val'], ['A', 1], ['B', 2]] });
  tile.bindToWorkbook(wb, RANGE);

  wb.emit('range-changed', edit('s1', 0, 0)); // A1
  assert.equal(tile.updateCount, 0, 'no update before debounce elapses');
  await sleep(220);
  assert.equal(tile.updateCount, 1, 'exactly one update after debounce');
  assert.equal(engine.renderCalls.length, 1);
  tile.destroy();
});

test('edit cell B2... wait, B2 is inside 0..3 range; use far cell (outside range) -> no updateChart', async () => {
  const { tile } = makeTile();
  const wb = new MockWorkbook({ values: [['Cat', 'Val'], ['A', 1]] });
  tile.bindToWorkbook(wb, RANGE);
  wb.emit('range-changed', edit('s1', 9, 9)); // outside rows/cols
  await sleep(220);
  assert.equal(tile.updateCount, 0, 'outside-range edit must not schedule update');
  tile.destroy();
});

test('5 rapid edits within 50ms -> single updateChart at ~100ms after first', async () => {
  const { tile, engine } = makeTile();
  const wb = new MockWorkbook({ values: [['Cat', 'Val'], ['A', 1]] });
  tile.bindToWorkbook(wb, RANGE);
  const t0 = now();
  for (let i = 0; i < 5; i++) wb.emit('range-changed', edit('s1', 0, 0));
  assert.ok(now() - t0 < 50, 'edits emitted within 50ms');
  await sleep(60);
  assert.equal(tile.updateCount, 0, 'still debouncing at +60ms');
  await sleep(160);
  assert.equal(tile.updateCount, 1, 'collapsed to one update');
  assert.equal(engine.renderCalls.length, 1);
  tile.destroy();
});

test('destroy() then edit -> no updateChart', async () => {
  const { tile } = makeTile();
  const wb = new MockWorkbook({ values: [['Cat', 'Val'], ['A', 1]] });
  tile.bindToWorkbook(wb, RANGE);
  tile.destroy();
  wb.emit('range-changed', edit('s1', 0, 0));
  await sleep(220);
  assert.equal(tile.updateCount, 0);
});

test('updateChart fetches the bound range via workbook.getRangeData(rangeRef) and renders transformed data', async () => {
  const { tile, engine } = makeTile();
  const wb = new MockWorkbook({ values: [['Cat', 'Val'], ['A', 1], ['B', 2]] });
  tile.bindToWorkbook(wb, RANGE);
  const data = await tile.updateChart();
  assert.deepEqual(wb.getRangeDataCalls, [RANGE], 'getRangeData called with the bound rangeRef');
  // first column = categories, first row = series headers (spreadsheet convention)
  assert.deepEqual(data, {
    categories: ['A', 'B'],
    series: [{ name: 'Val', values: [1, 2] }],
  });
  assert.equal(engine.renderCalls.length, 1);
  assert.deepEqual(engine.renderCalls[0].data, data);
  assert.deepEqual(engine.renderCalls[0].opts, { title: 't' });
  tile.destroy();
});

test('updateChart without bindToWorkbook throws', async () => {
  const { tile } = makeTile();
  await assert.rejects(() => tile.updateChart(), /before bindToWorkbook/);
});

test('bindToWorkbook after destroy() throws', () => {
  const { tile } = makeTile();
  tile.destroy();
  assert.throws(() => tile.bindToWorkbook(new MockWorkbook(), RANGE), /after destroy/);
});

test('edits on another sheet do not trigger updates', async () => {
  const { tile } = makeTile();
  const wb = new MockWorkbook({ values: [['Cat', 'Val'], ['A', 1]] });
  tile.bindToWorkbook(wb, RANGE);
  wb.emit('range-changed', edit('s2', 0, 0));
  await sleep(220);
  assert.equal(tile.updateCount, 0);
  tile.destroy();
});

test('destroy() cancels a pending debounce timer (edit then immediate destroy)', async () => {
  const { tile } = makeTile();
  const wb = new MockWorkbook({ values: [['Cat', 'Val'], ['A', 1]] });
  tile.bindToWorkbook(wb, RANGE);
  wb.emit('range-changed', edit('s1', 0, 0));
  tile.destroy(); // before debounce fires
  await sleep(220);
  assert.equal(tile.updateCount, 0, 'pending debounced update must be cancelled');
});

test('transformRangeData accepts rows[][] directly and empty ranges', () => {
  const { tile } = makeTile();
  // [['H'],[1]]: header row has no series columns -> one category, no series
  assert.deepEqual(
    tile.transformRangeData([['H'], [1]]),
    { categories: ['1'], series: [] },
  );
  assert.deepEqual(
    tile.transformRangeData([['Cat', 'V'], ['A', 7]]),
    { categories: ['A'], series: [{ name: 'V', values: [7] }] },
  );
  assert.deepEqual(tile.transformRangeData({ values: [] }), { categories: [], series: [] });
  assert.deepEqual(tile.transformRangeData(null), { categories: [], series: [] });
});

function now() { return Date.now(); }
