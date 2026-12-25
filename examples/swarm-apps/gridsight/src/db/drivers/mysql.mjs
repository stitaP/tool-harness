// GridSight MySQL driver stub (US0017).
// Implements the driver interface connect / listTables / query / close over a
// minimal MySQL client protocol v10 implementation written with node:net:
// handshake v10, mysql_native_password authentication and COM_QUERY with
// text-protocol resultset parsing. No external MySQL server is required for
// tests — the tests run a fake TCP server that speaks the same protocol.
//
// Reference: MySQL Internals — "MySQL Client/Server Protocol" (packet
// framing, handshake v10, HandshakeResponse41, COM_QUERY, resultset).

import { Socket } from 'node:net';
import { createHash } from 'node:crypto';

// Capability flags used by this client.
const CLIENT_LONG_PASSWORD = 0x00000001;
const CLIENT_CONNECT_WITH_DB = 0x00000008;
const CLIENT_PROTOCOL_41 = 0x00000200;
const CLIENT_SECURE_CONNECTION = 0x00008000;
const CLIENT_PLUGIN_AUTH = 0x00080000;
const CLIENT_CAPABILITIES =
  CLIENT_LONG_PASSWORD | CLIENT_CONNECT_WITH_DB | CLIENT_PROTOCOL_41 |
  CLIENT_SECURE_CONNECTION | CLIENT_PLUGIN_AUTH;

const COM_QUIT = 0x01;
const COM_QUERY = 0x03;

const UTF8MB4_GENERAL_CI = 45;

/** mysql_native_password token: SHA1(pwd) XOR SHA1(salt + SHA1(SHA1(pwd))). */
export function nativePasswordToken(password, salt) {
  if (!password) return Buffer.alloc(0);
  const sha1 = (data) => createHash('sha1').update(data).digest();
  const stage1 = sha1(Buffer.from(password, 'utf8'));
  const stage2 = sha1(stage1);
  const stage3 = sha1(Buffer.concat([salt, stage2]));
  const token = Buffer.alloc(stage1.length);
  for (let i = 0; i < stage1.length; i++) token[i] = stage1[i] ^ stage3[i];
  return token;
}

/** Read a length-encoded integer; returns [value, bytesRead]. */
function readLenEncInt(buf, offset) {
  const first = buf[offset];
  if (first < 0xfb) return [first, 1];
  if (first === 0xfc) return [buf.readUInt16LE(offset + 1), 3];
  if (first === 0xfd) return [buf.readUIntLE(offset + 1, 3), 4];
  if (first === 0xfe) return [Number(buf.readBigUInt64LE(offset + 1)), 9];
  throw new Error('invalid length-encoded integer (0xfb NULL is not valid here)');
}

/** Write a length-encoded integer. */
function writeLenEncInt(value) {
  if (value < 0xfb) return Buffer.from([value]);
  if (value < 0x10000) {
    const b = Buffer.alloc(3);
    b[0] = 0xfc;
    b.writeUInt16LE(value, 1);
    return b;
  }
  if (value < 0x1000000) {
    const b = Buffer.alloc(4);
    b[0] = 0xfd;
    b.writeUIntLE(value, 1, 3);
    return b;
  }
  const b = Buffer.alloc(9);
  b[0] = 0xfe;
  b.writeBigUInt64LE(BigInt(value), 1);
  return b;
}

/** Write a length-encoded string. */
function writeLenEncStr(str) {
  const data = Buffer.from(str, 'utf8');
  return Buffer.concat([writeLenEncInt(data.length), data]);
}

/** Read a length-encoded string; returns [string|null, bytesRead]. */
function readLenEncStr(buf, offset) {
  if (buf[offset] === 0xfb) return [null, 1];
  const [len, lenBytes] = readLenEncInt(buf, offset);
  const start = offset + lenBytes;
  return [buf.toString('utf8', start, start + len), lenBytes + len];
}

/** Read a null-terminated string; returns [string, bytesRead]. */
function readNullStr(buf, offset) {
  const end = buf.indexOf(0x00, offset);
  if (end === -1) throw new Error('unterminated string in packet');
  return [buf.toString('utf8', offset, end), end - offset + 1];
}

/**
 * Connect to a MySQL server speaking protocol v10.
 * Performs the handshake and mysql_native_password authentication.
 * @param {{host?: string, port?: number, user?: string, password?: string, database?: string}} options
 * @returns {Promise<object>} a connected client with listTables/query/close
 */
export async function connect(options = {}) {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 3306;
  const user = options.user ?? 'root';
  const password = options.password ?? '';
  const database = options.database ?? '';

  const socket = new Socket();
  const client = {
    socket,
    host,
    port,
    user,
    database,
    sequence: 0,
    buffer: Buffer.alloc(0),
    waiters: [],
    pending: [],
    closed: false,
    serverVersion: '',
    listTables: () => listTables(client),
    query: (sql) => query(client, sql),
    close: () => close(client),
  };

  socket.on('data', (chunk) => {
    client.buffer = Buffer.concat([client.buffer, chunk]);
    // Resolve as many complete packets as are buffered.
    for (;;) {
      if (client.buffer.length < 4) return;
      const len = client.buffer.readUIntLE(0, 3);
      if (client.buffer.length < 4 + len) return;
      const seq = client.buffer[3];
      const payload = client.buffer.subarray(4, 4 + len);
      client.buffer = client.buffer.subarray(4 + len);
       const waiter = client.waiters.shift();
       if (waiter) waiter({ seq, payload });
       else client.pending.push({ seq, payload });
    }
  });
  socket.on('error', (err) => {
    for (const waiter of client.waiters.splice(0)) waiter({ error: err });
  });
  socket.on('close', () => {
    client.closed = true;
    for (const waiter of client.waiters.splice(0)) {
      waiter({ error: new Error('connection closed by server') });
    }
  });

  await new Promise((resolvePromise, rejectPromise) => {
    socket.once('error', rejectPromise);
    socket.connect(port, host, resolvePromise);
  });

  const nextPacket = () => {
    const ready = client.pending.shift();
    if (ready) return Promise.resolve(ready);
    return new Promise((resolvePromise, rejectPromise) => {
      client.waiters.push((pkt) => (pkt.error ? rejectPromise(pkt.error) : resolvePromise(pkt)));
    });
  };

  const sendPacket = (payload, seq) => {
    const header = Buffer.alloc(4);
    header.writeUIntLE(payload.length, 0, 3);
    header[3] = seq;
    socket.write(Buffer.concat([header, payload]));
  };

  // --- Phase 1: server handshake v10 ---
  const handshake = await nextPacket();
  client.sequence = handshake.seq + 1;
  const p = handshake.payload;
  let off = 0;
  const protocolVersion = p[off++];
  if (protocolVersion !== 0x0a) {
    throw new Error(`unsupported MySQL protocol version ${protocolVersion} (expected 10)`);
  }
  const [serverVersion, svBytes] = readNullStr(p, off);
  off += svBytes;
  client.serverVersion = serverVersion;
  off += 4; // connection id
  const saltPart1 = p.subarray(off, off + 8);
  off += 8;
  off += 1; // filler
  off += 2; // capability flags (lower)
  off += 1; // character set
  off += 2; // status flags
  off += 2; // capability flags (upper)
  const authPluginDataLen = p[off++];
  off += 10; // reserved
  const saltPart2Len = Math.max(13, authPluginDataLen - 8);
  const saltPart2 = p.subarray(off, off + saltPart2Len - 1); // trailing NUL
  off += saltPart2Len;
  let authPluginName = 'mysql_native_password';
  if (off < p.length) {
    const [name, nameBytes] = readNullStr(p, off);
    if (name) authPluginName = name;
    off += nameBytes;
  }
  const salt = Buffer.concat([saltPart1, saltPart2]);
  if (authPluginName !== 'mysql_native_password') {
    throw new Error(`unsupported auth plugin ${authPluginName}`);
  }

  // --- Phase 2: HandshakeResponse41 with mysql_native_password ---
  const token = nativePasswordToken(password, salt);
  const response = Buffer.alloc(4 + 4 + 1 + 23);
  response.writeUInt32LE(CLIENT_CAPABILITIES, 0);
  response.writeUInt32LE(16 * 1024 * 1024, 4); // max packet size
  response[8] = UTF8MB4_GENERAL_CI;
  const parts = [
    response,
    Buffer.from(user, 'utf8'),
    Buffer.from([0x00]),
    Buffer.from([token.length]),
    token,
  ];
  if (database) {
    parts.push(Buffer.from(database, 'utf8'), Buffer.from([0x00]));
  }
  parts.push(Buffer.from('mysql_native_password', 'utf8'), Buffer.from([0x00]));
  sendPacket(Buffer.concat(parts), client.sequence++);

  // --- Phase 3: auth result (OK or ERR) ---
  const authResult = await nextPacket();
  client.sequence = authResult.seq + 1;
  const status = authResult.payload[0];
  if (status === 0xff) {
    const code = authResult.payload.readUInt16LE(1);
    const [msg] = readLenEncStr(authResult.payload, 3 + (authResult.payload[3] === '#' ? 5 : 0));
    throw new Error(`MySQL authentication failed (error ${code}): ${msg}`);
  }
  if (status !== 0x00) {
    throw new Error(`unexpected auth response packet (0x${status.toString(16)})`);
  }

  client.sendPacket = sendPacket;
  client.nextPacket = nextPacket;
  return client;
}

/** Parse a text-protocol resultset payload stream into {columns, rows}. */
function parseResultset(packets) {
  const first = packets[0];
  const [columnCount] = readLenEncInt(first, 0);
  const columns = [];
  for (let i = 1; i <= columnCount; i++) {
    const def = packets[i];
    let off = 0;
    let n;
    let s;
    [s, n] = readLenEncStr(def, off); off += n; // catalog
    [s, n] = readLenEncStr(def, off); off += n; // schema
    [s, n] = readLenEncStr(def, off); off += n; // table
    [s, n] = readLenEncStr(def, off); off += n; // org_table
    [s, n] = readLenEncStr(def, off); off += n; // org_name
    const [name, nameBytes] = readLenEncStr(def, off); off += nameBytes; // name
    columns.push(name);
  }
  // After column definitions: EOF packet, then rows, then EOF.
  let rowStart = columnCount + 1;
  if (packets[rowStart]?.[0] === 0xfe) rowStart++;
  const rows = [];
  for (let i = rowStart; i < packets.length; i++) {
    const pkt = packets[i];
    if (pkt[0] === 0xfe && pkt.length < 9) break; // terminating EOF
    const row = {};
    let off = 0;
    for (const col of columns) {
      const [value, bytes] = readLenEncStr(pkt, off);
      off += bytes;
      row[col] = value;
    }
    rows.push(row);
  }
  return { columns, rows };
}

/**
 * Run a SQL query via COM_QUERY and return {columns, rows}.
 * @param {object} client client returned by connect()
 * @param {string} sql
 */
export async function query(client, sql) {
  if (client.closed) throw new Error('connection is closed');
  const payload = Buffer.concat([Buffer.from([COM_QUERY]), Buffer.from(sql, 'utf8')]);
  client.sendPacket(payload, 0);
  // Read packets until the resultset terminates (EOF after rows) or OK/ERR.
  const packets = [];
  let defsRemaining = 0;
  let phase = 'count'; // count -> defs -> eof -> rows
  for (;;) {
    const pkt = await client.nextPacket();
    client.sequence = pkt.seq + 1;
    if (pkt.payload[0] === 0xff) {
      const code = pkt.payload.readUInt16LE(1);
      throw new Error(`MySQL query error ${code}: ${pkt.payload.toString('utf8', 3)}`);
    }
    if (packets.length === 0 && pkt.payload[0] === 0x00) {
      // OK packet instead of a resultset (e.g. INSERT/UPDATE).
      const [affected] = readLenEncInt(pkt.payload, 1);
      return { columns: [], rows: [], affectedRows: affected };
    }
    packets.push(pkt.payload);
    if (phase === 'count') {
      defsRemaining = readLenEncInt(pkt.payload, 0)[0];
      phase = 'defs';
    } else if (phase === 'defs') {
      if (--defsRemaining === 0) phase = 'eof';
    } else if (phase === 'eof') {
      phase = 'rows'; // EOF after column definitions
    } else if (pkt.payload[0] === 0xfe && pkt.payload.length < 9) {
      break; // terminating EOF after rows
    }
  }
  return parseResultset(packets);
}

/**
 * List tables in the connected database (SHOW TABLES).
 * @param {object} client client returned by connect()
 * @returns {Promise<string[]>}
 */
export async function listTables(client) {
  const result = await query(client, 'SHOW TABLES');
  return result.rows.map((row) => Object.values(row)[0]);
}

/**
 * Close the connection: send COM_QUIT and destroy the socket.
 * @param {object} client client returned by connect()
 */
export async function close(client) {
  if (client.closed) return;
  try {
    client.sendPacket(Buffer.from([COM_QUIT]), 0);
  } catch {
    // socket may already be gone; ignore
  }
  client.closed = true;
  client.socket.destroy();
}
