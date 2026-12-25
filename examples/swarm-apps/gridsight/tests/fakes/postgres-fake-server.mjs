/**
 * PostgreSQL Wire Protocol v3 Fake Server
 * 
 * Implements a minimal PostgreSQL v3 protocol server for testing drivers.
 * Supports startup, authentication (accept any), simple query, and extended query (Parse/Bind/Execute/Sync).
 */

import { createServer } from 'node:net';
import { createHash } from 'node:crypto';

// PostgreSQL protocol message types (frontend -> backend)
const FE_STARTUP = 0; // No tag, special packet
const FE_PASSWORD = 'p';
const FE_QUERY = 'Q';
const FE_PARSE = 'P';
const FE_BIND = 'B';
const FE_EXECUTE = 'E';
const FE_SYNC = 'S';
const FE_TERMINATE = 'X';
const FE_CLOSE = 'C';
const FE_DESCRIBE = 'D';
const FE_FLUSH = 'H';
const FE_FUNCTION_CALL = 'F';
const FE_COPY_DATA = 'd';
const FE_COPY_DONE = 'c';
const FE_COPY_FAIL = 'f';

// PostgreSQL protocol message types (backend -> frontend)
const BE_AUTHENTICATION = 'R';
const BE_BACKEND_KEY_DATA = 'K';
const BE_PARAMETER_STATUS = 'S';
const BE_READY_FOR_QUERY = 'Z';
const BE_ROW_DESCRIPTION = 'T';
const BE_DATA_ROW = 'D';
const BE_COMMAND_COMPLETE = 'C';
const BE_ERROR_RESPONSE = 'E';
const BE_NOTICE_RESPONSE = 'N';
const BE_NOTIFICATION_RESPONSE = 'A';
const BE_PARAMETER_DESCRIPTION = 't';
const BE_NO_DATA = 'n';
const BE_BIND_COMPLETE = '2';
const BE_PARSE_COMPLETE = '1';
const BE_CLOSE_COMPLETE = '3';
const BE_PORTAL_SUSPENDED = 's';

// Authentication types
const AUTH_OK = 0;
const AUTH_KERBEROS_V5 = 2;
const AUTH_CLEARTEXT_PASSWORD = 3;
const AUTH_MD5_PASSWORD = 5;
const AUTH_SCM_CREDENTIAL = 6;
const AUTH_GSS = 7;
const AUTH_GSS_CONTINUE = 8;
const AUTH_SSPI = 9;
const AUTH_SASL = 10;
const AUTH_SASL_CONTINUE = 11;
const AUTH_SASL_FINAL = 12;

// Transaction status for ReadyForQuery
const TXN_IDLE = 'I';
const TXN_IN_TRANSACTION = 'T';
const TXN_FAILED = 'E';

/**
 * Write a PostgreSQL message with length prefix
 */
function writeMessage(tag, payload) {
  const len = payload.length + 4;
  const buf = Buffer.alloc(1 + 4 + payload.length);
  buf[0] = tag.charCodeAt(0);
  buf.writeUInt32BE(len, 1);
  payload.copy(buf, 5);
  return buf;
}

/**
 * Write a startup/authentication message (no tag, length only)
 */
function writeRawMessage(payload) {
  const len = payload.length + 4;
  const buf = Buffer.alloc(4 + payload.length);
  buf.writeUInt32BE(len, 0);
  payload.copy(buf, 4);
  return buf;
}

/**
 * Read a length-prefixed message from buffer
 * Returns { tag, payload, consumed } or null if incomplete
 */
function readMessage(buf, offset = 0) {
  if (buf.length < offset + 5) return null;
  const tag = buf[offset];
  const len = buf.readUInt32BE(offset + 1);
  if (buf.length < offset + 1 + len) return null;
  const payload = buf.subarray(offset + 5, offset + 1 + len);
  return { tag: String.fromCharCode(tag), payload, consumed: 1 + len };
}

/**
 * Read a raw message (no tag, just length prefix)
 */
function readRawMessage(buf, offset = 0) {
  if (buf.length < offset + 4) return null;
  const len = buf.readUInt32BE(offset);
  if (buf.length < offset + len) return null;
  const payload = buf.subarray(offset + 4, offset + len);
  return { payload, consumed: len };
}

/**
 * Build AuthenticationOk message
 */
function authOk() {
  const payload = Buffer.alloc(4);
  payload.writeUInt32BE(AUTH_OK, 0);
  return writeMessage(BE_AUTHENTICATION, payload);
}

/**
 * Build AuthenticationMD5Password message
 */
function authMD5Password(salt) {
  const payload = Buffer.alloc(4 + 4);
  payload.writeUInt32BE(AUTH_MD5_PASSWORD, 0);
  salt.copy(payload, 4);
  return writeMessage(BE_AUTHENTICATION, payload);
}

/**
 * Build AuthenticationCleartextPassword message
 */
function authCleartextPassword() {
  const payload = Buffer.alloc(4);
  payload.writeUInt32BE(AUTH_CLEARTEXT_PASSWORD, 0);
  return writeMessage(BE_AUTHENTICATION, payload);
}

/**
 * Build ParameterStatus message
 */
function parameterStatus(name, value) {
  const nameBuf = Buffer.from(name + '\0', 'utf8');
  const valueBuf = Buffer.from(value + '\0', 'utf8');
  const payload = Buffer.concat([nameBuf, valueBuf]);
  return writeMessage(BE_PARAMETER_STATUS, payload);
}

/**
 * Build BackendKeyData message
 */
function backendKeyData(processId, secretKey) {
  const payload = Buffer.alloc(8);
  payload.writeUInt32BE(processId, 0);
  payload.writeUInt32BE(secretKey, 4);
  return writeMessage(BE_BACKEND_KEY_DATA, payload);
}

/**
 * Build ReadyForQuery message
 */
function readyForQuery(status = TXN_IDLE) {
  const payload = Buffer.from([status.charCodeAt(0)]);
  return writeMessage(BE_READY_FOR_QUERY, payload);
}

/**
 * Build ErrorResponse message
 */
function errorResponse(severity, code, message, detail = '') {
  const fields = [
    ['S', severity],
    ['C', code],
    ['M', message],
    ['D', detail],
    [0, '']
  ];
  const parts = fields.flatMap(([type, val]) => 
    val ? Buffer.concat([Buffer.from([type.charCodeAt(0)]), Buffer.from(val + '\0', 'utf8')]) : Buffer.from([0])
  );
  const payload = Buffer.concat(parts);
  return writeMessage(BE_ERROR_RESPONSE, payload);
}

/**
 * Build CommandComplete message
 */
function commandComplete(tag) {
  const payload = Buffer.from(tag + '\0', 'utf8');
  return writeMessage(BE_COMMAND_COMPLETE, payload);
}

/**
 * Build RowDescription message
 */
function rowDescription(columns) {
  // columns: [{ name, typeOid = 25, typeSize = -1, typeModifier = -1, format = 0 }]
  const parts = [Buffer.alloc(2)];
  parts[0].writeUInt16BE(columns.length, 0);
  
  for (const col of columns) {
    const nameBuf = Buffer.from(col.name + '\0', 'utf8');
    const colData = Buffer.alloc(18 + nameBuf.length);
    nameBuf.copy(colData, 0);
    colData.writeUInt32BE(col.typeOid || 25, nameBuf.length); // type OID (25 = text)
    colData.writeInt16BE(col.typeSize || -1, nameBuf.length + 4);
    colData.writeInt32BE(col.typeModifier || -1, nameBuf.length + 6);
    colData.writeInt16BE(col.format || 0, nameBuf.length + 10);
    parts.push(colData);
  }
  
  const payload = Buffer.concat(parts);
  return writeMessage(BE_ROW_DESCRIPTION, payload);
}

/**
 * Build DataRow message
 */
function dataRow(values) {
  const parts = [Buffer.alloc(2)];
  parts[0].writeUInt16BE(values.length, 0);
  
  for (const val of values) {
    if (val === null) {
      parts.push(Buffer.from([0xff, 0xff, 0xff, 0xff]));
    } else {
      const str = String(val);
      const buf = Buffer.from(str, 'utf8');
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32BE(buf.length, 0);
      parts.push(lenBuf, buf);
    }
  }
  
  const payload = Buffer.concat(parts);
  return writeMessage(BE_DATA_ROW, payload);
}

/**
 * Build ParseComplete message
 */
function parseComplete() {
  return writeMessage(BE_PARSE_COMPLETE, Buffer.alloc(0));
}

/**
 * Build BindComplete message
 */
function bindComplete() {
  return writeMessage(BE_BIND_COMPLETE, Buffer.alloc(0));
}

/**
 * Build CloseComplete message
 */
function closeComplete() {
  return writeMessage(BE_CLOSE_COMPLETE, Buffer.alloc(0));
}

/**
 * Build NoData message
 */
function noData() {
  return writeMessage(BE_NO_DATA, Buffer.alloc(0));
}

/**
 * Build ParameterDescription message
 */
function parameterDescription(paramOids) {
  const parts = [Buffer.alloc(2)];
  parts[0].writeUInt16BE(paramOids.length, 0);
  for (const oid of paramOids) {
    const buf = Buffer.alloc(4);
    buf.writeUInt32BE(oid, 0);
    parts.push(buf);
  }
  const payload = Buffer.concat(parts);
  return writeMessage(BE_PARAMETER_DESCRIPTION, payload);
}

/**
 * Parse startup packet
 */
function parseStartupPacket(payload) {
  const params = {};
  let offset = 4; // Skip protocol version (3.0 = 0x00030000)
  while (offset < payload.length) {
    const nullPos = payload.indexOf(0x00, offset);
    if (nullPos === -1) break;
    const key = payload.toString('utf8', offset, nullPos);
    offset = nullPos + 1;
    if (offset >= payload.length) break;
    const valNullPos = payload.indexOf(0x00, offset);
    if (valNullPos === -1) break;
    const value = payload.toString('utf8', offset, valNullPos);
    offset = valNullPos + 1;
    params[key] = value;
  }
  return params;
}

/**
 * Compute MD5 password hash for PostgreSQL
 * Format: "md5" + md5(md5(password + username) + salt)
 */
function md5Password(password, username, salt) {
  const inner = createHash('md5').update(password + username).digest('hex');
  const outer = createHash('md5').update(inner + salt.toString('hex')).digest('hex');
  return 'md5' + outer;
}

export class PostgresFakeServer {
  constructor() {
    this.server = null;
    this.port = 0;
    this.sockets = new Set();
    this.results = new Map(); // sql -> { columns, rows } or error
    this.preparedStatements = new Map(); // name -> { query, paramTypes }
    this.portals = new Map(); // name -> { statementName, paramValues }
    this.processId = Math.floor(Math.random() * 0x7fffffff) + 1;
    this.secretKey = Math.floor(Math.random() * 0x7fffffff) + 1;
    this.authMethod = 'trust'; // 'trust', 'md5', 'cleartext'
    this.md5Salt = Buffer.from('01234567', 'hex');
    this.currentUser = 'postgres';
    this.currentDatabase = 'postgres';
    this._closing = false;
  }

  /**
   * Set programmable result for a SQL query
   * @param {string} sql - SQL query (normalized)
   * @param {object} result - { columns: string[], rows: any[][] } or { error: { severity, code, message } }
   */
  setResults(sql, result) {
    const normalized = sql.trim().toUpperCase();
    this.results.set(normalized, result);
  }

  /**
   * Set authentication method
   * @param {'trust'|'md5'|'cleartext'} method
   */
  setAuthMethod(method) {
    this.authMethod = method;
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
        let startupDone = false;
        let authDone = false;
        
        socket.on('data', (chunk) => {
          buffer = Buffer.concat([buffer, chunk]);
          
          for (;;) {
            if (!startupDone) {
              // First packet is startup (no tag)
              const msg = readRawMessage(buffer);
              if (!msg) return;
              
              const params = parseStartupPacket(msg.payload);
              this.currentUser = params.user || 'postgres';
              this.currentDatabase = params.database || 'postgres';
              buffer = buffer.subarray(msg.consumed);
              startupDone = true;
              
              // Send authentication request based on method
              if (this.authMethod === 'md5') {
                socket.write(authMD5Password(this.md5Salt));
              } else if (this.authMethod === 'cleartext') {
                socket.write(authCleartextPassword());
              } else {
                // trust - send auth ok immediately
                socket.write(authOk());
                authDone = true;
                this.sendStartupMessages(socket);
              }
              continue;
            }
            
            if (!authDone) {
              // Wait for password message
              const msg = readMessage(buffer);
              if (!msg) return;
              
              if (msg.tag === FE_PASSWORD) {
                const password = msg.payload.toString('utf8').replace(/\0$/, '');
                let ok = false;
                
                if (this.authMethod === 'md5') {
                  const expected = md5Password(password, this.currentUser, this.md5Salt);
                  ok = password === expected;
                } else if (this.authMethod === 'cleartext') {
                  // Accept any password for testing
                  ok = true;
                }
                
                buffer = buffer.subarray(msg.consumed);
                
                if (ok) {
                  socket.write(authOk());
                  authDone = true;
                  this.sendStartupMessages(socket);
                } else {
                  socket.write(errorResponse('FATAL', '28P01', 'password authentication failed'));
                  socket.end();
                }
              } else {
                buffer = buffer.subarray(msg.consumed);
              }
              continue;
            }
            
            // Regular protocol messages
            const msg = readMessage(buffer);
            if (!msg) return;
            
            buffer = buffer.subarray(msg.consumed);
            this.handleMessage(socket, msg.tag, msg.payload);
          }
        });
        
        socket.on('error', (err) => {
          // Ignore ECONNRESET etc.
        });
      });
      
      this.server.listen(port, '127.0.0.1', () => {
        this.port = this.server.address().port;
        resolve(this.port);
      });
      
      this.server.on('error', reject);
    });
  }

  sendStartupMessages(socket) {
    // Send parameter status messages
    socket.write(parameterStatus('server_version', '16.0-fake'));
    socket.write(parameterStatus('server_encoding', 'UTF8'));
    socket.write(parameterStatus('client_encoding', 'UTF8'));
    socket.write(parameterStatus('application_name', ''));
    socket.write(parameterStatus('is_superuser', 'on'));
    socket.write(parameterStatus('session_authorization', this.currentUser));
    socket.write(parameterStatus('DateStyle', 'ISO, MDY'));
    socket.write(parameterStatus('IntervalStyle', 'postgres'));
    socket.write(parameterStatus('TimeZone', 'UTC'));
    socket.write(parameterStatus('standard_conforming_strings', 'on'));
    
    // Backend key data
    socket.write(backendKeyData(this.processId, this.secretKey));
    
    // Ready for query
    socket.write(readyForQuery(TXN_IDLE));
  }

  handleMessage(socket, tag, payload) {
    switch (tag) {
      case FE_QUERY:
        this.handleSimpleQuery(socket, payload);
        break;
      case FE_PARSE:
        this.handleParse(socket, payload);
        break;
      case FE_BIND:
        this.handleBind(socket, payload);
        break;
      case FE_EXECUTE:
        this.handleExecute(socket, payload);
        break;
      case FE_SYNC:
        socket.write(readyForQuery(TXN_IDLE));
        break;
      case FE_TERMINATE:
        socket.end();
        break;
      case FE_CLOSE:
        this.handleClose(socket, payload);
        break;
      case FE_DESCRIBE:
        this.handleDescribe(socket, payload);
        break;
      case FE_FLUSH:
        // No response needed
        break;
      default:
        socket.write(errorResponse('ERROR', '0A000', `unsupported message type: ${tag}`));
        socket.write(readyForQuery(TXN_IDLE));
    }
  }

  handleSimpleQuery(socket, payload) {
    const sql = payload.toString('utf8').replace(/\0$/, '');
    const normalized = sql.trim().toUpperCase();
    
    // Check for programmed result
    const programmed = this.results.get(normalized);
    if (programmed) {
      if (programmed.error) {
        socket.write(errorResponse(
          programmed.error.severity || 'ERROR',
          programmed.error.code || 'XX000',
          programmed.error.message || 'programmed error',
          programmed.error.detail
        ));
        socket.write(readyForQuery(TXN_FAILED));
        return;
      }
      
      if (programmed.columns && programmed.rows) {
        socket.write(rowDescription(programmed.columns.map(name => ({ name }))));
        for (const row of programmed.rows) {
          socket.write(dataRow(row));
        }
        socket.write(commandComplete(`SELECT ${programmed.rows.length}`));
      } else {
        socket.write(commandComplete('SELECT 0'));
      }
      socket.write(readyForQuery(TXN_IDLE));
      return;
    }
    
    // Default responses for common queries
    if (/^SELECT\s+1\s*$/i.test(sql)) {
      socket.write(rowDescription([{ name: '?column?' }]));
      socket.write(dataRow([1]));
      socket.write(commandComplete('SELECT 1'));
    } else if (/^SELECT\s+version\(\)\s*$/i.test(sql)) {
      socket.write(rowDescription([{ name: 'version' }]));
      socket.write(dataRow(['PostgreSQL 16.0-fake on x86_64-pc-linux-gnu']));
      socket.write(commandComplete('SELECT 1'));
    } else if (/^SHOW\s+\w+/i.test(sql)) {
      socket.write(rowDescription([{ name: 'name' }, { name: 'setting' }]));
      socket.write(dataRow(['server_version', '16.0-fake']));
      socket.write(commandComplete('SELECT 1'));
    } else if (/^BEGIN/i.test(sql)) {
      socket.write(commandComplete('BEGIN'));
    } else if (/^COMMIT/i.test(sql)) {
      socket.write(commandComplete('COMMIT'));
    } else if (/^ROLLBACK/i.test(sql)) {
      socket.write(commandComplete('ROLLBACK'));
    } else {
      // Generic empty result
      socket.write(commandComplete('SELECT 0'));
    }
    socket.write(readyForQuery(TXN_IDLE));
  }

  handleParse(socket, payload) {
    // Parse message: statement-name\0 query\0 num-params param-oids...
    let offset = 0;
    const nameEnd = payload.indexOf(0x00, offset);
    const statementName = payload.toString('utf8', offset, nameEnd);
    offset = nameEnd + 1;
    
    const queryEnd = payload.indexOf(0x00, offset);
    const query = payload.toString('utf8', offset, queryEnd);
    offset = queryEnd + 1;
    
    const numParams = payload.readUInt16BE(offset);
    offset += 2;
    
    const paramOids = [];
    for (let i = 0; i < numParams; i++) {
      paramOids.push(payload.readUInt32BE(offset));
      offset += 4;
    }
    
    this.preparedStatements.set(statementName, { query, paramOids });
    socket.write(parseComplete());
  }

  handleBind(socket, payload) {
    // Bind message: portal-name\0 statement-name\0 num-param-formats format-codes... num-params param-values... num-result-formats format-codes...
    let offset = 0;
    const portalNameEnd = payload.indexOf(0x00, offset);
    const portalName = payload.toString('utf8', offset, portalNameEnd);
    offset = portalNameEnd + 1;
    
    const stmtNameEnd = payload.indexOf(0x00, offset);
    const statementName = payload.toString('utf8', offset, stmtNameEnd);
    offset = stmtNameEnd + 1;
    
    const numParamFormats = payload.readUInt16BE(offset);
    offset += 2;
    offset += numParamFormats * 2; // skip format codes
    
    const numParams = payload.readUInt16BE(offset);
    offset += 2;
    
    const paramValues = [];
    for (let i = 0; i < numParams; i++) {
      const len = payload.readInt32BE(offset);
      offset += 4;
      if (len === -1) {
        paramValues.push(null);
      } else {
        paramValues.push(payload.toString('utf8', offset, offset + len));
        offset += len;
      }
    }
    
    const numResultFormats = payload.readUInt16BE(offset);
    // offset += 2 + numResultFormats * 2; // skip
    
    const stmt = this.preparedStatements.get(statementName);
    if (!stmt) {
      socket.write(errorResponse('ERROR', '26000', `prepared statement "${statementName}" does not exist`));
      socket.write(readyForQuery(TXN_FAILED));
      return;
    }
    
    this.portals.set(portalName, { statementName, paramValues });
    socket.write(bindComplete());
  }

  handleExecute(socket, payload) {
    // Execute message: portal-name\0 max-rows
    let offset = 0;
    const portalNameEnd = payload.indexOf(0x00, offset);
    const portalName = payload.toString('utf8', offset, portalNameEnd);
    offset = portalNameEnd + 1;
    
    const maxRows = payload.readUInt32BE(offset);
    
    const portal = this.portals.get(portalName);
    if (!portal) {
      socket.write(errorResponse('ERROR', '34000', `portal "${portalName}" does not exist`));
      socket.write(readyForQuery(TXN_FAILED));
      return;
    }
    
    const stmt = this.preparedStatements.get(portal.statementName);
    if (!stmt) {
      socket.write(errorResponse('ERROR', '26000', `prepared statement "${portal.statementName}" does not exist`));
      socket.write(readyForQuery(TXN_FAILED));
      return;
    }
    
    // For simplicity, just execute the query as a simple query
    // In a real implementation, we'd substitute parameters
    const sql = stmt.query;
    const normalized = sql.trim().toUpperCase();
    
    const programmed = this.results.get(normalized);
    if (programmed) {
      if (programmed.error) {
        socket.write(errorResponse(
          programmed.error.severity || 'ERROR',
          programmed.error.code || 'XX000',
          programmed.error.message || 'programmed error',
          programmed.error.detail
        ));
        socket.write(readyForQuery(TXN_FAILED));
        return;
      }
      
      if (programmed.columns && programmed.rows) {
        socket.write(rowDescription(programmed.columns.map(name => ({ name }))));
        const rowsToSend = maxRows > 0 ? programmed.rows.slice(0, maxRows) : programmed.rows;
        for (const row of rowsToSend) {
          socket.write(dataRow(row));
        }
        socket.write(commandComplete(`SELECT ${rowsToSend.length}`));
      } else {
        socket.write(commandComplete('SELECT 0'));
      }
    } else {
      // Default: empty result
      socket.write(commandComplete('SELECT 0'));
    }
    socket.write(readyForQuery(TXN_IDLE));
  }

  handleClose(socket, payload) {
    // Close message: 'S' or 'P' + name\0
    const type = String.fromCharCode(payload[0]);
    const name = payload.toString('utf8', 1).replace(/\0$/, '');
    
    if (type === 'S') {
      this.preparedStatements.delete(name);
    } else if (type === 'P') {
      this.portals.delete(name);
    }
    socket.write(closeComplete());
  }

  handleDescribe(socket, payload) {
    // Describe message: 'S' or 'P' + name\0
    const type = String.fromCharCode(payload[0]);
    const name = payload.toString('utf8', 1).replace(/\0$/, '');
    
    if (type === 'S') {
      const stmt = this.preparedStatements.get(name);
      if (stmt) {
        socket.write(parameterDescription(stmt.paramOids));
        // No row description for parameter-only describe
        socket.write(noData());
      } else {
        socket.write(errorResponse('ERROR', '26000', `prepared statement "${name}" does not exist`));
        socket.write(readyForQuery(TXN_FAILED));
      }
    } else if (type === 'P') {
      const portal = this.portals.get(name);
      if (portal) {
        const stmt = this.preparedStatements.get(portal.statementName);
        if (stmt) {
          // For simplicity, return a generic row description
          socket.write(rowDescription([{ name: '?column?' }]));
        } else {
          socket.write(noData());
        }
      } else {
        socket.write(errorResponse('ERROR', '34000', `portal "${name}" does not exist`));
        socket.write(readyForQuery(TXN_FAILED));
      }
    }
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
 * Factory function to create and start a PostgresFakeServer
 */
export async function createPostgresFakeServer(options = {}) {
  const server = new PostgresFakeServer();
  if (options.authMethod) server.setAuthMethod(options.authMethod);
  if (options.results) {
    for (const [sql, result] of Object.entries(options.results)) {
      server.setResults(sql, result);
    }
  }
  await server.start(options.port);
  return server;
}