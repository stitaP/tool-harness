// Tests for the scheduled refresh of linked tables (US00113).
//
// Run with: node --test tests/services/refresh-scheduler.test.mjs

import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer as createHttpServer } from 'node:http';

import { Router } from '../../src/http/router.mjs';
import { WorkbookStore } from '../../src/sheets/linked-table.mjs';
import {
  RefreshScheduler,
  MIN_REFRESH_INTERVAL_MS,
  DEFAULT_REFRESH_INTERVAL_MS,
  validateRefreshInterval,
} from '../../src/services/refresh-scheduler.mjs';
import {
  createRefreshHandlers,
  registerRefreshRoutes,
} from '../../src/api/connections/refresh.mjs';

/** Fake timers: intervals are recorded and fired by hand. */
function fakeTimers() {
  const intervals = new Map();
  let nextId = 1;
  return {
    intervals,
    setInterval(fn, delay) {
      const id = nextId++;
      intervals.set(id, { fn, delay });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    /** Fire every armed interval once. */
    async fireAll() {
      for (const entry of [...intervals.values()]) {
        await entry.fn();
      }
    },
    count() {
      return intervals.size;
    },
  };
}

function silentLogger() {
  const errors = [];
  return {
    errors,
    info() {},
    warn() {},
    error(message) { errors.push(message); },
  };
}

const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us00113-'));

after(() => {
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('RefreshScheduler (US00113)', () => {
  let store;
  let timers;
  let logger;
  let queries;
  let scheduler;

  function makeWorkbook(name = 'wb') {
    const workbook = store.create(name);
    const table = workbook.createLinkedTable({
      connectionId: 'conn-1',
      query: 'SELECT 1 AS n',
      targetCell: 'A1',
      sheetId: 'Sheet1',
      columns: [{ name: 'n', type: 'number' }],
      rows: [[1]],
    });
    store.save(workbook);
    return { workbook, table };
  }

  let counter = 0;

  beforeEach(() => {
    counter += 1;
    store = new WorkbookStore({ dir: join(tmpDir, 'workbooks') });
    timers = fakeTimers();
    logger = silentLogger();
    queries = [];
    scheduler = new RefreshScheduler({
      store,
      logger,
      timers,
      schedulesPath: join(tmpDir, `schedules-${counter}.json`),
      runQuery: async (connection, sql) => {
        queries.push(sql);
        const result = queries.result ?? { columns: [{ name: 'n', type: 'number' }], rows: [[1]] };
        if (typeof result === 'function') return result(sql);
        return result;
      },
    });
  });

  it('refreshes a table on the configured interval', async () => {
    const { workbook, table } = makeWorkbook('interval workbook');
    queries.length = 0;
    queries.result = { columns: [{ name: 'n', type: 'number' }], rows: [[42]] };

    scheduler.schedule({
      workbookId: workbook.id,
      tableId: table.id,
      refreshIntervalMs: 60_000,
    });

    assert.equal(timers.count(), 1);
    const armed = [...timers.intervals.values()][0];
    assert.equal(armed.delay, 60_000);

    await timers.fireAll();

    assert.equal(queries.length, 1);
    const reloaded = store.load(workbook.id);
    assert.equal(reloaded.linkedTable(table.id).rows[0][0], 42);
    assert.equal(reloaded.sheet('Sheet1').cells.A2.value, 42);
  });

  it('rejects refresh intervals below 30 seconds', () => {
    assert.equal(MIN_REFRESH_INTERVAL_MS, 30_000);
    assert.throws(() => validateRefreshInterval(29_999), /at least 30000/);
    assert.throws(() => validateRefreshInterval(0), /positive/);
    assert.throws(() => validateRefreshInterval('abc'), /positive/);
    assert.equal(validateRefreshInterval(30_000), 30_000);
    assert.equal(DEFAULT_REFRESH_INTERVAL_MS, 60_000);
  });

  it('updates only the cells whose value changed', async () => {
    const { workbook, table } = makeWorkbook('diff workbook');
    queries.length = 0;
    queries.result = { columns: [{ name: 'n', type: 'number' }], rows: [[1]] };

    const first = await scheduler.refreshLinkedTable(workbook.id, table.id);
    assert.deepEqual(first.changed, []);
    assert.deepEqual(first.removed, []);

    queries.result = { columns: [{ name: 'n', type: 'number' }], rows: [[7]] };
    const second = await scheduler.refreshLinkedTable(workbook.id, table.id);
    assert.deepEqual(second.changed, ['A2']);
    assert.deepEqual(second.removed, []);
    assert.equal(store.load(workbook.id).sheet('Sheet1').cells.A2.value, 7);
  });

  it('removes cells that disappear when the result shrinks', async () => {
    const { workbook, table } = makeWorkbook('shrink workbook');
    queries.length = 0;
    queries.result = { columns: [{ name: 'n', type: 'number' }], rows: [[1], [2]] };
    await scheduler.refreshLinkedTable(workbook.id, table.id);
    assert.equal(store.load(workbook.id).sheet('Sheet1').cells.A3.value, 2);

    queries.result = { columns: [{ name: 'n', type: 'number' }], rows: [[1]] };
    const result = await scheduler.refreshLinkedTable(workbook.id, table.id);
    assert.deepEqual(result.removed, ['A3']);
    assert.equal(store.load(workbook.id).sheet('Sheet1').cells.A3, undefined);
  });

  it('keeps the schedule when a query fails and logs the error', async () => {
    const { workbook, table } = makeWorkbook('failing workbook');
    queries.length = 0;
    queries.result = () => { throw new Error('boom'); };

    scheduler.schedule({
      workbookId: workbook.id,
      tableId: table.id,
      refreshIntervalMs: 60_000,
    });

    await assert.rejects(() => scheduler.runScheduled(workbook.id, table.id), /boom/);

    const schedule = scheduler.get(workbook.id, table.id);
    assert.ok(schedule, 'schedule must survive a failed refresh');
    assert.equal(schedule.enabled, true);
    assert.equal(schedule.refreshIntervalMs, 60_000);
    assert.match(schedule.lastError, /boom/);
    assert.ok(logger.errors.some((message) => message.includes('boom')));
    assert.equal(timers.count(), 1, 'the timer must still be armed');

    // The next tick still runs (the scheduler did not crash).
    queries.result = { columns: [{ name: 'n', type: 'number' }], rows: [[5]] };
    await timers.fireAll();
    assert.equal(store.load(workbook.id).linkedTable(table.id).rows[0][0], 5);
  });

  it('refreshes multiple tables independently', async () => {
    const a = makeWorkbook('workbook a');
    const b = makeWorkbook('workbook b');
    queries.length = 0;
    queries.result = (sql) => (sql.includes('two')
      ? { columns: [{ name: 'n', type: 'number' }], rows: [[2]] }
      : { columns: [{ name: 'n', type: 'number' }], rows: [[1]] });

    const wbA = store.load(a.workbook.id);
    wbA.linkedTable(a.table.id).query = 'SELECT 1 AS n';
    store.save(wbA);
    const wbB = store.load(b.workbook.id);
    wbB.linkedTable(b.table.id).query = 'SELECT two AS n';
    store.save(wbB);

    scheduler.schedule({ workbookId: a.workbook.id, tableId: a.table.id, refreshIntervalMs: 60_000 });
    scheduler.schedule({ workbookId: b.workbook.id, tableId: b.table.id, refreshIntervalMs: 30_000 });

    assert.equal(timers.count(), 2);
    const delays = [...timers.intervals.values()].map((entry) => entry.delay).sort((x, y) => x - y);
    assert.deepEqual(delays, [30_000, 60_000]);

    await timers.fireAll();

    assert.equal(store.load(a.workbook.id).linkedTable(a.table.id).rows[0][0], 1);
    assert.equal(store.load(b.workbook.id).linkedTable(b.table.id).rows[0][0], 2);
  });

  it('persists schedules across a restart', async () => {
    const { workbook, table } = makeWorkbook('restart workbook');
    scheduler.schedule({
      workbookId: workbook.id,
      tableId: table.id,
      refreshIntervalMs: 45_000,
    });

    const raw = JSON.parse(readFileSync(join(tmpDir, `schedules-${counter}.json`), 'utf8'));
    assert.equal(raw.schedules.length, scheduler.list().length);

    // A fresh scheduler instance reads the persisted schedules back.
    const restartedTimers = fakeTimers();
    const restarted = new RefreshScheduler({
      store,
      logger,
      timers: restartedTimers,
      schedulesPath: join(tmpDir, `schedules-${counter}.json`),
      runQuery: async () => ({ columns: [{ name: 'n', type: 'number' }], rows: [[9]] }),
    });
    restarted.start();
    const restored = restarted.get(workbook.id, table.id);
    assert.ok(restored, 'the schedule must survive a restart');
    assert.equal(restored.refreshIntervalMs, 45_000);
    assert.equal(restored.enabled, true);
    assert.equal(restartedTimers.count(), 1);
    assert.equal([...restartedTimers.intervals.values()][0].delay, 45_000);

    await restartedTimers.fireAll();
    assert.equal(store.load(workbook.id).linkedTable(table.id).rows[0][0], 9);
    restarted.stop();
  });

  it('stops the timers and removes a schedule', async () => {
    const { workbook, table } = makeWorkbook('stop workbook');
    scheduler.schedule({ workbookId: workbook.id, tableId: table.id, refreshIntervalMs: 60_000 });
    assert.ok(scheduler.get(workbook.id, table.id));
    assert.equal(scheduler.unschedule(workbook.id, table.id), true);
    assert.equal(scheduler.get(workbook.id, table.id), null);
    assert.equal(scheduler.unschedule(workbook.id, table.id), false);
  });
});

describe('refresh API (US00113)', () => {
  let store;
  let timers;
  let logger;
  let queries;
  let scheduler;
  let router;
  let server;
  let baseUrl;
  let workbook;
  let table;

  async function call(method, path, body) {
    const options = { method, headers: { 'content-type': 'application/json' } };
    if (body) options.body = JSON.stringify(body);
    const response = await fetch(new URL(path, baseUrl), options);
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = text; }
    return { statusCode: response.status, body: data };
  }

  before(async () => {
    store = new WorkbookStore({ dir: join(tmpDir, 'api-workbooks') });
    timers = fakeTimers();
    logger = silentLogger();
    queries = [];
    scheduler = new RefreshScheduler({
      store,
      logger,
      timers,
      schedulesPath: join(tmpDir, 'api-schedules.json'),
      runQuery: async (connection, sql) => {
        queries.push(sql);
        return queries.result ?? { columns: [{ name: 'n', type: 'number' }], rows: [[1]] };
      },
    });
    workbook = store.create('API workbook');
    table = workbook.createLinkedTable({
      connectionId: 'conn-api',
      query: 'SELECT 1 AS n',
      targetCell: 'A1',
      sheetId: 'Sheet1',
      columns: [{ name: 'n', type: 'number' }],
      rows: [[1]],
    });
    store.save(workbook);

    router = new Router();
    registerRefreshRoutes(router, { store, scheduler });
    server = createHttpServer(router.listener());
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('refreshes a linked table immediately through the API', async () => {
    queries.length = 0;
    queries.result = { columns: [{ name: 'n', type: 'number' }], rows: [[11]] };
    const res = await call('POST', `/api/workbooks/${workbook.id}/linked-tables/${table.id}/refresh`);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.table.rows[0][0], 11);
    assert.deepEqual(res.body.changed, ['A2']);
    assert.equal(queries.length, 1);
    assert.equal(store.load(workbook.id).sheet('Sheet1').cells.A2.value, 11);
  });

  it('returns 404 for an unknown workbook or table', async () => {
    const noWorkbook = await call('POST', '/api/workbooks/nope/linked-tables/abc/refresh');
    assert.equal(noWorkbook.statusCode, 404);
    const noTable = await call('POST', `/api/workbooks/${workbook.id}/linked-tables/nope/refresh`);
    assert.equal(noTable.statusCode, 404);
  });

  it('configures a schedule through the API and rejects too short intervals', async () => {
    const ok = await call('POST', `/api/workbooks/${workbook.id}/linked-tables/${table.id}/schedule`, {
      refreshIntervalMs: 60_000,
    });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.schedule.refreshIntervalMs, 60_000);
    assert.equal(ok.body.schedule.enabled, true);

    const tooShort = await call('POST', `/api/workbooks/${workbook.id}/linked-tables/${table.id}/schedule`, {
      refreshIntervalMs: 1_000,
    });
    assert.equal(tooShort.statusCode, 400);
    assert.match(tooShort.body.message, /at least 30000/);

    const list = await call('GET', `/api/workbooks/${workbook.id}/linked-tables/schedules`);
    assert.equal(list.statusCode, 200);
    assert.equal(list.body.schedules.length, 1);

    const removed = await call('DELETE', `/api/workbooks/${workbook.id}/linked-tables/${table.id}/schedule`);
    assert.equal(removed.statusCode, 200);
    assert.equal(removed.body.removed, true);
  });

  it('exposes the handlers and the scheduler', () => {
    const handlers = createRefreshHandlers({ store, scheduler });
    assert.equal(typeof handlers.refreshHandler, 'function');
    assert.equal(typeof handlers.scheduleHandler, 'function');
    assert.equal(typeof handlers.unscheduleHandler, 'function');
    assert.equal(typeof handlers.listSchedulesHandler, 'function');
    assert.equal(handlers.scheduler, scheduler);
  });
});
