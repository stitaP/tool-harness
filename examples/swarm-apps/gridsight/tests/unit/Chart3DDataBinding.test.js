import test from 'node:test';
import assert from 'node:assert/strict';
import { Chart3DDataBinding, parseRange } from '../../public/js/charts/Chart3DDataBinding.js';

class MockWorkbook {
  constructor(rows) {
    this.rows = rows;
    this.listeners = new Map();
    this.recalculations = 0;
  }

  on(event, listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(listener);
    return () => this.listeners.get(event)?.delete(listener);
  }

  emit(event, detail) {
    for (const listener of this.listeners.get(event) ?? []) listener(detail);
  }

  getSheet() {
    return {
      getCell: (row, col) => this.rows[row]?.[col],
    };
  }

  recalculate() {
    this.recalculations += 1;
    for (const row of this.rows) {
      for (const cell of row) {
        if (cell?.formula === '=A1*2') cell.computedValue = this.rows[0][0].value * 2;
      }
    }
  }

  setCell(row, col, value) {
    this.rows[row][col] = { value };
    this.emit('cell-changed', { sheet: 'Sheet1', row, col, address: `A${row + 1}` });
  }
}

class MockRenderer {
  constructor() {
    this.renders = 0;
    this.allocations = 0;
    this.updates = 0;
  }

  setData(data) {
    this.data = structuredClone(data);
    this.updates += 1;
    const size = data.x.length * data.y.length;
    if (size !== this.size) {
      this.size = size;
      this.allocations += 1;
      this.buffers = {
        positions: new Float32Array(size * 3),
        colors: new Float32Array(size * 3),
      };
    }
    for (let row = 0; row < data.y.length; row += 1) {
      for (let col = 0; col < data.x.length; col += 1) {
        const offset = (row * data.x.length + col) * 3;
        this.buffers.positions.set([data.x[col], data.y[row], data.z[row][col]], offset);
      }
    }
  }

  render() {
    this.renders += 1;
  }
}

function frameScheduler() {
  let nextId = 1;
  const callbacks = new Map();
  return {
    request(callback) {
      const id = nextId++;
      callbacks.set(id, callback);
      return id;
    },
    cancel(id) {
      callbacks.delete(id);
    },
    flush() {
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const callback of pending) callback(16);
    },
    get size() {
      return callbacks.size;
    },
  };
}

function setup(rows = [
  [{ value: 5 }, { value: 2 }],
  [{ value: 3 }, { value: 4 }],
]) {
  const workbook = new MockWorkbook(rows);
  const renderer = new MockRenderer();
  const frames = frameScheduler();
  const binding = new Chart3DDataBinding({
    workbook,
    renderer,
    config: { sheet: 'Sheet1', range: 'A1:B2', seriesName: 'Live values' },
    requestAnimationFrame: frames.request,
    cancelAnimationFrame: frames.cancel,
  });
  frames.flush(); // finish the initial draw before exercising live changes
  renderer.renders = 0;
  renderer.updates = 0;
  workbook.recalculations = 0;
  return { workbook, renderer, frames, binding };
}

test('parseRange reads sheet-qualified and absolute A1 ranges', () => {
  assert.deepEqual(parseRange("'Sales 2026'!$A$1:$C$3"), {
    sheet: 'Sales 2026', startRow: 0, startCol: 0, endRow: 2, endCol: 2,
  });
  assert.throws(() => parseRange('not-a-range'), /Invalid chart range/);
});

test('changing A1 from 5 to 10 updates the surface vertex height on the next frame', () => {
  const { workbook, renderer, frames } = setup();
  assert.equal(renderer.buffers.positions[2], 5);
  workbook.setCell(0, 0, 10);
  assert.equal(renderer.renders, 0, 'must not render synchronously');
  assert.equal(renderer.buffers.positions[2], 5);
  frames.flush();
  assert.equal(renderer.renders, 1);
  assert.equal(renderer.data.z[0][0], 10);
  assert.equal(renderer.buffers.positions[2], 10);
});

test('three cell edits in one animation frame cause one data update and one render', () => {
  const { workbook, renderer, frames } = setup();
  workbook.setCell(0, 0, 10);
  workbook.setCell(0, 1, 20);
  workbook.setCell(1, 0, 30);
  assert.equal(frames.size, 1);
  frames.flush();
  assert.equal(renderer.updates, 1);
  assert.equal(renderer.renders, 1);
  assert.deepEqual(renderer.data.z, [[10, 20], [30, 4]]);
});

test('chart reads recalculated formula values rather than stale cached values', () => {
  const { workbook, renderer, frames } = setup([
    [{ value: 5 }, { value: 2 }],
    [{ value: 3, formula: '=A1*2', computedValue: 10 }, { value: 4 }],
  ]);
  workbook.setCell(0, 0, 7);
  frames.flush();
  assert.equal(workbook.recalculations, 1);
  assert.equal(renderer.data.z[1][0], 14);
  assert.equal(renderer.buffers.positions[8], 14);
});

test('inserting a row reallocates buffers and renders the new range data', () => {
  const { workbook, renderer, frames } = setup();
  const oldBuffers = renderer.buffers;
  workbook.rows.splice(1, 0, [{ value: 8 }, { value: 9 }]);
  workbook.emit('rows-inserted', { sheet: 'Sheet1', start: 1, count: 1, range: 'A1:B3' });
  frames.flush();
  assert.equal(renderer.allocations, 2);
  assert.notEqual(renderer.buffers, oldBuffers);
  assert.equal(renderer.buffers.positions.length, 18);
  assert.deepEqual(renderer.data.z, [[5, 2], [8, 9], [3, 4]]);
  assert.equal(renderer.renders, 1);
});

test('deleting a row reallocates smaller buffers and renders once', () => {
  const { workbook, renderer, frames } = setup();
  workbook.rows.push([{ value: 3 }, { value: 4 }]);
  workbook.emit('rows-inserted', { sheet: 'Sheet1', start: 2, count: 1, range: 'A1:B3' });
  frames.flush();
  renderer.renders = 0;
  const allocationsBeforeDelete = renderer.allocations;
  workbook.rows.splice(1, 1);
  workbook.emit('rows-deleted', { sheet: 'Sheet1', start: 1, count: 1, range: 'A1:B2' });
  frames.flush();
  assert.equal(renderer.allocations, allocationsBeforeDelete + 1);
  assert.equal(renderer.buffers.positions.length, 12);
  assert.deepEqual(renderer.data.z, [[5, 2], [3, 4]]);
  assert.equal(renderer.renders, 1);
});

test('existing cell-change event is supported and destroy cancels work and unsubscribes', () => {
  const { workbook, renderer, frames, binding } = setup();
  workbook.rows[0][0].value = 12;
  workbook.emit('cell-change', { sheet: 'Sheet1', row: 0, col: 0 });
  assert.equal(frames.size, 1);
  binding.destroy();
  assert.equal(frames.size, 0);
  frames.flush();
  assert.equal(renderer.renders, 0);
  workbook.setCell(0, 0, 20);
  assert.equal(frames.size, 0);
});
