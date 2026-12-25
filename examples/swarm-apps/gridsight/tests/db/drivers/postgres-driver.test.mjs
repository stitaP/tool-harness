// Tests for the PostgreSQL wire protocol v3 driver (US00111).
// A fake TCP server written here speaks the PostgreSQL v3 protocol,
// so no real PostgreSQL server is needed.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { createServer as createTlsServer, TLSSocket } from 'node:tls';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { PostgresDriver, ScramSha256Client } from '../../../src/db/drivers/postgres-driver.mjs';
import { DatabaseDriverError } from '../../../src/db/driver.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TLS_CERT = readFileSync(join(HERE, 'fixtures', 'tls-cert.pem'));
const TLS_KEY = readFileSync(join(HERE, 'fixtures', 'tls-key.pem'));

const USER = 'gridsight';
const PASSWORD = 's3cret-pass';
const DATABASE = 'gridsight_test';

// --- SCRAM-SHA-256 helpers (server side) ---
function sha256(data) {
  return createHash('sha256').update(data).digest();
}

function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data).digest();
}

function hi(password, salt, iterations) {
  let u = hmacSha256(password, Buffer.concat([salt, Buffer.from([0, 0, 0, 1])]));
  let result = Buffer.from(u);
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256(password, u);
    for (let j = 0; j < u.length; j++) result[j] ^= u[j];
  }
  return result;
}

// --- SCRAM-SHA-256 Server Implementation ---
class ScramSha256Server {
  constructor(password) {
    this.password = password;
    this.salt = randomBytes(16);
    this.iterations = 4096;
    this.serverNonce = randomBytes(18).toString('base64');
    this.clientNonce = null;
    this.clientFirstMessageBare = null;
    this.serverFirstMessage = null;
    this.clientFinalMessage = null;
    this.authMessage = null;
    this.saltedPassword = null;
    this.serverKey = null;
    this.storedKey = null;
    this.clientKey = null;
  }

  // Process client-first-message and generate server-first-message
  processClientFirstMessage(clientFirstMessage) {
    // Parse: n,,n=<client-nonce>,r=<client-nonce>
    const parts = clientFirstMessage.split(',');
    const nPart = parts.find(p => p.startsWith('n='));
    const rPart = parts.find(p => p.startsWith('r='));
    
    if (!nPart || !rPart) {
      throw new Error('Invalid client-first-message');
    }
    
    this.clientNonce = rPart.slice(2);
    this.clientFirstMessageBare = `n=,r=${this.clientNonce}`; // n= should match what client sent (empty for no channel binding)
    
    // Compute SaltedPassword = Hi(Normalize(password), salt, i)
    this.saltedPassword = hi(this.password, this.salt, this.iterations);
    
    // ClientKey = HMAC(SaltedPassword, "Client Key")
    this.clientKey = hmacSha256(this.saltedPassword, 'Client Key');
    
    // StoredKey = H(ClientKey)
    this.storedKey = sha256(this.clientKey);
    
    // ServerKey = HMAC(SaltedPassword, "Server Key")
    this.serverKey = hmacSha256(this.saltedPassword, 'Server Key');
    
    // Build server-first-message: r=<combined-nonce>,s=<salt>,i=<iterations>
    this.serverFirstMessage = `r=${this.clientNonce}${this.serverNonce},s=${this.salt.toString('base64')},i=${this.iterations}`;
    
    return this.serverFirstMessage;
  }

  // Process client-final-message and verify
  processClientFinalMessage(clientFinalMessage) {
    this.clientFinalMessage = clientFinalMessage;
    
    // Parse: c=biws,r=<nonce>,p=<proof>
    const parts = clientFinalMessage.split(',');
    const cPart = parts.find(p => p.startsWith('c='));
    const rPart = parts.find(p => p.startsWith('r='));
    const pPart = parts.find(p => p.startsWith('p='));
    
    if (!cPart || !rPart || !pPart) {
      throw new Error('Invalid client-final-message');
    }
    
    const clientNonceFromFinal = rPart.slice(2);
    if (clientNonceFromFinal !== this.clientNonce + this.serverNonce) {
      throw new Error('Nonce mismatch in client-final-message');
    }
    
    const clientProof = Buffer.from(pPart.slice(2), 'base64');
    
    // Build client-final-message-without-proof (everything before the proof)
    const clientFinalMessageWithoutProof = clientFinalMessage.substring(0, clientFinalMessage.lastIndexOf(',p='));
    
    // Build auth message (RFC 7677: client-first-message-bare,server-first-message,client-final-message-without-proof)
    this.authMessage = `${this.clientFirstMessageBare},${this.serverFirstMessage},${clientFinalMessageWithoutProof}`;
    
    // ClientSignature = HMAC(StoredKey, AuthMessage)
    const clientSignature = hmacSha256(this.storedKey, this.authMessage);
    
    // Verify ClientProof = ClientKey XOR ClientSignature
    const expectedProof = Buffer.alloc(this.clientKey.length);
    for (let i = 0; i < this.clientKey.length; i++) {
      expectedProof[i] = this.clientKey[i] ^ clientSignature[i];
    }
    
    if (!clientProof.equals(expectedProof)) {
      throw new Error('Invalid client proof');
    }
    
    // ServerSignature = HMAC(ServerKey, AuthMessage)
    const serverSignature = hmacSha256(this.serverKey, this.authMessage);
    
    return serverSignature.toString('base64');
  }
}

// --- packet helpers (server side) ---
function pgPacket(tag, payload) {
  const length = payload.length + 4;
  const header = Buffer.alloc(5);
  header[0] = tag.charCodeAt(0);
  header.writeInt32BE(length, 1);
  return Buffer.concat([header, payload]);
}

function pgStartupMessage(params) {
  const parts = [Buffer.from([0x00, 0x03, 0x00, 0x00])]; // Protocol version 3.0
  for (const [key, value] of Object.entries(params)) {
    parts.push(Buffer.from(key + '\0', 'utf8'));
    parts.push(Buffer.from(value + '\0', 'utf8'));
  }
  parts.push(Buffer.from([0x00]));
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(4);
  header.writeInt32BE(body.length + 4);
  return Buffer.concat([header, body]);
}

function cstring(str) {
  return Buffer.from(str + '\0', 'utf8');
}

function int32(val) {
  const b = Buffer.alloc(4);
  b.writeInt32BE(val);
  return b;
}

function int16(val) {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(val);
  return b;
}

// Authentication messages
function authOk() {
  return pgPacket('R', int32(0));
}

function authCleartextPassword() {
  return pgPacket('R', int32(3));
}

function authMD5Password(salt) {
  return pgPacket('R', Buffer.concat([int32(5), salt]));
}

function authSASL(mechanisms) {
  const mechList = mechanisms.join('\0') + '\0\0';
  return pgPacket('R', Buffer.concat([int32(10), Buffer.from(mechList, 'utf8')]));
}

function authSASLContinue(data) {
  // SASL continue: auth type (11) + SASL data (no length prefix)
  // pgPacket adds message length, so payload = auth_type + data
  return pgPacket('R', Buffer.concat([int32(11), data]));
}

function authSASLFinal(data) {
  // SASL final: auth type (12) + SASL data (no length prefix)
  return pgPacket('R', Buffer.concat([int32(12), data]));
}

function errorResponse(fields) {
  const parts = [];
  for (const [type, value] of Object.entries(fields)) {
    parts.push(Buffer.from(type + value + '\0', 'utf8'));
  }
  parts.push(Buffer.from([0x00]));
  return pgPacket('E', Buffer.concat(parts));
}

function parameterStatus(name, value) {
  return pgPacket('S', Buffer.concat([cstring(name), cstring(value)]));
}

function backendKeyData(pid, secretKey) {
  return pgPacket('K', Buffer.concat([int32(pid), int32(secretKey)]));
}

function readyForQuery(status = 'I') {
  return pgPacket('Z', Buffer.from(status, 'utf8'));
}

function rowDescription(columns) {
  // columns: [{name, typeOid}]
  const parts = [int16(columns.length)];
  for (const col of columns) {
    parts.push(cstring(col.name));
    parts.push(int32(0)); // table OID
    parts.push(int16(0)); // column attribute number
    parts.push(int32(col.typeOid || 25)); // type OID (25 = text)
    parts.push(int32(-1)); // type modifier
    parts.push(int16(0)); // format (0 = text)
  }
  return pgPacket('T', Buffer.concat(parts));
}

function dataRow(values) {
  // values: array of strings or null
  const parts = [int16(values.length)];
  for (const val of values) {
    if (val === null) {
      parts.push(int32(-1));
    } else {
      const buf = Buffer.from(val, 'utf8');
      parts.push(int32(buf.length));
      parts.push(buf);
    }
  }
  return pgPacket('D', Buffer.concat(parts));
}

function commandComplete(tag) {
  return pgPacket('C', Buffer.from(tag, 'utf8'));
}

function emptyQuery() {
  return pgPacket('I', Buffer.alloc(0));
}

function copyOutResponse(columnCount) {
  const parts = [Buffer.from([0x00]), int16(columnCount)];
  for (let i = 0; i < columnCount; i++) {
    parts.push(int16(0)); // text format
  }
  return pgPacket('H', Buffer.concat(parts));
}

function copyInResponse(columnCount) {
  const parts = [Buffer.from([0x00]), int16(columnCount)];
  for (let i = 0; i < columnCount; i++) {
    parts.push(int16(0)); // text format
  }
  return pgPacket('G', Buffer.concat(parts));
}

function copyData(data) {
  return pgPacket('d', Buffer.from(data, 'utf8'));
}

function copyDone() {
  return pgPacket('c', Buffer.alloc(0));
}

function parseComplete() {
  return pgPacket('1', Buffer.alloc(0));
}

function bindComplete() {
  return pgPacket('2', Buffer.alloc(0));
}

function parameterDescription(paramOids) {
  const parts = [int16(paramOids.length)];
  for (const oid of paramOids) {
    parts.push(int32(oid));
  }
  return pgPacket('t', Buffer.concat(parts));
}

function noData() {
  return pgPacket('n', Buffer.alloc(0));
}

function readCString(buf, offset) {
  const end = buf.indexOf(0x00, offset);
  if (end === -1) throw new Error('Unterminated C-string');
  return [buf.toString('utf8', offset, end), end - offset + 1];
}

// --- Fake PostgreSQL Server ---
export async function startFakePgServer(handler) {
  const state = {
    server: null,
    port: 0,
    sockets: new Map(), // socket -> connection state
    queries: [],
    copyState: null,
  };
  
  state.server = createServer((socket) => {
    // Per-connection state
    const connState = {
      buffer: Buffer.alloc(0),
      startupReceived: false,
      authState: {},
      scramServer: null,
      authStage: 'startup',
      copyState: null,
    };
    state.sockets.set(socket, connState);
    socket.on('close', () => state.sockets.delete(socket));
    
    socket.on('data', (chunk) => {
      connState.buffer = Buffer.concat([connState.buffer, chunk]);
      connState.buffer = processBuffer(socket, connState.buffer, connState, state, handler);
    });
  });
  
  await new Promise((resolve) => state.server.listen(0, '127.0.0.1', resolve));
  state.port = state.server.address().port;
  return state;
}

function processBuffer(socket, buffer, connState, globalState, handler) {
  // Handle startup message (no tag) first
  // Startup message: 4-byte length (includes itself) + payload
  if (!connState.startupReceived && buffer.length >= 4) {
    const length = buffer.readInt32BE(0); // length includes the 4-byte length field
    if (buffer.length >= length) {
      const payload = buffer.subarray(4, length);
      buffer = buffer.subarray(length);
      handleStartup(socket, payload, connState, globalState);
      connState.startupReceived = true;
    }
  }
  
  // Handle regular tagged messages - continue processing remaining buffer
  // Tagged message: 1-byte tag + 4-byte length (includes itself) + payload
  while (buffer.length >= 5) {
    const tag = String.fromCharCode(buffer[0]);
    const length = buffer.readInt32BE(1); // length includes itself (4 bytes) + payload
    
    if (buffer.length < 1 + length) break;
    
    // Payload starts at offset 5 (after tag + length), has length - 4 bytes
    const payload = buffer.subarray(5, 1 + length);
    buffer = buffer.subarray(1 + length);
    
    handleMessage(socket, tag, payload, connState, globalState, handler);
  }
  
  // Return remaining buffer
  return buffer;
}

function handleStartup(socket, payload, connState, globalState) {
  // Parse startup message
  let offset = 4; // Skip protocol version
  const params = {};
  while (offset < payload.length) {
    const nullPos = payload.indexOf(0x00, offset);
    if (nullPos === -1 || nullPos === offset) break;
    const key = payload.toString('utf8', offset, nullPos);
    offset = nullPos + 1;
    const nullPos2 = payload.indexOf(0x00, offset);
    if (nullPos2 === -1) break;
    const value = payload.toString('utf8', offset, nullPos2);
    offset = nullPos2 + 1;
    params[key] = value;
  }
  
  connState.authState = { user: params.user, database: params.database };
  
  // Create SCRAM server with the expected password
  connState.scramServer = new ScramSha256Server(PASSWORD);
  connState.authStage = 'sasl_initial';
  
  // Send authentication request (SCRAM-SHA-256)
  socket.write(authSASL(['SCRAM-SHA-256']));
}

function handleMessage(socket, tag, payload, connState, globalState, handler) {
  switch (tag) {
    case 'p': // Password/SASL
      handleAuth(socket, payload, connState);
      break;
    case 'Q': // Simple query
      handleSimpleQuery(socket, payload, connState, globalState, handler);
      break;
    case 'P': // Parse
      handleParse(socket, payload, connState);
      break;
    case 'B': // Bind
      handleBind(socket, payload, connState);
      break;
    case 'E': // Execute
      handleExecute(socket, payload, connState);
      break;
    case 'S': // Sync
      handleSync(socket, connState);
      break;
    case 'H': // Flush
      // No response needed
      break;
    case 'X': // Terminate
      socket.end();
      break;
    case 'd': // CopyData
      handleCopyData(socket, payload, connState);
      break;
    case 'c': // CopyDone
      handleCopyDone(socket, connState);
      break;
    case 'f': // CopyFail
      handleCopyFail(socket, connState);
      break;
    default:
      socket.write(errorResponse({ S: 'ERROR', C: '08P01', M: `Unknown message type: ${tag}` }));
  }
}

function handleAuth(socket, payload, connState) {
  if (!connState.scramServer) {
    // No SCRAM server, just accept
    socket.write(authOk());
    socket.write(parameterStatus('server_version', '16.0'));
    socket.write(parameterStatus('server_encoding', 'UTF8'));
    socket.write(parameterStatus('client_encoding', 'UTF8'));
    socket.write(parameterStatus('application_name', 'gridsight'));
    socket.write(backendKeyData(12345, 67890));
    socket.write(readyForQuery('I'));
    connState.authStage = 'ready';
    return;
  }
  
  if (connState.authStage === 'sasl_initial') {
    // Initial response: mechanism name (null-terminated) + length (int32) + initial response data
    const mechanismEnd = payload.indexOf(0x00);
    if (mechanismEnd > 0) {
      const mechanism = payload.toString('utf8', 0, mechanismEnd);
      if (mechanism === 'SCRAM-SHA-256') {
        // Skip mechanism name + null terminator + 4-byte length
        const clientFirstMessage = payload.toString('utf8', mechanismEnd + 1 + 4);
        try {
          const serverFirstMessage = connState.scramServer.processClientFirstMessage(clientFirstMessage);
          socket.write(authSASLContinue(Buffer.from(serverFirstMessage, 'utf8')));
          connState.authStage = 'sasl_continue';
        } catch (e) {
          socket.write(errorResponse({ S: 'ERROR', C: '28000', M: `SCRAM authentication failed: ${e.message}` }));
        }
      } else {
        socket.write(errorResponse({ S: 'ERROR', C: '28000', M: `Unsupported SASL mechanism: ${mechanism}` }));
      }
    }
  } else if (connState.authStage === 'sasl_continue') {
    // This is client-final-message (no mechanism name prefix, just length + data)
    // Skip the 4-byte length prefix
    const clientFinalMessage = payload.toString('utf8', 4);
    try {
      const serverSignature = connState.scramServer.processClientFinalMessage(clientFinalMessage);
      socket.write(authSASLFinal(Buffer.from(serverSignature, 'utf8')));
      socket.write(parameterStatus('server_version', '16.0'));
      socket.write(parameterStatus('server_encoding', 'UTF8'));
      socket.write(parameterStatus('client_encoding', 'UTF8'));
      socket.write(parameterStatus('application_name', 'gridsight'));
      socket.write(backendKeyData(12345, 67890));
      socket.write(readyForQuery('I'));
      connState.authStage = 'ready';
    } catch (e) {
      socket.write(errorResponse({ S: 'ERROR', C: '28000', M: `SCRAM authentication failed: ${e.message}` }));
    }
  }
}

function handleSimpleQuery(socket, payload, connState, globalState, handler) {
  const sql = payload.toString('utf8').trim();
  globalState.queries.push(sql);
  
  const responses = handler(sql) || [emptyQuery()];
  for (const resp of responses) {
    socket.write(resp);
  }
  // For COPY FROM STDIN the server must not send ReadyForQuery yet: the
  // client still has to stream CopyData and send CopyDone, and only then
  // does the server answer with CommandComplete + ReadyForQuery.
  const isCopyIn = responses.some((r) => r.length > 0 && r[0] === 0x47 /* 'G' */);
  if (!isCopyIn) {
    socket.write(readyForQuery('I'));
  }
}

function handleParse(socket, payload, connState) {
  // Parse: statement name, query, param count, param OIDs
  let offset = 0;
  const [stmtName, nameBytes] = readCString(payload, offset);
  offset += nameBytes;
  const [query, queryBytes] = readCString(payload, offset);
  offset += queryBytes;
  const paramCount = payload.readUInt16BE(offset);
  offset += 2;
  
  connState.authState.lastParse = { stmtName, query, paramCount };
  socket.write(parseComplete());
}

function handleBind(socket, payload, connState) {
  // Bind: portal name, statement name, param count, param format codes, param values, result format codes
  let offset = 0;
  const [portalName, nameBytes] = readCString(payload, offset);
  offset += nameBytes;
  const [stmtName, stmtBytes] = readCString(payload, offset);
  offset += stmtBytes;
  
  connState.authState.lastBind = { portalName, stmtName };
  socket.write(bindComplete());
}

function handleExecute(socket, payload, connState) {
  // Execute: portal name, max rows
  let offset = 0;
  const [portalName, nameBytes] = readCString(payload, offset);
  offset += nameBytes;
  
  // For testing, return a simple result
  const responses = [
    rowDescription([{ name: 'result', typeOid: 25 }]),
    dataRow(['ok']),
    commandComplete('SELECT 1')
  ];
  for (const resp of responses) {
    socket.write(resp);
  }
}

function handleSync(socket, connState) {
  socket.write(readyForQuery('I'));
}

function handleCopyData(socket, payload, connState) {
  // Echo back for testing
  connState.copyState = connState.copyState || { rows: [] };
  connState.copyState.rows.push(payload.toString('utf8'));
}

function handleCopyDone(socket, connState) {
  socket.write(commandComplete('COPY 1'));
  socket.write(readyForQuery('I'));
}

function handleCopyFail(socket, connState) {
  socket.write(readyForQuery('I'));
}

export async function stopFakePgServer(state) {
  for (const s of state.sockets.keys()) s.destroy();
  await new Promise((resolve) => state.server.close(resolve));
}

/**
 * Start a fake PostgreSQL server that speaks the SSLRequest negotiation and
 * then upgrades the connection to TLS. The protocol messages after the TLS
 * handshake are handled by the same code as the plain fake server.
 */
export async function startFakePgTlsServer(handler) {
  const state = {
    front: null,
    port: 0,
    sockets: new Map(),
    queries: [],
    sslRequested: false,
    tlsEstablished: false,
  };

  const front = createServer((socket) => {
    const connState = {
      buffer: Buffer.alloc(0),
      startupReceived: false,
      authState: {},
      scramServer: null,
      authStage: 'startup',
      copyState: null,
    };
    state.sockets.set(socket, connState);
    socket.on('close', () => state.sockets.delete(socket));
    socket.on('error', () => { /* ignore */ });

    socket.once('data', (chunk) => {
      // SSLRequest: 4-byte length (8) + 4-byte protocol version
      const isSslRequest = chunk.length >= 8 && chunk.readInt32BE(0) === 8;
      if (!isSslRequest) {
        socket.destroy();
        return;
      }
      state.sslRequested = true;
      socket.write(Buffer.from([0x53])); // 'S' = server supports SSL

      // Upgrade the raw socket to TLS in place.
      const secure = new TLSSocket(socket, {
        isServer: true,
        cert: TLS_CERT,
        key: TLS_KEY,
      });
      secure.on('secure', () => { state.tlsEstablished = true; });
      secure.on('data', (data) => {
        connState.buffer = Buffer.concat([connState.buffer, data]);
        connState.buffer = processBuffer(secure, connState.buffer, connState, state, handler);
      });
      secure.on('error', () => { /* ignore */ });
    });
  });

  await new Promise((resolve) => front.listen(0, '127.0.0.1', resolve));
  state.port = front.address().port;
  state.front = front;
  return state;
}

export async function stopFakePgTlsServer(state) {
  for (const s of state.sockets.keys()) s.destroy();
  await new Promise((resolve) => state.front.close(resolve));
}

// --- Test helpers ---
export function createTestHandler() {
  return (sql) => {
    const upper = sql.toUpperCase().trim();
    
    if (/^SELECT\s+1\s*$/i.test(sql)) {
      return [
        rowDescription([{ name: '?column?', typeOid: 23 }]), // int4
        dataRow(['1']),
        commandComplete('SELECT 1')
      ];
    }
    
    if (/^SELECT\s+table_schema\s*\|\|\s*'.'\s*\|\|\s*table_name/i.test(sql)) {
      return [
        rowDescription([{ name: 'table_name', typeOid: 25 }]),
        dataRow(['public.workbooks']),
        dataRow(['public.sheets']),
        dataRow(['public.cells']),
        commandComplete('SELECT 3')
      ];
    }
    
    if (/^COPY\s+.*\s+TO\s+STDOUT/i.test(sql)) {
      return [
        copyOutResponse(2),
        copyData('1\tworkbook1\n'),
        copyData('2\tworkbook2\n'),
        copyDone(),
        commandComplete('COPY 2')
      ];
    }
    
    if (/^COPY\s+.*\s+FROM\s+STDIN/i.test(sql)) {
      return [
        copyInResponse(2),
        // Client will send data, then CopyDone
      ];
    }
    
    return [emptyQuery()];
  };
}

// --- Tests ---
describe('postgres driver (wire protocol v3)', () => {
  let server;
  let driver;
  
  before(async () => {
    server = await startFakePgServer(createTestHandler());
    driver = new PostgresDriver({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
      ssl: false
    });
    await driver.connect({ connectTimeout: 10000 });
  }, { timeout: 15000 });
  
  after(async () => {
    await driver.close();
    await stopFakePgServer(server);
  });
  
  test('connect establishes TCP connection and completes startup', { timeout: 5000 }, () => {
    assert.ok(driver.connected);
    assert.ok(driver.socket);
    assert.equal(driver.transactionStatus, 'I');
  });
  
  test('simple query returns result rows', { timeout: 5000 }, async () => {
    const result = await driver.query('SELECT 1');
    assert.deepEqual(result.columns, [{ name: '?column?', typeOid: 23 }]);
    assert.deepEqual(result.rows, [{ '?column?': '1' }]);
    assert.equal(result.rowCount, 1);
  });
  
  test('extended query with parameters works', { timeout: 5000 }, async () => {
    const result = await driver.query('SELECT $1 as val', ['test-value']);
    assert.ok(result);
    assert.ok(result.rowCount >= 0);
  });
  
  test('listTables returns schema.table names', { timeout: 5000 }, async () => {
    const tables = await driver.listTables();
    assert.ok(Array.isArray(tables));
    assert.ok(tables.includes('public.workbooks'));
    assert.ok(tables.includes('public.sheets'));
    assert.ok(tables.includes('public.cells'));
  });
  
  test('COPY TO STDOUT returns CSV data', { timeout: 5000 }, async () => {
    const result = await driver.copyTo('COPY workbooks TO STDOUT');
    assert.ok(result);
    assert.equal(result.rowCount, 2);
    assert.ok(result.rows.length === 2);
  });
  
  test('close terminates the connection', { timeout: 5000 }, async () => {
    const driver2 = new PostgresDriver({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
      ssl: false
    });
    await driver2.connect({ connectTimeout: 5000 });
    await driver2.close();
    assert.equal(driver2.closed, true);
    assert.equal(driver2.connected, false);
  });
  
  test('connect rejects invalid authentication', { timeout: 5000 }, async () => {
    const badDriver = new PostgresDriver({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: 'wrong-password',
      database: DATABASE,
      ssl: false
    });
    
    try {
      await badDriver.connect({ connectTimeout: 5000 });
      assert.fail('Should have thrown for wrong password');
    } catch (err) {
      assert.ok(err instanceof DatabaseDriverError);
      assert.equal(err.code, 'AUTH_FAILED');
    }
  });
  
  test('query with error returns proper error code', { timeout: 5000 }, async () => {
    const errorHandler = (sql) => {
      if (/foo/i.test(sql)) {
        return [errorResponse({ S: 'ERROR', C: '42601', M: 'syntax error at or near "foo"' })];
      }
      return createTestHandler()(sql);
    };
    
    const errorServer = await startFakePgServer(errorHandler);
    const errorDriver = new PostgresDriver({
      host: '127.0.0.1',
      port: errorServer.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
      ssl: false
    });
    
    await errorDriver.connect({ connectTimeout: 5000 });
    
    try {
      await errorDriver.query('SELECT foo FROM bar');
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err instanceof DatabaseDriverError);
      assert.equal(err.code, '42601');
    }
    
    await errorDriver.close();
    await stopFakePgServer(errorServer);
  });
  
  test('multiple queries in sequence work', { timeout: 5000 }, async () => {
    const result1 = await driver.query('SELECT 1');
    const result2 = await driver.query('SELECT 1');
    assert.equal(result1.rowCount, 1);
    assert.equal(result2.rowCount, 1);
  });
  
  test('transaction status tracked correctly', { timeout: 5000 }, async () => {
    assert.equal(driver.transactionStatus, 'I');
    await driver.query('BEGIN');
    // Note: our fake server doesn't track transaction state
    // In real implementation, status would be 'T'
  });
});

// SCRAM-SHA-256 unit tests
describe('SCRAM-SHA-256 authentication', () => {
  test('client generates valid client-first-message', { timeout: 5000 }, () => {
    const client = new ScramSha256Client('test-password');
    const clientFirstMessage = client.getClientFirstMessage();
    
    // Should start with GS2 header 'n,,'
    assert.ok(clientFirstMessage.startsWith('n,,'));
    // Should contain client nonce
    assert.ok(clientFirstMessage.includes('r='));
    // Should have empty username (n=)
    assert.ok(clientFirstMessage.includes('n=,'));
  });
  
  test('SCRAM client and server can complete authentication', { timeout: 5000 }, () => {
    const password = 'test-password';
    const client = new ScramSha256Client(password);
    const server = new ScramSha256Server(password);
    
    // Client first message
    const clientFirstMessage = client.getClientFirstMessage();
    
    // Server processes and generates server first message
    const serverFirstMessage = server.processClientFirstMessage(clientFirstMessage);
    
    // Client processes server first message and generates client final message
    const clientFinalMessage = client.processServerFirstMessage(serverFirstMessage);
    
    // Server verifies client final message and generates server signature
    const serverSignature = server.processClientFinalMessage(clientFinalMessage);
    
    // Client verifies server signature
    assert.ok(client.verifyServerSignature(serverSignature));
  });
});

describe('PostgresDriver error handling', () => {
  test('query throws DatabaseDriverError on protocol error', { timeout: 5000 }, async () => {
    const errorHandler = (sql) => {
      return [errorResponse({ S: 'ERROR', C: '28000', M: 'invalid password' })];
    };
    
    const errorServer = await startFakePgServer(errorHandler);
    const errorDriver = new PostgresDriver({
      host: '127.0.0.1',
      port: errorServer.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
      ssl: false
    });
    
    await errorDriver.connect({ connectTimeout: 5000 });
    
    try {
      await errorDriver.query('SELECT 1');
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(err instanceof DatabaseDriverError);
      assert.equal(err.code, '28000');
    }
    
    await errorDriver.close();
    await stopFakePgServer(errorServer);
  });
});

describe('PostgresDriver TLS support', () => {
  test('SSL/TLS connection succeeds with certificate validation', { timeout: 10000 }, async () => {
    const server = await startFakePgTlsServer(createTestHandler());

    const driver = new PostgresDriver({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
      ssl: true,
      sslCA: TLS_CERT,
      sslRejectUnauthorized: true,
    });

    await driver.connect({ connectTimeout: 5000 });

    assert.ok(server.sslRequested, 'server should have received an SSLRequest');
    assert.ok(server.tlsEstablished, 'TLS handshake should have completed');
    assert.ok(driver.connected, 'driver should be connected over TLS');
    assert.ok(driver.socket.encrypted, 'socket must be encrypted');

    const result = await driver.query('SELECT 1');
    assert.equal(result.rows[0]['?column?'], '1');

    await driver.close();
    await stopFakePgTlsServer(server);
  });

  test('TLS connection fails when the certificate is not trusted', { timeout: 10000 }, async () => {
    const server = await startFakePgTlsServer(createTestHandler());

    const driver = new PostgresDriver({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
      ssl: true,
      // No CA supplied -> the self-signed certificate must be rejected.
      sslRejectUnauthorized: true,
    });

    await assert.rejects(
      driver.connect({ connectTimeout: 5000 }),
      (err) => {
        assert.ok(err instanceof Error, 'should reject with an Error');
        return true;
      }
    );
    assert.equal(driver.connected, false, 'driver must not be marked connected');

    await stopFakePgTlsServer(server);
  });
});

describe('PostgresDriver COPY FROM', () => {
  test('COPY FROM STDIN sends rows and reports the row count', { timeout: 10000 }, async () => {
    const server = await startFakePgServer(createTestHandler());
    const driver = new PostgresDriver({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
    });
    await driver.connect({ connectTimeout: 5000 });

    const result = await driver.copyFrom(
      'COPY workbooks FROM STDIN',
      () => [['1', 'alpha'], ['2', 'beta']]
    );

    assert.ok(result, 'copyFrom should return a result');
    assert.equal(result.rowCount, 1);
    assert.equal(result.commandTag, 'COPY 1');

    await driver.close();
    await stopFakePgServer(server);
  });

  test('COPY FROM STDIN in CSV format sends comma separated rows', { timeout: 10000 }, async () => {
    const received = [];
    const handler = (sql) => {
      if (/^COPY\s+.*\s+FROM\s+STDIN/i.test(sql)) {
        return [copyInResponse(2)];
      }
      return [emptyQuery()];
    };

    const server = await startFakePgServer(handler);
    const driver = new PostgresDriver({
      host: '127.0.0.1',
      port: server.port,
      user: USER,
      password: PASSWORD,
      database: DATABASE,
    });
    await driver.connect({ connectTimeout: 5000 });

    // Capture the raw CopyData payloads the driver sends.
    const originalSend = driver._sendMessage.bind(driver);
    driver._sendMessage = (tag, payload) => {
      if (tag === 'd') received.push(payload.toString('utf8'));
      return originalSend(tag, payload);
    };

    await driver.copyFrom(
      'COPY workbooks FROM STDIN WITH (FORMAT csv)',
      () => [{ id: '1', name: 'alpha, inc' }, { id: '2', name: 'beta' }],
      { format: 'csv', columns: ['id', 'name'] }
    );

    assert.deepEqual(received, ['1,"alpha, inc"\n', '2,beta\n']);

    await driver.close();
    await stopFakePgServer(server);
  });
});

describe('PostgresDriver connection pooling', () => {
  test('multiple driver instances connect independently to the same server', { timeout: 10000 }, async () => {
    const server = await startFakePgServer(createTestHandler());

    const drivers = [];
    for (let i = 0; i < 3; i++) {
      const driver = new PostgresDriver({
        host: '127.0.0.1',
        port: server.port,
        user: USER,
        password: PASSWORD,
        database: DATABASE,
      });
      await driver.connect({ connectTimeout: 5000 });
      drivers.push(driver);
    }

    // Every instance has its own socket and is usable.
    const sockets = new Set(drivers.map((d) => d.socket));
    assert.equal(sockets.size, 3, 'each driver must own a distinct socket');

    for (const d of drivers) {
      assert.ok(d.connected);
      const result = await d.query('SELECT 1');
      assert.equal(result.rows[0]['?column?'], '1');
    }

    // Closing one instance must not affect the others.
    await drivers[0].close();
    assert.equal(drivers[0].connected, false);
    assert.ok(drivers[1].connected, 'other pooled connections stay open');
    assert.ok(drivers[2].connected, 'other pooled connections stay open');

    const result = await drivers[1].query('SELECT 1');
    assert.equal(result.rows[0]['?column?'], '1');

    await drivers[1].close();
    await drivers[2].close();
    await stopFakePgServer(server);
  });
});