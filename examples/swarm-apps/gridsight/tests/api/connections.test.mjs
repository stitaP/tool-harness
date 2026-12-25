import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer as createNetServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmpDir = mkdtempSync(join(tmpdir(), 'gridsight-us0018-'));
process.env.GRIDSIGHT_DB_PATH = join(tmpDir, 'test.db');

const { createServer } = await import('../../server.mjs');
const { registerConnectionRoutes } = await import('../../src/api/connections.mjs');
const { getDriver, listDrivers } = await import('../../src/db/drivers/index.mjs');
const { PostgresStub } = await import('../../src/db/postgres-stub.mjs');
const { connect: mysqlConnect, query: mysqlQuery, close: mysqlClose } = await import('../../src/db/drivers/mysql.mjs');

function mysqlPacket(payload, seq) {
  const header = Buffer.alloc(4);
  header.writeUIntLE(payload.length, 0, 3);
  header[3] = seq;
  return Buffer.concat([header, payload]);
}
function lenEncStr(str) {
  const d = Buffer.from(str, 'utf8');
  return Buffer.concat([Buffer.from([d.length]), d]);
}
function columnDef(name) {
  return Buffer.concat([
    lenEncStr('def'), lenEncStr(''), lenEncStr(''), lenEncStr(''),
    lenEncStr(name), lenEncStr(name), Buffer.from([0x0c, 0x2d, 0x00]),
    Buffer.alloc(4), Buffer.from([0xfd]), Buffer.alloc(2), Buffer.from([0x00, 0x00, 0x00]),
  ]);
}
function startFakeMysql() {
  const srv = createNetServer((sock) => {
    const salt = Buffer.from('0123456789abcdefghij');
    const hs = Buffer.concat([
      Buffer.from([0x0a]), Buffer.from('8.0.36-fake\0'),
      Buffer.alloc(4), salt.subarray(0, 8), Buffer.from([0x00]),
      Buffer.from([0xff, 0xff, 45, 0x02, 0x00, 0x00, 0x82, 21]),
      Buffer.alloc(10), salt.subarray(8, 20), Buffer.from([0x00]),
      Buffer.from('mysql_native_password\0'),
    ]);
    sock.write(mysqlPacket(hs, 0));
    let authed = false;
    sock.on('data', (chunk) => {
      if (!authed) {
        authed = true;
        sock.write(mysqlPacket(Buffer.from([0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00]), chunk[3] + 1));
        return;
      }
      const cmd = chunk[4];
      if (cmd === 0x01) { sock.end(); return; }
      const seq = chunk[3] + 1;
      const eof = Buffer.from([0xfe, 0x00, 0x00, 0x02, 0x00]);
      sock.write(Buffer.concat([
        mysqlPacket(Buffer.from([0x02]), seq),
        mysqlPacket(columnDef('p'), seq + 1),
        mysqlPacket(columnDef('q'), seq + 2),
        mysqlPacket(eof, seq + 3),
        mysqlPacket(Buffer.concat([lenEncStr('1'), lenEncStr('2')]), seq + 4),
        mysqlPacket(eof, seq + 5),
      ]));
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

let server, baseUrl, fakeMysql, fakeRest, csvDir;

async function request(method, path, body = null) {
  const opts = { method, headers: { 'content-type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(new URL(path, baseUrl), opts);
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = text; }
  return { status: res.status, data };
}

describe('connections API (US0018)', () => {
  before(async () => {
    assert.equal(typeof registerConnectionRoutes, 'function');
    server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    fakeMysql = await startFakeMysql();
    fakeRest = createHttpServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify([{ id: 1, label: 'rest-ok' }]));
    });
    await new Promise((resolve) => fakeRest.listen(0, '127.0.0.1', resolve));
    csvDir = join(tmpDir, 'csv');
    mkdirSync(csvDir, { recursive: true });
    writeFileSync(join(csvDir, 'sales.csv'), 'region,total\nnorth,100\n');
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => fakeMysql.close(resolve));
    await new Promise((resolve) => fakeRest.close(resolve));
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('GET /api/drivers lists all five drivers', async () => {
    const { status, data } = await request('GET', '/api/drivers');
    assert.equal(status, 200);
    assert.equal(data.status, 'ok');
    assert.deepEqual(data.drivers.map((d) => d.name).sort(), ['csv', 'mysql', 'postgres', 'rest', 'sqlite']);
  });

  it('creates, lists, fetches, deletes connections and validates errors', async () => {
    const bad1 = await request('POST', '/api/connections', { driver: 'sqlite', config: { filename: ':memory:' } });
    assert.equal(bad1.status, 400);
    const bad2 = await request('POST', '/api/connections', { name: 'x', driver: 'unknown', config: {} });
    assert.equal(bad2.status, 400);

    const created = await request('POST', '/api/connections', { name: 'Temp SQLite', driver: 'sqlite', config: { filename: ':memory:' } });
    assert.equal(created.status, 201);
    const id = created.data.connection.id;

    const list = await request('GET', '/api/connections');
    assert.equal(list.status, 200);
    assert.ok(list.data.connections.some((c) => c.id === id));

    const getOne = await request('GET', `/api/connections/${id}`);
    assert.equal(getOne.status, 200);
    assert.equal(getOne.data.connection.id, id);

    const del = await request('DELETE', `/api/connections/${id}`);
    assert.equal(del.status, 200);
    assert.equal((await request('GET', `/api/connections/${id}`)).status, 404);
    assert.equal((await request('DELETE', '/api/connections/missing')).status, 404);
  });

  it('executes queries across SQLite, PostgresStub, MySQL, REST, and CSV drivers', async () => {
    const sq = await request('POST', '/api/connections', { name: 'SQLite', driver: 'sqlite', config: { filename: ':memory:' } });
    const sqRes = await request('POST', `/api/connections/${sq.data.connection.id}/query`, { sql: 'SELECT ? as val', params: [42] });
    assert.equal(sqRes.status, 200);
    assert.deepEqual(sqRes.data.columns, ['val']);
    assert.deepEqual(sqRes.data.rows[0], [42]);

    const pg = await request('POST', '/api/connections', { name: 'PG', driver: 'postgres', config: { host: 'localhost', port: 5432, database: 'test', username: 'test' } });
    const pgRes = await request('POST', `/api/connections/${pg.data.connection.id}/query`, { sql: 'SELECT 1 as x, 2 as y' });
    assert.equal(pgRes.status, 200);
    assert.deepEqual(pgRes.data.columns, ['x', 'y']);
    assert.deepEqual(pgRes.data.rows[0], [1, 2]);

    const my = await request('POST', '/api/connections', {
      name: 'MySQL', driver: 'mysql',
      config: { host: '127.0.0.1', port: fakeMysql.address().port, database: 'test', user: 'root', password: '' },
    });
    const myRes = await request('POST', `/api/connections/${my.data.connection.id}/query`, { sql: 'SELECT 1 as p, 2 as q' });
    assert.equal(myRes.status, 200);
    assert.deepEqual(myRes.data.columns, ['p', 'q']);
    assert.deepEqual(myRes.data.rows[0], ['1', '2']);

    const rest = await request('POST', '/api/connections', { name: 'REST', driver: 'rest', config: { baseUrl: `http://127.0.0.1:${fakeRest.address().port}` } });
    const restRes = await request('POST', `/api/connections/${rest.data.connection.id}/query`, { sql: '/data' });
    assert.equal(restRes.status, 200);
    assert.deepEqual(restRes.data.columns, ['id', 'label']);

    const csv = await request('POST', '/api/connections', { name: 'CSV', driver: 'csv', config: { folderPath: csvDir } });
    const csvRes = await request('POST', `/api/connections/${csv.data.connection.id}/query`, { sql: 'sales' });
    assert.equal(csvRes.status, 200);
    assert.deepEqual(csvRes.data.rows[0], ['north', '100']);

    assert.equal((await request('POST', '/api/connections/missing/query', { sql: 'SELECT 1' })).status, 404);
    assert.equal((await request('POST', `/api/connections/${sq.data.connection.id}/query`, { sql: 'INVALID SQL' })).status, 400);
  });

  it('driver registry and stubs expose connect, listTables, query, close', async () => {
    assert.deepEqual(listDrivers().map((d) => d.name).sort(), ['csv', 'mysql', 'postgres', 'rest', 'sqlite']);
    for (const kind of ['sqlite', 'postgres', 'mysql', 'rest', 'csv']) {
      const d = getDriver(kind);
      assert.equal(typeof d.connect, 'function');
      assert.equal(typeof d.listTables, 'function');
      assert.equal(typeof d.query, 'function');
      assert.equal(typeof d.close, 'function');
    }
    const stub = new PostgresStub();
    await stub.connect({});
    const tables = await stub.listTables();
    assert.ok(tables.includes('users'));
    await stub.close();
    const mc = await mysqlConnect({ host: '127.0.0.1', port: fakeMysql.address().port, user: 'root' });
    const mr = await mysqlQuery(mc, 'SELECT 1 as p, 2 as q');
    assert.deepEqual(mr.columns, ['p', 'q']);
    await mysqlClose(mc);
  });
});
