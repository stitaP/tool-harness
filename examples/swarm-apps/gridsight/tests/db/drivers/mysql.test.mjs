// Tests for the MySQL protocol v10 driver stub (US0017).
// A fake TCP server written here speaks handshake v10, verifies the
// mysql_native_password token and answers COM_QUERY with a mock resultset,
// so no real MySQL server is needed.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { connect, listTables, query, close, nativePasswordToken } from '../../../src/db/drivers/mysql.mjs';

const USER = 'gridsight';
const PASSWORD = 's3cret-pass';
const DATABASE = 'gridsight_test';
const SALT = Buffer.from('0123456789abcdefghij'); // 20-byte auth salt

function sha1(data) {
  return createHash('sha1').update(data).digest();
}

// --- packet helpers (server side) ---
function packet(payload, seq) {
  const header = Buffer.alloc(4);
  header.writeUIntLE(payload.length, 0, 3);
  header[3] = seq;
  return Buffer.concat([header, payload]);
}

function lenEncInt(value) {
  if (value < 0xfb) return Buffer.from([value]);
  const b = Buffer.alloc(3);
  b[0] = 0xfc;
  b.writeUInt16LE(value, 1);
  return b;
}

function lenEncStr(str) {
  const data = Buffer.from(str, 'utf8');
  return Buffer.concat([lenEncInt(data.length), data]);
}

function nullStr(str) {
  return Buffer.concat([Buffer.from(str, 'utf8'), Buffer.from([0x00])]);
}

/** Build a handshake v10 packet payload. */
function handshakeV10() {
  const parts = [
    Buffer.from([0x0a]), // protocol version 10
    nullStr('8.0.36-fake-mysql'),
    (() => { const b = Buffer.alloc(4); b.writeUInt32LE(42); return b; })(), // connection id
    SALT.subarray(0, 8), // auth-plugin-data-part-1
    Buffer.from([0x00]),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(0xffff); return b; })(), // capability lower
    Buffer.from([45]), // charset utf8mb4_general_ci
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(0x0002); return b; })(), // status
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(0x8000 | 0x0200); return b; })(), // capability upper
    Buffer.from([21]), // auth plugin data length
    Buffer.alloc(10), // reserved
    SALT.subarray(8, 20), // auth-plugin-data-part-2 (12 bytes)
    Buffer.from([0x00]),
    nullStr('mysql_native_password'),
  ];
  return Buffer.concat(parts);
}

function okPacket() {
  return Buffer.from([0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00]);
}

function errPacket(code, message) {
  const msg = Buffer.from(message, 'utf8');
  return Buffer.concat([Buffer.from([0xff]), (() => { const b = Buffer.alloc(2); b.writeUInt16LE(code); return b; })(), Buffer.from('#HY000'), msg]);
}

function eofPacket() {
  return Buffer.from([0xfe, 0x00, 0x00, 0x02, 0x00]);
}

function columnDef(name) {
  return Buffer.concat([
    lenEncStr('def'), lenEncStr(''), lenEncStr(''), lenEncStr(''),
    lenEncStr(''), lenEncStr(name),
    Buffer.from([0x0c]), // length of fixed fields
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(45); return b; })(), // charset
    (() => { const b = Buffer.alloc(4); b.writeUInt32LE(1024); return b; })(), // column length
    Buffer.from([0x03]), // type LONG
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(0); return b; })(), // flags
    Buffer.from([0x00]), // decimals
    Buffer.alloc(2),
  ]);
}

function textRow(values) {
  return Buffer.concat(values.map((v) => (v === null ? Buffer.from([0xfb]) : lenEncStr(String(v)))));
}

/** Resultset for a query: one column per name, rows as arrays of values. */
function resultset(columns, rows) {
  const pkts = [Buffer.concat([lenEncInt(columns.length)])];
  for (const c of columns) pkts.push(columnDef(c));
  pkts.push(eofPacket());
  for (const r of rows) pkts.push(textRow(r));
  pkts.push(eofPacket());
  return pkts;
}

/**
 * Start a fake MySQL server. `handler` receives (queryText) and returns an
 * array of payload buffers to send back (already framed by the server).
 */
async function startFakeServer(handler) {
  const state = { queries: [], server: null, port: 0, sockets: new Set(), auth: null };
  state.server = createServer((socket) => {
    state.sockets.add(socket);
    socket.on('close', () => state.sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    let seq = 0;
    socket.write(packet(handshakeV10(), seq++));
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length < 4) return;
        const len = buffer.readUIntLE(0, 3);
        if (buffer.length < 4 + len) return;
        const payload = buffer.subarray(4, 4 + len);
        buffer = buffer.subarray(4 + len);
        const command = payload[0];
        if (seq === 1) {
          // HandshakeResponse41: verify mysql_native_password token.
          let off = 4 + 4 + 1 + 23;
          const userEnd = payload.indexOf(0x00, off);
          const user = payload.toString('utf8', off, userEnd);
          off = userEnd + 1;
          const tokenLen = payload[off++];
          const token = payload.subarray(off, off + tokenLen);
          const expected = nativePasswordToken(PASSWORD, SALT);
          const tokenOk = token.equals(expected);
          state.auth = { user, tokenOk };
          if (tokenOk) {
            socket.write(packet(okPacket(), seq++));
          } else {
            socket.write(packet(errPacket(1045, `Access denied for user '${user}'`), seq++));
          }
        } else if (command === 0x03) {
          // COM_QUERY
          const sql = payload.toString('utf8', 1);
          state.queries.push(sql);
          const responses = handler(sql) ?? resultset(['1'], [['1']]);
          for (const p of responses) socket.write(packet(p, seq++));
        } else if (command === 0x01) {
          // COM_QUIT
          socket.end();
        } else {
          socket.write(packet(errPacket(1047, 'unsupported command'), seq++));
        }
      }
    });
  });
  await new Promise((resolve) => state.server.listen(0, '127.0.0.1', resolve));
  state.port = state.server.address().port;
  return state;
}

async function stopFakeServer(state) {
  for (const s of state.sockets) s.destroy();
  await new Promise((resolve) => state.server.close(resolve));
}

describe('mysql driver stub (protocol v10)', () => {
  let server;
  let client;

  before(async () => {
    server = await startFakeServer((sql) => {
      if (/^show tables/i.test(sql)) {
        return resultset(['Tables_in_' + DATABASE], [['workbooks'], ['sheets'], ['cells']]);
      }
      if (/^select 1/i.test(sql)) {
        return resultset(['1'], [['1']]);
      }
      return resultset(['ok'], [['ok']]);
    });
    client = await connect({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
    });
  });

  after(async () => {
    await close(client);
    await stopFakeServer(server);
  });

  test('connect receives handshake v10 from the server', () => {
    assert.equal(client.serverVersion, '8.0.36-fake-mysql');
    assert.ok(client.socket.remotePort > 0, 'TCP connection established');
  });

  test('auth succeeds with mysql_native_password', () => {
    // The fake server verified the token during the handshake and replied OK.
    assert.deepEqual(server.auth, { user: USER, tokenOk: true });
    assert.equal(client.closed, false);
  });

  test("query 'SELECT 1' returns a row", async () => {
    const result = await query(client, 'SELECT 1');
    assert.deepEqual(result.columns, ['1']);
    assert.deepEqual(result.rows, [{ '1': '1' }]);
  });

  test('listTables returns table names from SHOW TABLES', async () => {
    const tables = await listTables(client);
    assert.deepEqual(tables, ['workbooks', 'sheets', 'cells']);
    assert.ok(server.queries.some((q) => /^show tables/i.test(q)));
  });

  test('close terminates the connection', async () => {
    const c2 = await connect({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
    });
    await close(c2);
    assert.equal(c2.closed, true);
    assert.ok(c2.socket.destroyed, 'socket destroyed after close');
    // close is idempotent
    await close(c2);
  });

  test('connect rejects a wrong password', async () => {
    await assert.rejects(
      connect({ host: '127.0.0.1', port: server.port, user: USER, password: 'wrong', database: DATABASE }),
      /authentication failed|connection closed/i,
    );
  });

  test('nativePasswordToken matches the documented algorithm', () => {
    const salt = Buffer.from('abcdefghijklmnopqrst');
    const token = nativePasswordToken('secret', salt);
    const stage1 = sha1(Buffer.from('secret'));
    const stage2 = sha1(stage1);
    const stage3 = sha1(Buffer.concat([salt, stage2]));
    const expected = Buffer.alloc(20);
    for (let i = 0; i < 20; i++) expected[i] = stage1[i] ^ stage3[i];
    assert.ok(token.equals(expected));
    assert.equal(nativePasswordToken('', salt).length, 0);
  });
});
