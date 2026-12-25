/**
 * MySQL Protocol v10 Fake Server
 * 
 * Implements a minimal MySQL v10 protocol server for testing drivers.
 * Supports handshake v10, mysql_native_password authentication, COM_QUERY, and COM_STMT_PREPARE/EXECUTE.
 */

import { createServer } from 'node:net';
import { createHash } from 'node:crypto';

// MySQL command codes
const COM_SLEEP = 0x00;
const COM_QUIT = 0x01;
const COM_INIT_DB = 0x02;
const COM_QUERY = 0x03;
const COM_FIELD_LIST = 0x04;
const COM_CREATE_DB = 0x05;
const COM_DROP_DB = 0x06;
const COM_REFRESH = 0x07;
const COM_SHUTDOWN = 0x08;
const COM_STATISTICS = 0x09;
const COM_PROCESS_INFO = 0x0a;
const COM_CONNECT = 0x0b;
const COM_PROCESS_KILL = 0x0c;
const COM_DEBUG = 0x0d;
const COM_PING = 0x0e;
const COM_TIME = 0x0f;
const COM_DELAYED_INSERT = 0x10;
const COM_CHANGE_USER = 0x11;
const COM_BINLOG_DUMP = 0x12;
const COM_TABLE_DUMP = 0x13;
const COM_CONNECT_OUT = 0x14;
const COM_REGISTER_SLAVE = 0x15;
const COM_STMT_PREPARE = 0x16;
const COM_STMT_EXECUTE = 0x17;
const COM_STMT_SEND_LONG_DATA = 0x18;
const COM_STMT_CLOSE = 0x19;
const COM_STMT_RESET = 0x1a;
const COM_SET_OPTION = 0x1b;
const COM_STMT_FETCH = 0x1c;
const COM_DAEMON = 0x1e;
const COM_BINLOG_DUMP_GTID = 0x1f;
const COM_RESET_CONNECTION = 0x20;

// Capability flags
const CLIENT_LONG_PASSWORD = 0x00000001;
const CLIENT_FOUND_ROWS = 0x00000002;
const CLIENT_LONG_FLAG = 0x00000004;
const CLIENT_CONNECT_WITH_DB = 0x00000008;
const CLIENT_NO_SCHEMA = 0x00000010;
const CLIENT_COMPRESS = 0x00000020;
const CLIENT_ODBC = 0x00000040;
const CLIENT_LOCAL_FILES = 0x00000080;
const CLIENT_IGNORE_SPACE = 0x00000100;
const CLIENT_PROTOCOL_41 = 0x00000200;
const CLIENT_INTERACTIVE = 0x00000400;
const CLIENT_SSL = 0x00000800;
const CLIENT_IGNORE_SIGPIPE = 0x00001000;
const CLIENT_TRANSACTIONS = 0x00002000;
const CLIENT_RESERVED = 0x00004000;
const CLIENT_SECURE_CONNECTION = 0x00008000;
const CLIENT_MULTI_STATEMENTS = 0x00010000;
const CLIENT_MULTI_RESULTS = 0x00020000;
const CLIENT_PS_MULTI_RESULTS = 0x00040000;
const CLIENT_PLUGIN_AUTH = 0x00080000;
const CLIENT_CONNECT_ATTRS = 0x00100000;
const CLIENT_PLUGIN_AUTH_LENENC_CLIENT_DATA = 0x00200000;
const CLIENT_CAN_HANDLE_EXPIRED_PASSWORDS = 0x00400000;
const CLIENT_SESSION_TRACK = 0x00800000;
const CLIENT_DEPRECATE_EOF = 0x01000000;
const CLIENT_OPTIONAL_RESULTSET_METADATA = 0x02000000;
const CLIENT_ZSTD_COMPRESSION_ALGORITHM = 0x04000000;
const CLIENT_QUERY_ATTRIBUTES = 0x08000000;
const CLIENT_MULTI_FACTOR_AUTHENTICATION = 0x10000000;
const CLIENT_CAPABILITIES =
  CLIENT_LONG_PASSWORD | CLIENT_CONNECT_WITH_DB | CLIENT_PROTOCOL_41 |
  CLIENT_SECURE_CONNECTION | CLIENT_PLUGIN_AUTH | CLIENT_TRANSACTIONS |
  CLIENT_MULTI_STATEMENTS | CLIENT_MULTI_RESULTS | CLIENT_DEPRECATE_EOF;

// Character set
const UTF8MB4_GENERAL_CI = 45;

// Status flags
const SERVER_STATUS_IN_TRANS = 0x0001;
const SERVER_STATUS_AUTOCOMMIT = 0x0002;
const SERVER_MORE_RESULTS_EXISTS = 0x0008;

// Column types
const MYSQL_TYPE_DECIMAL = 0x00;
const MYSQL_TYPE_TINY = 0x01;
const MYSQL_TYPE_SHORT = 0x02;
const MYSQL_TYPE_LONG = 0x03;
const MYSQL_TYPE_FLOAT = 0x04;
const MYSQL_TYPE_DOUBLE = 0x05;
const MYSQL_TYPE_NULL = 0x06;
const MYSQL_TYPE_TIMESTAMP = 0x07;
const MYSQL_TYPE_LONGLONG = 0x08;
const MYSQL_TYPE_INT24 = 0x09;
const MYSQL_TYPE_DATE = 0x0a;
const MYSQL_TYPE_TIME = 0x0b;
const MYSQL_TYPE_DATETIME = 0x0c;
const MYSQL_TYPE_YEAR = 0x0d;
const MYSQL_TYPE_NEWDATE = 0x0e;
const MYSQL_TYPE_VARCHAR = 0x0f;
const MYSQL_TYPE_BIT = 0x10;
const MYSQL_TYPE_TIMESTAMP2 = 0x11;
const MYSQL_TYPE_DATETIME2 = 0x12;
const MYSQL_TYPE_TIME2 = 0x13;
const MYSQL_TYPE_JSON = 0xf5;
const MYSQL_TYPE_NEWDECIMAL = 0xf6;
const MYSQL_TYPE_ENUM = 0xf7;
const MYSQL_TYPE_SET = 0xf8;
const MYSQL_TYPE_TINY_BLOB = 0xf9;
const MYSQL_TYPE_MEDIUM_BLOB = 0xfa;
const MYSQL_TYPE_LONG_BLOB = 0xfb;
const MYSQL_TYPE_BLOB = 0xfc;
const MYSQL_TYPE_VAR_STRING = 0xfd;
const MYSQL_TYPE_STRING = 0xfe;
const MYSQL_TYPE_GEOMETRY = 0xff;

/**
 * Write a length-encoded integer
 */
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

/**
 * Write a length-encoded string
 */
function writeLenEncStr(str) {
  const data = Buffer.from(str, 'utf8');
  return Buffer.concat([writeLenEncInt(data.length), data]);
}

/**
 * Write a null-terminated string
 */
function writeNullStr(str) {
  return Buffer.concat([Buffer.from(str, 'utf8'), Buffer.from([0x00])]);
}

/**
 * Build a MySQL packet with header
 */
function packet(payload, seq) {
  const header = Buffer.alloc(4);
  header.writeUIntLE(payload.length, 0, 3);
  header[3] = seq;
  return Buffer.concat([header, payload]);
}

/**
 * Build OK packet
 */
function okPacket(affectedRows = 0, insertId = 0, statusFlags = SERVER_STATUS_AUTOCOMMIT, warnings = 0, info = '') {
  const parts = [
    Buffer.from([0x00]), // OK packet marker
    writeLenEncInt(affectedRows),
    writeLenEncInt(insertId),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(statusFlags, 0); return b; })(),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(warnings, 0); return b; })(),
  ];
  if (info) parts.push(Buffer.from(info, 'utf8'));
  return Buffer.concat(parts);
}

/**
 * Build ERR packet
 */
function errPacket(code, message, sqlState = 'HY000') {
  const msg = Buffer.from(message, 'utf8');
  return Buffer.concat([
    Buffer.from([0xff]),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(code, 0); return b; })(),
    Buffer.from('#' + sqlState),
    msg,
  ]);
}

/**
 * Build EOF packet (deprecated but still used)
 */
function eofPacket(warnings = 0, statusFlags = SERVER_STATUS_AUTOCOMMIT) {
  return Buffer.concat([
    Buffer.from([0xfe]),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(warnings, 0); return b; })(),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(statusFlags, 0); return b; })(),
  ]);
}

/**
 * Build column definition packet
 */
function columnDef(name, type = MYSQL_TYPE_VARCHAR, flags = 0, charset = UTF8MB4_GENERAL_CI) {
  return Buffer.concat([
    writeLenEncStr('def'),        // catalog
    writeLenEncStr(''),           // schema
    writeLenEncStr(''),           // table
    writeLenEncStr(''),           // org_table
    writeLenEncStr(''),           // org_name
    writeLenEncStr(name),         // name
    Buffer.from([0x0c]),          // length of fixed fields
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(charset, 0); return b; })(), // charset
    (() => { const b = Buffer.alloc(4); b.writeUInt32LE(1024, 0); return b; })(), // column length
    Buffer.from([type]),          // type
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(flags, 0); return b; })(), // flags
    Buffer.from([0x00]),          // decimals
    Buffer.alloc(2),              // reserved
  ]);
}

/**
 * Build a text protocol row packet
 */
function textRow(values) {
  return Buffer.concat(values.map((v) => (v === null ? Buffer.from([0xfb]) : writeLenEncStr(String(v)))));
}

/**
 * Build a resultset for text protocol
 */
function resultset(columns, rows) {
  const pkts = [Buffer.concat([writeLenEncInt(columns.length)])];
  for (const c of columns) pkts.push(columnDef(c));
  pkts.push(eofPacket());
  for (const r of rows) pkts.push(textRow(r));
  pkts.push(eofPacket());
  return pkts;
}

/**
 * Build handshake v10 packet payload
 */
function handshakeV10(salt, serverVersion = '8.0.36-fake-mysql') {
  const parts = [
    Buffer.from([0x0a]), // protocol version 10
    writeNullStr(serverVersion),
    (() => { const b = Buffer.alloc(4); b.writeUInt32LE(42, 0); return b; })(), // connection id
    salt.subarray(0, 8), // auth-plugin-data-part-1
    Buffer.from([0x00]),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(CLIENT_CAPABILITIES & 0xffff, 0); return b; })(), // capability lower
    Buffer.from([UTF8MB4_GENERAL_CI]), // charset
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(SERVER_STATUS_AUTOCOMMIT, 0); return b; })(), // status
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE((CLIENT_CAPABILITIES >> 16) & 0xffff, 0); return b; })(), // capability upper
    Buffer.from([21]), // auth plugin data length
    Buffer.alloc(10), // reserved
    salt.subarray(8, 20), // auth-plugin-data-part-2 (12 bytes)
    Buffer.from([0x00]),
    writeNullStr('mysql_native_password'),
  ];
  return Buffer.concat(parts);
}

/**
 * Compute mysql_native_password token
 * SHA1(password) XOR SHA1(salt + SHA1(SHA1(password)))
 */
function nativePasswordToken(password, salt) {
  if (!password) return Buffer.alloc(0);
  const sha1 = (data) => createHash('sha1').update(data).digest();
  const stage1 = sha1(Buffer.from(password, 'utf8'));
  const stage2 = sha1(stage1);
  const stage3 = sha1(Buffer.concat([salt, stage2]));
  const token = Buffer.alloc(stage1.length);
  for (let i = 0; i < stage1.length; i++) token[i] = stage1[i] ^ stage3[i];
  return token;
}

/**
 * Build COM_STMT_PREPARE response (column definitions + param info)
 */
function stmtPrepareResponse(stmtId, numColumns, numParams, columns = [], params = []) {
  const pkts = [];
  
  // Statement prepare OK packet
  const prepareOk = Buffer.concat([
    Buffer.from([0x00]), // COM_STMT_PREPARE_OK
    (() => { const b = Buffer.alloc(4); b.writeUInt32LE(stmtId, 0); return b; })(),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(numColumns, 0); return b; })(),
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(numParams, 0); return b; })(),
    Buffer.from([0x00]), // reserved
    (() => { const b = Buffer.alloc(2); b.writeUInt16LE(0, 0); return b; })(), // warning count
  ]);
  pkts.push(prepareOk);
  
  // Parameter definitions (if any)
  if (numParams > 0) {
    for (const param of params) {
      pkts.push(columnDef(param.name || 'param', param.type || MYSQL_TYPE_VARCHAR));
    }
    pkts.push(eofPacket());
  }
  
  // Column definitions (if any)
  if (numColumns > 0) {
    for (const col of columns) {
      pkts.push(columnDef(col.name, col.type, col.flags, col.charset));
    }
    pkts.push(eofPacket());
  }
  
  return pkts;
}

/**
 * Build COM_STMT_EXECUTE response (resultset)
 */
function stmtExecuteResponse(columns, rows) {
  // Similar to text resultset but with binary protocol
  // For simplicity, we'll use text protocol format
  return resultset(columns, rows);
}

export class MySQLFakeServer {
  constructor() {
    this.server = null;
    this.port = 0;
    this.sockets = new Set();
    this.results = new Map(); // normalized SQL -> { columns, rows } or { error }
    this.preparedStatements = new Map(); // stmtId -> { sql, columns, params }
    this.nextStmtId = 1;
    this.salt = Buffer.from('0123456789abcdefghij'); // 20-byte salt
    this.authPlugin = 'mysql_native_password';
    this.defaultUser = 'root';
    this.defaultPassword = '';
    this.defaultDatabase = '';
    this.serverVersion = '8.0.36-fake-mysql';
    this.capabilities = CLIENT_CAPABILITIES;
    this._closing = false;
  }

  /**
   * Set programmable result for a SQL query
   * @param {string} sql - SQL query (normalized to uppercase)
   * @param {object} result - { columns: string[], rows: any[][] } or { error: { code, message, sqlState } }
   */
  setResults(sql, result) {
    const normalized = sql.trim().toUpperCase();
    this.results.set(normalized, result);
  }

  /**
   * Set authentication credentials
   */
  setAuth(user, password, database = '') {
    this.defaultUser = user;
    this.defaultPassword = password;
    this.defaultDatabase = database;
  }

  /**
   * Start the server on a random port
   * @returns {Promise<number>} port number
   */
  async start(port = 0) {
    return new Promise((resolve, reject) => {
      this.server = createServer((socket) => {
        this.sockets.add(socket);
        socket.on('close', () => this.sockets.delete(socket));
        
        let buffer = Buffer.alloc(0);
        let seq = 0;
        let handshakeDone = false;
        let authDone = false;
        let clientCapabilities = 0;
        
        // Send initial handshake
        socket.write(packet(handshakeV10(this.salt, this.serverVersion), seq++));
        
        socket.on('data', (chunk) => {
          buffer = Buffer.concat([buffer, chunk]);
          
          for (;;) {
            if (buffer.length < 4) return;
            const len = buffer.readUIntLE(0, 3);
            if (buffer.length < 4 + len) return;
            
            const payload = buffer.subarray(4, 4 + len);
            buffer = buffer.subarray(4 + len);
            const currentSeq = payload[0] === 0xff || payload[0] === 0x00 ? seq : seq; // seq is in header[3]
            
            if (!handshakeDone) {
              // This is the handshake response (HandshakeResponse41)
              handshakeDone = true;
              
              // Parse handshake response
              let off = 0;
              clientCapabilities = payload.readUInt32LE(off);
              off += 4;
              off += 4; // max packet size
              off += 1; // charset
              off += 23; // reserved (23 bytes)
              
              // Read username (null-terminated)
              const userEnd = payload.indexOf(0x00, off);
              const user = payload.toString('utf8', off, userEnd);
              off = userEnd + 1;
              
              // Read auth response (length-encoded)
              const authLen = payload[off++];
              const authResponse = payload.subarray(off, off + authLen);
              off += authLen;
              
              // Read database (if CLIENT_CONNECT_WITH_DB)
              let database = '';
              if (clientCapabilities & CLIENT_CONNECT_WITH_DB) {
                const dbEnd = payload.indexOf(0x00, off);
                if (dbEnd !== -1) {
                  database = payload.toString('utf8', off, dbEnd);
                  off = dbEnd + 1;
                }
              }
              
              // Read auth plugin name (if CLIENT_PLUGIN_AUTH)
              let authPlugin = 'mysql_native_password';
              if (clientCapabilities & CLIENT_PLUGIN_AUTH) {
                const pluginEnd = payload.indexOf(0x00, off);
                if (pluginEnd !== -1) {
                  authPlugin = payload.toString('utf8', off, pluginEnd);
                }
              }
              
              // Verify authentication
              let authOk = false;
              if (authPlugin === 'mysql_native_password') {
                const expected = nativePasswordToken(this.defaultPassword, this.salt);
                authOk = authResponse.equals(expected);
              } else {
                // For other plugins, accept any for testing
                authOk = true;
              }
              
              if (authOk) {
                socket.write(packet(okPacket(), seq++));
                authDone = true;
              } else {
                socket.write(packet(errPacket(1045, `Access denied for user '${user}'`), seq++));
                socket.end();
              }
              continue;
            }
            
            if (!authDone) {
              // Should not happen - auth is done in handshake response
              continue;
            }
            
            // Regular command packets
            const command = payload[0];
            const cmdPayload = payload.subarray(1);
            
            switch (command) {
              case COM_QUIT:
                socket.end();
                break;
                
              case COM_QUERY: {
                const sql = cmdPayload.toString('utf8');
                const normalized = sql.trim().toUpperCase();
                
                // Check for programmed result
                const programmed = this.results.get(normalized);
                if (programmed) {
                  if (programmed.error) {
                    socket.write(packet(errPacket(
                      programmed.error.code || 1064,
                      programmed.error.message || 'programmed error',
                      programmed.error.sqlState || 'HY000'
                    ), seq++));
                  } else if (programmed.columns && programmed.rows) {
                    const pkts = resultset(programmed.columns, programmed.rows);
                    for (const p of pkts) socket.write(packet(p, seq++));
                  } else {
                    socket.write(packet(okPacket(), seq++));
                  }
                } else {
                  // Default responses
                  if (/^SHOW\s+TABLES/i.test(sql)) {
                    const pkts = resultset(['Tables_in_' + (database || 'test')], [['test_table']]);
                    for (const p of pkts) socket.write(packet(p, seq++));
                  } else if (/^SELECT\s+1\s*$/i.test(sql)) {
                    const pkts = resultset(['1'], [['1']]);
                    for (const p of pkts) socket.write(packet(p, seq++));
                  } else if (/^SELECT\s+VERSION\(\)/i.test(sql)) {
                    const pkts = resultset(['VERSION()'], [[this.serverVersion]]);
                    for (const p of pkts) socket.write(packet(p, seq++));
                  } else if (/^BEGIN|START\s+TRANSACTION/i.test(sql)) {
                    socket.write(packet(okPacket(0, 0, SERVER_STATUS_IN_TRANS | SERVER_STATUS_AUTOCOMMIT), seq++));
                  } else if (/^COMMIT/i.test(sql)) {
                    socket.write(packet(okPacket(0, 0, SERVER_STATUS_AUTOCOMMIT), seq++));
                  } else if (/^ROLLBACK/i.test(sql)) {
                    socket.write(packet(okPacket(0, 0, SERVER_STATUS_AUTOCOMMIT), seq++));
                  } else if (/^SET\s+/i.test(sql)) {
                    socket.write(packet(okPacket(), seq++));
                  } else if (/^USE\s+/i.test(sql)) {
                    socket.write(packet(okPacket(), seq++));
                  } else {
                    // Generic empty result
                    socket.write(packet(okPacket(), seq++));
                  }
                }
                break;
              }
              
              case COM_STMT_PREPARE: {
                const sql = cmdPayload.toString('utf8');
                const stmtId = this.nextStmtId++;
                
                // For simplicity, assume 1 column, 0 params for SELECT 1
                let numColumns = 0;
                let numParams = 0;
                let columns = [];
                let params = [];
                
                const normalized = sql.trim().toUpperCase();
                if (/^SELECT\s+1\s*$/i.test(sql)) {
                  numColumns = 1;
                  columns = [{ name: '1', type: MYSQL_TYPE_LONGLONG }];
                } else if (/^SELECT\s+/i.test(sql)) {
                  numColumns = 1;
                  columns = [{ name: 'result', type: MYSQL_TYPE_VARCHAR }];
                }
                
                this.preparedStatements.set(stmtId, { sql, columns, params });
                
                const pkts = stmtPrepareResponse(stmtId, numColumns, numParams, columns, params);
                for (const p of pkts) socket.write(packet(p, seq++));
                break;
              }
              
              case COM_STMT_EXECUTE: {
                // Parse execute packet
                // stmt-id (4) + flags (1) + iteration-count (4) + params...
                if (cmdPayload.length < 9) {
                  socket.write(packet(errPacket(1064, 'Invalid COM_STMT_EXECUTE packet'), seq++));
                  break;
                }
                
                const stmtId = cmdPayload.readUInt32LE(0);
                // flags = cmdPayload[4]
                // iteration-count = cmdPayload.readUInt32LE(5)
                
                const stmt = this.preparedStatements.get(stmtId);
                if (!stmt) {
                  socket.write(packet(errPacket(1064, `Unknown prepared statement ${stmtId}`), seq++));
                  break;
                }
                
                // Check for programmed result
                const normalized = stmt.sql.trim().toUpperCase();
                const programmed = this.results.get(normalized);
                
                if (programmed) {
                  if (programmed.error) {
                    socket.write(packet(errPacket(
                      programmed.error.code || 1064,
                      programmed.error.message || 'programmed error',
                      programmed.error.sqlState || 'HY000'
                    ), seq++));
                  } else if (programmed.columns && programmed.rows) {
                    const pkts = resultset(programmed.columns, programmed.rows);
                    for (const p of pkts) socket.write(packet(p, seq++));
                  } else {
                    socket.write(packet(okPacket(), seq++));
                  }
                } else {
                  // Default: use statement's column info
                  if (stmt.columns.length > 0) {
                    const pkts = resultset(stmt.columns.map(c => c.name), [['1']]);
                    for (const p of pkts) socket.write(packet(p, seq++));
                  } else {
                    socket.write(packet(okPacket(), seq++));
                  }
                }
                break;
              }
              
              case COM_STMT_CLOSE: {
                if (cmdPayload.length >= 4) {
                  const stmtId = cmdPayload.readUInt32LE(0);
                  this.preparedStatements.delete(stmtId);
                }
                // No response for COM_STMT_CLOSE
                break;
              }
              
              case COM_PING:
                socket.write(packet(okPacket(), seq++));
                break;
                
              case COM_INIT_DB: {
                const db = cmdPayload.toString('utf8').replace(/\0$/, '');
                // database = db;
                socket.write(packet(okPacket(), seq++));
                break;
              }
              
              default:
                socket.write(packet(errPacket(1047, `Unsupported command ${command}`), seq++));
            }
          }
        });
        
        socket.on('error', (err) => {
          // Ignore connection errors
        });
      });
      
      this.server.listen(port, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve(this.port);
      });
      
      this.server.on('error', reject);
    });
  }

  /**
   * Stop the server and close all connections
   */
  async stop() {
    this._closing = true;
    
    // Destroy all sockets immediately
    const socketPromises = [];
    for (const socket of this.sockets) {
      socket.destroy();
      // Wait for socket to fully close
      socketPromises.push(new Promise(resolve => {
        socket.on('close', resolve);
        // Timeout fallback
        setTimeout(resolve, 100);
      }));
    }
    this.sockets.clear();
    
    // Wait for all sockets to close
    await Promise.all(socketPromises);
    
    if (this.server) {
      await new Promise((resolve) => {
        this.server.close(() => {
          this.server = null;
          resolve();
        });
        // Timeout fallback for server close
        setTimeout(resolve, 500);
      });
    }
    this.port = 0;
  }
}

/**
 * Factory function to create and start a MySQLFakeServer
 */
export async function createMySQLFakeServer(options = {}) {
  const server = new MySQLFakeServer();
  if (options.user) server.setAuth(options.user, options.password || '', options.database || '');
  if (options.results) {
    for (const [sql, result] of Object.entries(options.results)) {
      server.setResults(sql, result);
    }
  }
  await server.start(options.port);
  return server;
}