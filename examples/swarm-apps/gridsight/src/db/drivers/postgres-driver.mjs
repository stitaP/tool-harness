/**
 * PostgreSQL Wire Protocol v3 Driver (US00111)
 * 
 * Implements the DatabaseDriver interface using PostgreSQL wire protocol v3
 * over TCP/TLS. Supports startup, authentication (SCRAM-SHA-256, MD5, cleartext),
 * simple query (Q), extended query (Parse/Bind/Execute/Sync), and COPY protocol.
 * 
 * Reference: https://www.postgresql.org/docs/current/protocol.html
 */

import { Socket, isIP as isIpAddress } from 'node:net';
import { connect as tlsConnect, TLSSocket } from 'node:tls';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { DatabaseDriver, DatabaseDriverError } from '../driver.mjs';

// PostgreSQL Protocol Constants
const PROTOCOL_VERSION = 0x00030000; // Protocol version 3.0

// Message types (Frontend -> Backend)
const MSG_STARTUP = 0; // No tag, special
const MSG_PASSWORD = 'p';
const MSG_SASL_INIT = 'p'; // SASL initial response
const MSG_SASL_RESPONSE = 'p'; // SASL response
const MSG_QUERY = 'Q';
const MSG_PARSE = 'P';
const MSG_BIND = 'B';
const MSG_EXECUTE = 'E';
const MSG_SYNC = 'S';
const MSG_FLUSH = 'H';
const MSG_TERMINATE = 'X';
const MSG_COPY_DATA = 'd';
const MSG_COPY_DONE = 'c';
const MSG_COPY_FAIL = 'f';

// Message types (Backend -> Frontend)
const MSG_AUTHENTICATION = 'R';
const MSG_PARAMETER_STATUS = 'S';
const MSG_BACKEND_KEY_DATA = 'K';
const MSG_READY_FOR_QUERY = 'Z';
const MSG_ROW_DESCRIPTION = 'T';
const MSG_DATA_ROW = 'D';
const MSG_COMMAND_COMPLETE = 'C';
const MSG_EMPTY_QUERY = 'I';
const MSG_ERROR_RESPONSE = 'E';
const MSG_NOTICE_RESPONSE = 'N';
const MSG_COPY_IN_RESPONSE = 'G';
const MSG_COPY_OUT_RESPONSE = 'H';
const MSG_COPY_BOTH_RESPONSE = 'W';
const MSG_PORTAL_SUSPENDED = 's';
const MSG_NO_DATA = 'n';
const MSG_BIND_COMPLETE = '2';
const MSG_PARSE_COMPLETE = '1';
const MSG_CLOSE_COMPLETE = '3';
const MSG_NOTIFICATION_RESPONSE = 'A';
const MSG_PARAMETER_DESCRIPTION = 't';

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

// Ready for query transaction status
const TXN_IDLE = 'I';
const TXN_IN_TRANSACTION = 'T';
const TXN_IN_FAILED_TRANSACTION = 'E';

// Default configuration
const DEFAULT_PORT = 5432;
const DEFAULT_HOST = 'localhost';
const DEFAULT_DATABASE = 'postgres';
const DEFAULT_USER = 'postgres';

/**
 * Read a 32-bit big-endian integer from buffer
 */
function readInt32BE(buf, offset) {
  return buf.readInt32BE(offset);
}

/**
 * Write a 32-bit big-endian integer to buffer
 */
function writeInt32BE(value) {
  const buf = Buffer.alloc(4);
  buf.writeInt32BE(value);
  return buf;
}

/**
 * Write a 16-bit big-endian integer to buffer
 */
function writeInt16BE(value) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16BE(value);
  return buf;
}

/**
 * Write a C-string (null-terminated) to buffer
 */
function writeCString(str) {
  return Buffer.concat([Buffer.from(str, 'utf8'), Buffer.from([0x00])]);
}

/**
 * Read a C-string from buffer
 */
function readCString(buf, offset) {
  const end = buf.indexOf(0x00, offset);
  if (end === -1) throw new Error('Unterminated C-string');
  return [buf.toString('utf8', offset, end), end - offset + 1];
}

/**
 * Build a PostgreSQL protocol message with length prefix
 */
function buildMessage(tag, payload) {
  const length = payload.length + 4; // length includes itself but not tag
  const header = Buffer.alloc(5);
  header[0] = tag.charCodeAt(0);
  header.writeInt32BE(length, 1);
  return Buffer.concat([header, payload]);
}

/**
 * Build a startup message (no tag, has length)
 */
function buildStartupMessage(params) {
  const parts = [writeInt32BE(PROTOCOL_VERSION)];
  for (const [key, value] of Object.entries(params)) {
    parts.push(Buffer.from(key, 'utf8'), Buffer.from([0x00]));
    parts.push(Buffer.from(value, 'utf8'), Buffer.from([0x00]));
  }
  parts.push(Buffer.from([0x00])); // terminator
  const body = Buffer.concat(parts);
  const length = body.length + 4;
  const header = Buffer.alloc(4);
  header.writeInt32BE(length);
  return Buffer.concat([header, body]);
}

/**
 * Parse SASL mechanism list from server
 */
function parseSASLMechanisms(payload) {
  const mechanisms = payload.toString('utf8').split('\0').filter(m => m);
  return mechanisms;
}

/**
 * SCRAM-SHA-256 client implementation
 */
export class ScramSha256Client {
  constructor(password) {
    this.password = password;
    this.clientNonce = randomBytes(18).toString('base64');
    this.serverNonce = null;
    this.salt = null;
    this.iterations = null;
    this.clientFirstMessageBare = null;
    this.clientFinalMessageWithoutProof = null;
    this.authMessage = null;
    this.clientKey = null;
    this.serverKey = null;
    this.storedKey = null;
  }

  /**
   * Generate client-first-message
   */
  getClientFirstMessage() {
    const gs2Header = 'n,,'; // No channel binding
    this.clientFirstMessageBare = `n=,r=${this.clientNonce}`; // n= is empty for no channel binding
    const clientFirstMessage = `${gs2Header}${this.clientFirstMessageBare}`;
    return clientFirstMessage;
  }

  /**
   * Process server-first-message and generate client-final-message
   */
  processServerFirstMessage(serverFirstMessage) {
    // Parse: r=<nonce>,s=<salt>,i=<iterations>
    const parts = serverFirstMessage.split(',');
    const rPart = parts.find(p => p.startsWith('r='));
    const sPart = parts.find(p => p.startsWith('s='));
    const iPart = parts.find(p => p.startsWith('i='));
    
    if (!rPart || !sPart || !iPart) {
      throw new Error('Invalid SCRAM server-first-message');
    }
    
    this.serverNonce = rPart.slice(2);
    if (!this.serverNonce.startsWith(this.clientNonce)) {
      throw new Error('Server nonce does not start with client nonce');
    }
    
    this.salt = Buffer.from(sPart.slice(2), 'base64');
    this.iterations = parseInt(iPart.slice(2), 10);
    
    // Build client-final-message-without-proof
    this.clientFinalMessageWithoutProof = `c=biws,r=${this.serverNonce}`;
    
    // Build auth message
    this.authMessage = `${this.clientFirstMessageBare},${serverFirstMessage},${this.clientFinalMessageWithoutProof}`;
    
    // Compute SaltedPassword = Hi(Normalize(password), salt, i)
    const saltedPassword = this._hi(this.password, this.salt, this.iterations);
    
    // ClientKey = HMAC(SaltedPassword, "Client Key")
    this.clientKey = createHmac('sha256', saltedPassword).update('Client Key').digest();
    
    // StoredKey = H(ClientKey)
    this.storedKey = createHash('sha256').update(this.clientKey).digest();
    
    // ServerKey = HMAC(SaltedPassword, "Server Key")
    this.serverKey = createHmac('sha256', saltedPassword).update('Server Key').digest();
    
    // ClientSignature = HMAC(StoredKey, AuthMessage)
    const clientSignature = createHmac('sha256', this.storedKey).update(this.authMessage).digest();
    
    // ClientProof = ClientKey XOR ClientSignature
    const clientProof = Buffer.alloc(this.clientKey.length);
    for (let i = 0; i < this.clientKey.length; i++) {
      clientProof[i] = this.clientKey[i] ^ clientSignature[i];
    }
    
    // ClientFinalMessage = client-final-message-without-proof + ",p=" + base64(ClientProof)
    const clientFinalMessage = `${this.clientFinalMessageWithoutProof},p=${clientProof.toString('base64')}`;
    
    return clientFinalMessage;
  }

  /**
   * Verify server signature
   */
  verifyServerSignature(serverSignature) {
    // ServerSignature = HMAC(ServerKey, AuthMessage)
    const expectedSignature = createHmac('sha256', this.serverKey).update(this.authMessage).digest();
    const providedSignature = Buffer.from(serverSignature, 'base64');
    return expectedSignature.equals(providedSignature);
  }

  /**
   * PBKDF2-HMAC-SHA256 (Hi function)
   */
  _hi(password, salt, iterations) {
    let u = createHmac('sha256', password).update(Buffer.concat([salt, Buffer.from([0, 0, 0, 1])])).digest();
    let result = Buffer.from(u);
    
    for (let i = 1; i < iterations; i++) {
      u = createHmac('sha256', password).update(u).digest();
      for (let j = 0; j < u.length; j++) {
        result[j] ^= u[j];
      }
    }
    
    return result;
  }
}

/**
 * MD5 password authentication
 */
function md5Password(password, user, salt) {
  // MD5(password + user) + salt
  const inner = createHash('md5').update(password + user).digest('hex');
  const outer = createHash('md5').update(inner + salt.toString('hex')).digest('hex');
  return 'md5' + outer;
}

/**
 * PostgreSQL Driver implementing DatabaseDriver interface
 */
export class PostgresDriver extends DatabaseDriver {
  constructor(config = {}) {
    super();
    // `ssl` may be a boolean or an options object (node:tls style).
    const sslOption = config.ssl && typeof config.ssl === 'object' ? config.ssl : {};
    const sslEnabled = config.ssl === true || (config.ssl && typeof config.ssl === 'object');

    this.config = {
      host: config.host || DEFAULT_HOST,
      port: config.port || DEFAULT_PORT,
      database: config.database || DEFAULT_DATABASE,
      // `username` is accepted as an alias for `user` (main-branch API).
      user: config.user || config.username || DEFAULT_USER,
      password: config.password || '',
      ssl: sslEnabled,
      sslMode: config.sslMode || (sslEnabled ? 'require' : 'disable'),
      sslCert: config.sslCert || sslOption.cert,
      sslKey: config.sslKey || sslOption.key,
      sslCA: config.sslCA || sslOption.ca,
      sslRejectUnauthorized: config.sslRejectUnauthorized !== undefined
        ? config.sslRejectUnauthorized
        : (sslOption.rejectUnauthorized !== undefined ? sslOption.rejectUnauthorized : true),
      applicationName: config.applicationName || 'gridsight',
      ...config
    };
    // Re-apply the derived values that `...config` may have overwritten.
    this.config.user = config.user || config.username || DEFAULT_USER;
    this.config.ssl = sslEnabled;
    this.config.sslMode = config.sslMode || (sslEnabled ? 'require' : 'disable');
    this.config.sslCert = config.sslCert || sslOption.cert;
    this.config.sslKey = config.sslKey || sslOption.key;
    this.config.sslCA = config.sslCA || sslOption.ca;
    this.config.sslRejectUnauthorized = config.sslRejectUnauthorized !== undefined
      ? config.sslRejectUnauthorized
      : (sslOption.rejectUnauthorized !== undefined ? sslOption.rejectUnauthorized : true);
    
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.waiters = [];
    this.pending = [];
    this.closed = false;
    this.sequence = 0;
    this.parameters = new Map();
    this.backendKeyData = null;
    this.transactionStatus = TXN_IDLE;
    this.preparedStatements = new Map();
    this.portals = new Map();
  }

  /**
   * Connect to PostgreSQL server
   * @param {Object} config - Connection config (merged with constructor config)
   * @param {number} config.connectTimeout - Connection timeout in ms (default 5000)
   */
  async connect(config = {}) {
    if (this.connected) return;

    const connectTimeout = config.connectTimeout || this.config.connectTimeout || 5000;

    // Merge config
    this.config = { ...this.config, ...config };
    if (config.username && !config.user) this.config.user = config.username;

    let timer = null;
    const connectPromise = (async () => {
      if (this.config.ssl) {
        await this._connectWithTLS();
      } else {
        this.socket = new Socket();
        await this._connectSocket();
      }

      // Set up event handlers
      this._setupSocketHandlers();

      // Send startup message
      await this._sendStartupMessage();

      // Process authentication and parameter status messages (includes ReadyForQuery)
      await this._processAuthentication();

      this.connected = true;
    })();

    // Add timeout - the timer is always cleared so the event loop can exit.
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new DatabaseDriverError(`Connection timeout after ${connectTimeout}ms`, 'CONNECTION_TIMEOUT'));
      }, connectTimeout);
      if (typeof timer.unref === 'function') timer.unref();
    });

    try {
      await Promise.race([connectPromise, timeoutPromise]);
    } catch (err) {
      // Tear down the half-open socket so a failed connect never leaks a handle.
      this._destroySocket();
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Negotiate TLS with a PostgreSQL server.
   *
   * PostgreSQL does not start TLS immediately: the client first sends an
   * SSLRequest packet (8 bytes) and the server answers with a single byte,
   * 'S' to accept or 'N' to decline. Only then is the TLS handshake run.
   */
  async _connectWithTLS() {
    const plain = new Socket();
    await new Promise((resolve, reject) => {
      plain.once('connect', resolve);
      plain.once('error', reject);
      plain.connect(this.config.port, this.config.host);
    });

    // SSLRequest: length (8) + protocol version 3.0
    const sslRequest = Buffer.alloc(8);
    sslRequest.writeInt32BE(8, 0);
    sslRequest.writeInt32BE(PROTOCOL_VERSION, 4);

    const response = await new Promise((resolve, reject) => {
      const onData = (chunk) => {
        plain.removeListener('data', onData);
        plain.removeListener('error', onError);
        resolve(chunk[0]);
      };
      const onError = (err) => {
        plain.removeListener('data', onData);
        reject(err);
      };
      plain.once('data', onData);
      plain.once('error', onError);
      plain.write(sslRequest);
    });

    if (response !== 0x53 /* 'S' */) {
      plain.destroy();
      throw new DatabaseDriverError(
        `Server refused SSL connection (sslMode=${this.config.sslMode})`,
        'SSL_NOT_SUPPORTED'
      );
    }

    // Upgrade the existing socket to TLS.
    const tlsOptions = {
      socket: plain,
      rejectUnauthorized: this.config.sslRejectUnauthorized,
    };
    // SNI must not be an IP literal; Node rejects that.
    if (this.config.host && !isIpAddress(this.config.host)) {
      tlsOptions.servername = this.config.host;
    }
    if (this.config.sslCert) tlsOptions.cert = this.config.sslCert;
    if (this.config.sslKey) tlsOptions.key = this.config.sslKey;
    if (this.config.sslCA) tlsOptions.ca = this.config.sslCA;

    this.socket = await new Promise((resolve, reject) => {
      const secure = tlsConnect(tlsOptions, () => {
        if (secure.authorized || !this.config.sslRejectUnauthorized) {
          resolve(secure);
        } else {
          reject(new DatabaseDriverError(
            `TLS certificate verification failed: ${secure.authorizationError}`,
            'TLS_CERT_INVALID'
          ));
        }
      });
      secure.once('error', (err) => {
        // A failed handshake leaves the underlying socket open; close it so
        // the process can exit and no descriptor leaks.
        try { plain.destroy(); } catch { /* ignore */ }
        reject(err);
      });
    });
  }

  /**
   * Create TLS socket for SSL connections
   */
  async _createTLSSocket() {
    const tlsOptions = {
      host: this.config.host,
      port: this.config.port,
      rejectUnauthorized: this.config.sslRejectUnauthorized,
    };

    if (this.config.sslCert) tlsOptions.cert = this.config.sslCert;
    if (this.config.sslKey) tlsOptions.key = this.config.sslKey;
    if (this.config.sslCA) tlsOptions.ca = this.config.sslCA;

    return new Promise((resolve, reject) => {
      const socket = tlsConnect(tlsOptions, () => {
        if (socket.authorized || !this.config.sslRejectUnauthorized) {
          resolve(socket);
        } else {
          reject(new Error(`TLS certificate verification failed: ${socket.authorizationError}`));
        }
      });
      socket.on('error', reject);
    });
  }

  /**
   * Connect plain TCP socket
   */
  async _connectSocket() {
    return new Promise((resolve, reject) => {
      this.socket.once('connect', resolve);
      this.socket.once('error', reject);
      this.socket.connect(this.config.port, this.config.host);
    });
  }

  /**
   * Destroy the socket without sending Terminate (used on failed connect).
   */
  _destroySocket() {
    if (this.socket) {
      try { this.socket.destroy(); } catch { /* ignore */ }
      this.socket = null;
    }
    this.closed = true;
    this.connected = false;
    // Release any pending waiters so nothing hangs on a dead socket.
    for (const waiter of this.waiters.splice(0)) {
      waiter({ error: new DatabaseDriverError('Connection closed', 'CONNECTION_CLOSED') });
    }
  }
  
  /**
   * Set up socket event handlers
   */
  _setupSocketHandlers() {
    this.socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this._processBuffer();
    });
    
    this.socket.on('error', (err) => {
      for (const waiter of this.waiters.splice(0)) {
        waiter({ error: err });
      }
    });
    
    this.socket.on('close', () => {
      this.closed = true;
      for (const waiter of this.waiters.splice(0)) {
        waiter({ error: new Error('Connection closed by server') });
      }
    });
  }

  /**
   * Process incoming buffer for complete messages
   */
  _processBuffer() {
    while (this.buffer.length >= 5) {
      const tag = String.fromCharCode(this.buffer[0]);
      const length = this.buffer.readInt32BE(1); // length includes itself (4 bytes) + payload
      
      if (this.buffer.length < 1 + length) return;
      
      // Payload starts at offset 5 (after tag + length), has length - 4 bytes
      const payload = this.buffer.subarray(5, 1 + length);
      this.buffer = this.buffer.subarray(1 + length);
      
      const message = { tag, payload };
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter(message);
      } else {
        this.pending.push(message);
      }
    }
  }

  /**
   * Wait for next message
   */
  async _nextMessage() {
    const ready = this.pending.shift();
    if (ready) return ready;
    
    return new Promise((resolve, reject) => {
      this.waiters.push((msg) => {
        if (msg.error) reject(msg.error);
        else resolve(msg);
      });
    });
  }

  /**
   * Send a message to the server
   */
  _sendMessage(tag, payload) {
    const message = buildMessage(tag, payload);
    this.socket.write(message);
  }

  /**
   * Send startup message
   */
  async _sendStartupMessage() {
    const params = {
      user: this.config.user,
      database: this.config.database,
      application_name: this.config.applicationName,
    };
    
    if (this.config.options) {
      Object.assign(params, this.config.options);
    }
    
    const message = buildStartupMessage(params);
    this.socket.write(message);
  }

  /**
   * Process authentication flow
   */
  async _processAuthentication() {
    for (;;) {
      const msg = await this._nextMessage();
      
      switch (msg.tag) {
        case MSG_AUTHENTICATION: {
          const authType = msg.payload.readInt32BE(0);
          
          switch (authType) {
            case AUTH_OK:
              // Authentication succeeded. The server still sends
              // ParameterStatus / BackendKeyData / ReadyForQuery afterwards,
              // so keep reading until ReadyForQuery arrives.
              break;
            
            case AUTH_CLEARTEXT_PASSWORD: {
              const password = this.config.password + '\0';
              this._sendMessage(MSG_PASSWORD, Buffer.from(password, 'utf8'));
              break;
            }
            
            case AUTH_MD5_PASSWORD: {
              const salt = msg.payload.subarray(4, 8);
              const password = md5Password(this.config.password, this.config.user, salt);
              this._sendMessage(MSG_PASSWORD, Buffer.from(password, 'utf8'));
              break;
            }
            
            case AUTH_SASL: {
              const mechanisms = parseSASLMechanisms(msg.payload.subarray(4));
              if (!mechanisms.includes('SCRAM-SHA-256')) {
                throw new DatabaseDriverError('SCRAM-SHA-256 not supported by server', 'AUTH_FAILED');
              }
              
              // Send SASL initial response
              const scram = new ScramSha256Client(this.config.password);
              const clientFirstMessage = scram.getClientFirstMessage();
              
              const initPayload = Buffer.concat([
                Buffer.from('SCRAM-SHA-256\0', 'utf8'),
                writeInt32BE(Buffer.byteLength(clientFirstMessage)),
                Buffer.from(clientFirstMessage, 'utf8')
              ]);
              this._sendMessage(MSG_SASL_INIT, initPayload);
              
              // Wait for server first message
              const serverFirstMsg = await this._nextMessage();
              if (serverFirstMsg.tag !== MSG_AUTHENTICATION || 
                  serverFirstMsg.payload.readInt32BE(0) !== AUTH_SASL_CONTINUE) {
                throw new DatabaseDriverError('Expected SASL continue', 'AUTH_FAILED');
              }
              
              const serverFirstMessage = serverFirstMsg.payload.subarray(4).toString('utf8');
              const clientFinalMessage = scram.processServerFirstMessage(serverFirstMessage);
              
              // Send client final message
              const finalPayload = Buffer.concat([
                writeInt32BE(Buffer.byteLength(clientFinalMessage)),
                Buffer.from(clientFinalMessage, 'utf8')
              ]);
              this._sendMessage(MSG_SASL_RESPONSE, finalPayload);
              
              // Wait for server final message
              const serverFinalMsg = await this._nextMessage();
              if (serverFinalMsg.tag !== MSG_AUTHENTICATION || 
                  serverFinalMsg.payload.readInt32BE(0) !== AUTH_SASL_FINAL) {
                throw new DatabaseDriverError('Expected SASL final', 'AUTH_FAILED');
              }
              
              const serverSignature = serverFinalMsg.payload.subarray(4).toString('utf8');
              if (!scram.verifyServerSignature(serverSignature)) {
                throw new DatabaseDriverError('Invalid server signature', 'AUTH_FAILED');
              }
              break;
            }
            
            default:
              throw new DatabaseDriverError(`Unsupported authentication type: ${authType}`, 'AUTH_FAILED');
          }
          break;
        }
        
        case MSG_PARAMETER_STATUS: {
          const [name, nameBytes] = readCString(msg.payload, 0);
          const [value] = readCString(msg.payload, nameBytes);
          this.parameters.set(name, value);
          break;
        }
        
        case MSG_BACKEND_KEY_DATA: {
          this.backendKeyData = {
            processId: msg.payload.readInt32BE(0),
            secretKey: msg.payload.readInt32BE(4)
          };
          break;
        }
        
        case MSG_ERROR_RESPONSE: {
          const error = this._parseErrorResponse(msg.payload);
          throw new DatabaseDriverError(error.message, error.code);
        }
        
        case MSG_READY_FOR_QUERY: {
          this.transactionStatus = String.fromCharCode(msg.payload[0]);
          return;
        }
      }
    }
  }

  /**
   * Parse error response
   */
  _parseErrorResponse(payload) {
    const fields = {};
    let offset = 0;
    
    while (offset < payload.length) {
      const fieldType = String.fromCharCode(payload[offset++]);
      if (fieldType === '\0') break;
      
      const [value, bytes] = readCString(payload, offset);
      offset += bytes;
      fields[fieldType] = value;
    }
    
    return {
      severity: fields.S || 'ERROR',
      code: fields.C || 'UNKNOWN',
      message: fields.M || 'Unknown error',
      detail: fields.D,
      hint: fields.H,
      position: fields.P ? parseInt(fields.P, 10) : undefined,
      where: fields.W,
      schema: fields.s,
      table: fields.t,
      column: fields.c,
      datatype: fields.d,
      constraint: fields.n,
      file: fields.F,
      line: fields.L ? parseInt(fields.L, 10) : undefined,
      routine: fields.R
    };
  }

  /**
   * Wait for ReadyForQuery message
   */
  async _waitForReadyForQuery() {
    for (;;) {
      const msg = await this._nextMessage();
      if (msg.tag === MSG_READY_FOR_QUERY) {
        this.transactionStatus = String.fromCharCode(msg.payload[0]);
        return;
      }
      if (msg.tag === MSG_ERROR_RESPONSE) {
        const error = this._parseErrorResponse(msg.payload);
        throw new DatabaseDriverError(error.message, error.code);
      }
    }
  }

  /**
   * Execute a simple query (Q message)
   */
  async _simpleQuery(sql) {
    this._sendMessage(MSG_QUERY, Buffer.from(sql, 'utf8'));
    return this._readQueryResponse();
  }

  /**
   * Read query response (handles multiple result sets)
   */
  async _readQueryResponse() {
    const results = [];
    
    for (;;) {
      const msg = await this._nextMessage();
      
      switch (msg.tag) {
        case MSG_ROW_DESCRIPTION: {
          const columns = this._parseRowDescription(msg.payload);
          const rows = await this._readDataRows(columns.length, columns);
          const commandComplete = await this._nextMessage();
          results.push({
            columns,
            rows,
            rowCount: rows.length,
            commandTag: commandComplete.payload.toString('utf8')
          });
          break;
        }
        
        case MSG_COMMAND_COMPLETE: {
          const tag = msg.payload.toString('utf8');
          const match = tag.match(/(\w+)\s+(\d+)/);
          results.push({
            columns: [],
            rows: [],
            rowCount: match ? parseInt(match[1], 10) : 0,
            commandTag: tag
          });
          break;
        }
        
        case MSG_EMPTY_QUERY: {
          results.push({ columns: [], rows: [], rowCount: 0, commandTag: 'EMPTY' });
          break;
        }
        
        case MSG_READY_FOR_QUERY: {
          this.transactionStatus = String.fromCharCode(msg.payload[0]);
          return results.length === 1 ? results[0] : results;
        }
        
        case MSG_ERROR_RESPONSE: {
          const error = this._parseErrorResponse(msg.payload);
          throw new DatabaseDriverError(error.message, error.code);
        }
        
        case MSG_COPY_IN_RESPONSE:
        case MSG_COPY_OUT_RESPONSE:
        case MSG_COPY_BOTH_RESPONSE: {
          // Handle COPY protocol
          return this._handleCopyResponse(msg.tag, msg.payload);
        }
      }
    }
  }

  /**
   * Parse RowDescription message
   */
  _parseRowDescription(payload) {
    const columnCount = payload.readInt16BE(0);
    const columns = [];
    let offset = 2;
    
    for (let i = 0; i < columnCount; i++) {
      const [name, nameBytes] = readCString(payload, offset);
      offset += nameBytes;
      offset += 6; // table OID, column attribute number
      const typeOid = payload.readInt32BE(offset);
      offset += 4;
      offset += 2; // type modifier
      offset += 2; // format (0=text, 1=binary)
      columns.push({ name, typeOid });
    }
    
    return columns;
  }

  /**
   * Read DataRow messages
   */
  async _readDataRows(columnCount, columns = []) {
    const rows = [];
    
    for (;;) {
      const msg = await this._nextMessage();
      
      if (msg.tag === MSG_DATA_ROW) {
        const row = this._parseDataRow(msg.payload, columnCount, columns);
        rows.push(row);
      } else if (msg.tag === MSG_COMMAND_COMPLETE || 
                 msg.tag === MSG_READY_FOR_QUERY ||
                 msg.tag === MSG_ERROR_RESPONSE) {
        // Put message back for next reader
        this.pending.unshift(msg);
        break;
      }
    }
    
    return rows;
  }

  /**
   * Parse DataRow message
   */
  _parseDataRow(payload, columnCount, columns = []) {
    const row = {};
    let offset = 2; // Skip column count (Int16)
    
    for (let i = 0; i < columnCount; i++) {
      const length = payload.readInt32BE(offset);
      offset += 4;
      
      let value;
      if (length === -1) {
        value = null;
      } else {
        value = payload.toString('utf8', offset, offset + length);
        offset += length;
      }
      
      // Use column name if available, otherwise use numeric index
      const colName = columns[i]?.name || i;
      row[colName] = value;
    }
    
    return row;
  }

  /**
   * Handle COPY protocol response
   */
  async _handleCopyResponse(tag, payload) {
    const format = payload[0]; // 0 = text, 1 = binary
    const columnCount = payload.readInt16BE(1);
    const columnFormats = [];
    let offset = 3;
    for (let i = 0; i < columnCount; i++) {
      columnFormats.push(payload.readInt16BE(offset));
      offset += 2;
    }
    
    if (tag === MSG_COPY_OUT_RESPONSE) {
      // COPY TO stdout - read data rows until CopyDone
      return this._handleCopyOut(columnFormats);
    } else if (tag === MSG_COPY_IN_RESPONSE) {
      // COPY FROM stdin - send data rows
      return this._handleCopyIn(columnFormats);
    } else {
      throw new DatabaseDriverError('COPY BOTH not supported', 'NOT_IMPLEMENTED');
    }
  }

  /**
   * Handle COPY TO (COPY ... TO STDOUT)
   */
  async _handleCopyOut(columnFormats) {
    const rows = [];
    
    for (;;) {
      const msg = await this._nextMessage();
      
      if (msg.tag === MSG_COPY_DATA) {
        // Parse data row
        const row = this._parseCopyDataRow(msg.payload, columnFormats);
        rows.push(row);
      } else if (msg.tag === MSG_COPY_DONE) {
        // End of copy data
        break;
      } else if (msg.tag === MSG_ERROR_RESPONSE) {
        const error = this._parseErrorResponse(msg.payload);
        throw new DatabaseDriverError(error.message, error.code);
      }
    }
    
    // Wait for CommandComplete and ReadyForQuery
    const commandComplete = await this._nextMessage();
    await this._waitForReadyForQuery();
    
    return {
      columns: columnFormats.map((_, i) => `col_${i}`),
      rows,
      rowCount: rows.length,
      commandTag: commandComplete.payload.toString('utf8')
    };
  }

  /**
   * Handle COPY FROM (COPY ... FROM STDIN)
   */
  async _handleCopyIn(columnFormats) {
    // This would be used for bulk insert
    // For now, return a helper that allows sending data
    return {
      writeRow: (row) => this._sendCopyData(row, columnFormats),
      complete: () => this._sendCopyDone(),
      cancel: (msg) => this._sendCopyFail(msg)
    };
  }

  /**
   * Parse COPY data row (text format)
   */
  _parseCopyDataRow(payload, columnFormats) {
    // Text format: tab-separated values, newline terminated
    const text = payload.toString('utf8').trimEnd();
    const values = text.split('\t');
    const row = {};
    values.forEach((v, i) => {
      row[i] = v === '\\N' ? null : v;
    });
    return row;
  }

  /**
   * Send COPY data row
   * @param {Array|object} row - Array of values (text format) or object keyed
   *   by column name (CSV format).
   * @param {number[]} columnFormats - Per-column format codes from the server
   * @param {object} [options] - { format: 'text' | 'csv', columns: string[] }
   */
  _sendCopyData(row, columnFormats, options = {}) {
    const isCsv = options.format === 'csv';
    const columns = options.columns || (row && !Array.isArray(row) ? Object.keys(row) : null);

    if (isCsv) {
      // CSV format: comma separated, values quoted when needed.
      const list = columns || columnFormats.map((_, i) => i);
      const values = list.map((col, idx) => {
        const val = Array.isArray(row) ? row[idx] : row[col];
        if (val === null || val === undefined) return '';
        const str = String(val);
        if (/[",\n\r]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
        return str;
      });
      const text = values.join(',') + '\n';
      this._sendMessage(MSG_COPY_DATA, Buffer.from(text, 'utf8'));
      return;
    }

    // Text format: tab-separated values, newline terminated
    const values = columnFormats.map((_, i) => {
      const val = Array.isArray(row) ? row[i] : (columns ? row[columns[i]] : row[i]);
      if (val === null || val === undefined) return '\\N';
      return String(val)
        .replace(/\\/g, '\\\\')
        .replace(/\t/g, '\\t')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r');
    });
    const text = values.join('\t') + '\n';
    this._sendMessage(MSG_COPY_DATA, Buffer.from(text, 'utf8'));
  }

  /**
   * Send COPY done
   */
  _sendCopyDone() {
    this._sendMessage(MSG_COPY_DONE, Buffer.alloc(0));
  }

  /**
   * Send COPY fail
   */
  _sendCopyFail(message) {
    this._sendMessage(MSG_COPY_FAIL, Buffer.from(message + '\0', 'utf8'));
  }

  /**
   * Execute COPY TO STDOUT (export)
   * @param {string} sql - COPY ... TO STDOUT query
   * @param {object} [options] - { format: 'text' | 'csv' }
   * @returns {Promise<object>} Result with rows as CSV data
   */
  async copyTo(sql, options = {}) {
    if (!this.connected) await this.connect();
    const result = await this._simpleQuery(sql);
    if (options.format === 'csv' && result && Array.isArray(result.rows)) {
      result.csv = this._rowsToCsv(result.rows);
    }
    return result;
  }

  /**
   * Serialize COPY rows to CSV text.
   * @param {object[]} rows - Rows keyed by column name
   * @returns {string} CSV text with a trailing newline
   */
  _rowsToCsv(rows) {
    if (!rows.length) return '';
    const columns = Object.keys(rows[0]);
    const escape = (value) => {
      if (value === null || value === undefined) return '';
      const str = String(value);
      if (/[",\n\r]/.test(str)) return '"' + str.replace(/"/g, '""') + '"';
      return str;
    };
    const lines = [columns.join(',')];
    for (const row of rows) {
      lines.push(columns.map((col) => escape(row[col])).join(','));
    }
    return lines.join('\n') + '\n';
  }

  /**
   * Execute COPY FROM STDIN (import)
   * @param {string} sql - COPY ... FROM STDIN query
   * @param {Function|Iterable} dataProvider - Async function that yields rows,
   *   or an iterable of rows. Rows may be arrays (text format) or objects
   *   (CSV format, keyed by column name).
   * @param {object} [options] - { format: 'text' | 'csv', columns: string[] }
   * @returns {Promise<object>} Result with row count
   */
  async copyFrom(sql, dataProvider, options = {}) {
    if (!this.connected) await this.connect();

    // Start COPY
    this._sendMessage(MSG_QUERY, Buffer.from(sql, 'utf8'));

    // Wait for CopyInResponse
    let msg = await this._nextMessage();
    if (msg.tag !== MSG_COPY_IN_RESPONSE) {
      if (msg.tag === MSG_ERROR_RESPONSE) {
        const error = this._parseErrorResponse(msg.payload);
        throw new DatabaseDriverError(error.message, error.code);
      }
      throw new DatabaseDriverError('Expected CopyInResponse', 'PROTOCOL_ERROR');
    }

    const format = msg.payload[0];
    const columnCount = msg.payload.readInt16BE(1);
    const columnFormats = [];
    let offset = 3;
    for (let i = 0; i < columnCount; i++) {
      columnFormats.push(msg.payload.readInt16BE(offset));
      offset += 2;
    }

    // Send data rows
    const source = typeof dataProvider === 'function' ? dataProvider() : dataProvider;
    for await (const row of source) {
      this._sendCopyData(row, columnFormats, options);
    }

    // Complete copy
    this._sendCopyDone();

    // Wait for CommandComplete and ReadyForQuery
    const commandComplete = await this._nextMessage();
    await this._waitForReadyForQuery();

    const tag = commandComplete.payload.toString('utf8');
    const match = tag.match(/COPY\s+(\d+)/);

    return {
      columns: [],
      rows: [],
      rowCount: match ? parseInt(match[1], 10) : 0,
      commandTag: tag
    };
  }

  /**
   * Execute extended query (Parse/Bind/Execute/Sync)
   */
  async _extendedQuery(sql, params = []) {
    const statementName = `stmt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const portalName = `portal_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    
    // Parse
    const parsePayload = Buffer.concat([
      Buffer.from(statementName + '\0', 'utf8'),
      Buffer.from(sql + '\0', 'utf8'),
      writeInt16BE(params.length),
      ...params.map(() => writeInt32BE(0)) // parameter type OIDs (0 = auto)
    ]);
    this._sendMessage(MSG_PARSE, parsePayload);
    
    // Wait for ParseComplete
    let msg = await this._nextMessage();
    if (msg.tag !== MSG_PARSE_COMPLETE) {
      if (msg.tag === MSG_ERROR_RESPONSE) {
        const error = this._parseErrorResponse(msg.payload);
        throw new DatabaseDriverError(error.message, error.code);
      }
      throw new DatabaseDriverError('Expected ParseComplete', 'PROTOCOL_ERROR');
    }
    
    // Bind
    const bindPayload = Buffer.concat([
      Buffer.from(portalName + '\0', 'utf8'),
      Buffer.from(statementName + '\0', 'utf8'),
      writeInt16BE(params.length),
      ...params.map(param => {
        if (param === null || param === undefined) {
          return Buffer.concat([writeInt32BE(-1)]); // NULL
        }
        const str = String(param);
        return Buffer.concat([writeInt32BE(Buffer.byteLength(str)), Buffer.from(str, 'utf8')]);
      }),
      writeInt16BE(1), // result format: 1 = text
      Buffer.from([0x00]) // format codes (all text)
    ]);
    this._sendMessage(MSG_BIND, bindPayload);
    
    // Wait for BindComplete
    msg = await this._nextMessage();
    if (msg.tag !== MSG_BIND_COMPLETE) {
      if (msg.tag === MSG_ERROR_RESPONSE) {
        const error = this._parseErrorResponse(msg.payload);
        throw new DatabaseDriverError(error.message, error.code);
      }
      throw new DatabaseDriverError('Expected BindComplete', 'PROTOCOL_ERROR');
    }
    
    // Execute
    const executePayload = Buffer.concat([
      Buffer.from(portalName + '\0', 'utf8'),
      writeInt32BE(0) // max rows (0 = all)
    ]);
    this._sendMessage(MSG_EXECUTE, executePayload);
    
    // Flush and Sync
    this._sendMessage(MSG_FLUSH, Buffer.alloc(0));
    this._sendMessage(MSG_SYNC, Buffer.alloc(0));
    
    return this._readQueryResponse();
  }

  /**
   * List all tables in the database
   */
  async listTables() {
    if (!this.connected) await this.connect();
    
    const sql = `
      SELECT table_schema || '.' || table_name as table_name
      FROM information_schema.tables
      WHERE table_type = 'BASE TABLE'
        AND table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY table_schema, table_name
    `;
    
    const result = await this.query(sql);
    return result.rows.map(row => row.table_name);
  }

  /**
   * Execute a SQL query
   */
  async query(sql, params = []) {
    if (!this.connected) await this.connect();
    
    if (params.length > 0) {
      return this._extendedQuery(sql, params);
    } else {
      return this._simpleQuery(sql);
    }
  }

  /**
   * Close the database connection
   */
  async close() {
    if (this.closed) return;
    
    try {
      this._sendMessage(MSG_TERMINATE, Buffer.alloc(0));
    } catch {
      // Ignore errors during close
    }
    
    this.socket.destroy();
    this.closed = true;
    this.connected = false;
  }
}

export default PostgresDriver;

/* ------------------------------------------------------------------------- *
 * Compatibility layer: PostgresWireDriver
 *
 * Main branch (US00114) shipped a `PostgresWireDriver` with a slightly
 * different result shape (columns as plain strings, `username` config key)
 * and it is used by tests/db/drivers/fake-servers.test.mjs. The richer
 * `PostgresDriver` above is the US00111 implementation; this class keeps
 * the older public API working so both sides of the merge are preserved.
 * ------------------------------------------------------------------------- */
// PostgreSQL protocol message types (frontend -> backend)
const WIRE_FE_PASSWORD = 'p';
const WIRE_FE_QUERY = 'Q';
const WIRE_FE_PARSE = 'P';
const WIRE_FE_BIND = 'B';
const WIRE_FE_EXECUTE = 'E';
const WIRE_FE_SYNC = 'S';
const WIRE_FE_TERMINATE = 'X';
const WIRE_FE_CLOSE = 'C';
const WIRE_FE_DESCRIBE = 'D';
const WIRE_FE_FLUSH = 'H';

// PostgreSQL protocol message types (backend -> frontend)
const WIRE_BE_AUTHENTICATION = 'R';
const WIRE_BE_BACKEND_KEY_DATA = 'K';
const WIRE_BE_PARAMETER_STATUS = 'S';
const WIRE_BE_READY_FOR_QUERY = 'Z';
const WIRE_BE_ROW_DESCRIPTION = 'T';
const WIRE_BE_DATA_ROW = 'D';
const WIRE_BE_COMMAND_COMPLETE = 'C';
const WIRE_BE_ERROR_RESPONSE = 'E';
const WIRE_BE_NOTICE_RESPONSE = 'N';
const WIRE_BE_PARAMETER_DESCRIPTION = 't';
const WIRE_BE_NO_DATA = 'n';
const WIRE_BE_BIND_COMPLETE = '2';
const WIRE_BE_PARSE_COMPLETE = '1';
const WIRE_BE_CLOSE_COMPLETE = '3';
const WIRE_BE_EMPTY_QUERY_RESPONSE = 'I';

// Authentication types
const WIRE_AUTH_OK = 0;
const WIRE_AUTH_CLEARTEXT_PASSWORD = 3;
const WIRE_AUTH_MD5_PASSWORD = 5;
const WIRE_AUTH_SASL = 10;
const WIRE_AUTH_SASL_CONTINUE = 11;
const WIRE_AUTH_SASL_FINAL = 12;

// Transaction status
const WIRE_TXN_IDLE = 'I';
const WIRE_TXN_IN_TRANSACTION = 'T';
const WIRE_TXN_FAILED = 'E';

/**
 * Write a PostgreSQL message with length prefix
 */
function wireWriteMessage(tag, payload) {
  const len = payload.length + 4;
  const buf = Buffer.alloc(1 + 4 + payload.length);
  buf[0] = tag.charCodeAt(0);
  buf.writeUInt32BE(len, 1);
  payload.copy(buf, 5);
  return buf;
}

/**
 * Write a startup message (no tag, length only)
 */
function wireWriteStartupMessage(payload) {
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
function wireReadMessage(buf, offset = 0) {
  if (buf.length < offset + 5) return null;
  const tag = buf[offset];
  const len = buf.readUInt32BE(offset + 1);
  if (buf.length < offset + 1 + len) return null;
  const payload = buf.subarray(offset + 5, offset + 1 + len);
  return { tag: String.fromCharCode(tag), payload, consumed: 1 + len };
}

/**
 * Build startup packet
 */
function wireBuildStartupPacket(user, database, options = {}) {
  const params = {
    user,
    database,
    client_encoding: 'UTF8',
    DateStyle: 'ISO, MDY',
    TimeZone: 'UTC',
    standard_conforming_strings: 'on',
    ...options,
  };
  
  const parts = [Buffer.from([0x00, 0x03, 0x00, 0x00])]; // Protocol version 3.0
  
  for (const [key, value] of Object.entries(params)) {
    parts.push(Buffer.from(key + '\0', 'utf8'));
    parts.push(Buffer.from(value + '\0', 'utf8'));
  }
  parts.push(Buffer.from([0x00])); // Terminator
  
  return Buffer.concat(parts);
}

/**
 * Compute MD5 password hash for PostgreSQL
 * Format: "md5" + md5(md5(password + username) + salt)
 */
function wireMd5Password(password, username, salt) {
  const inner = createHash('md5').update(password + username).digest('hex');
  const outer = createHash('md5').update(inner + salt.toString('hex')).digest('hex');
  return 'md5' + outer;
}

/**
 * Parse RowDescription message
 */
function wireParseRowDescription(payload) {
  const columns = [];
  let offset = 0;
  const numColumns = payload.readUInt16BE(offset);
  offset += 2;
  
  for (let i = 0; i < numColumns; i++) {
    const nameEnd = payload.indexOf(0x00, offset);
    const name = payload.toString('utf8', offset, nameEnd);
    offset = nameEnd + 1;
    
    // Skip: table OID (4), column attribute number (2), type OID (4), type size (2), type modifier (4), format (2)
    offset += 18;
    
    columns.push(name);
  }
  
  return columns;
}

/**
 * Parse DataRow message
 */
function wireParseDataRow(payload, columns) {
  const row = {};
  let offset = 0;
  const numFields = payload.readUInt16BE(offset);
  offset += 2;
  
  for (let i = 0; i < numFields; i++) {
    const len = payload.readInt32BE(offset);
    offset += 4;
    
    if (len === -1) {
      row[columns[i]] = null;
    } else {
      row[columns[i]] = payload.toString('utf8', offset, offset + len);
      offset += len;
    }
  }
  
  return row;
}

/**
 * Parse CommandComplete message
 */
function wireParseCommandComplete(payload) {
  return payload.toString('utf8').replace(/\0$/, '');
}

/**
 * Parse ErrorResponse message
 */
function wireParseErrorResponse(payload) {
  const error = {};
  let offset = 0;
  
  while (offset < payload.length) {
    const type = payload[offset++];
    if (type === 0) break;
    
    const nullPos = payload.indexOf(0x00, offset);
    if (nullPos === -1) break;
    
    const value = payload.toString('utf8', offset, nullPos);
    offset = nullPos + 1;
    
    switch (String.fromCharCode(type)) {
      case 'S': error.severity = value; break;
      case 'C': error.code = value; break;
      case 'M': error.message = value; break;
      case 'D': error.detail = value; break;
      case 'H': error.hint = value; break;
      case 'P': error.position = value; break;
      case 'W': error.where = value; break;
      case 'F': error.file = value; break;
      case 'L': error.line = value; break;
      case 'R': error.routine = value; break;
    }
  }
  
  return error;
}

/**
 * Parse ParameterStatus message
 */
function wireParseParameterStatus(payload) {
  const nullPos = payload.indexOf(0x00);
  const name = payload.toString('utf8', 0, nullPos);
  const value = payload.toString('utf8', nullPos + 1).replace(/\0$/, '');
  return { name, value };
}

/**
 * Parse BackendKeyData message
 */
function wireParseBackendKeyData(payload) {
  return {
    processId: payload.readUInt32BE(0),
    secretKey: payload.readUInt32BE(4),
  };
}

/**
 * Parse ReadyForQuery message
 */
function wireParseReadyForQuery(payload) {
  return String.fromCharCode(payload[0]);
}

/**
 * Parse Authentication message
 */
function wireParseAuthentication(payload) {
  const type = payload.readUInt32BE(0);
  const data = payload.subarray(4);
  return { type, data };
}

export class PostgresWireDriver extends DatabaseDriver {
  constructor(config = {}) {
    super();
    this.config = {
      host: '127.0.0.1',
      port: 5432,
      username: 'postgres',
      password: '',
      database: 'postgres',
      ...config,
    };
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.sequence = 0;
    this.waiters = [];
    this.pending = [];
    this.closed = false;
    this.columns = [];
    this.processId = 0;
    this.secretKey = 0;
    this.transactionStatus = WIRE_TXN_IDLE;
  }

  /**
   * Connect to PostgreSQL server
   */
  async connect(config = {}) {
    if (this.connected) {
      throw new DatabaseDriverError('Already connected', 'ALREADY_CONNECTED');
    }

    this.config = { ...this.config, ...config };
    const { host, port, username, password, database } = this.config;

    this.socket = new Socket();
    this.buffer = Buffer.alloc(0);
    this.waiters = [];
    this.pending = [];
    this.closed = false;
    this.sequence = 0;

    return new Promise((resolve, reject) => {
      this.socket.once('error', reject);
      this.socket.connect(port, host, async () => {
        try {
          this.socket.removeListener('error', reject);
          this.socket.on('error', (err) => {
            for (const waiter of this.waiters.splice(0)) {
              waiter({ error: err });
            }
          });
          this.socket.on('close', () => {
            this.closed = true;
            for (const waiter of this.waiters.splice(0)) {
              waiter({ error: new Error('connection closed by server') });
            }
          });
          this.socket.on('data', (chunk) => this.handleData(chunk));

          // Send startup packet
          const startup = wireBuildStartupPacket(username, database);
          this.socket.write(wireWriteStartupMessage(startup));

          // Wait for authentication request
          const authMsg = await this.nextMessage();
          await this.handleAuthentication(authMsg, password);

          // Wait for ReadyForQuery
          await this.waitForReadyForQuery();

          this.connected = true;
          resolve(this);
        } catch (err) {
          reject(err);
        }
      });
    });
  }

  handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    
    for (;;) {
      const msg = wireReadMessage(this.buffer);
      if (!msg) return;
      
      this.buffer = this.buffer.subarray(msg.consumed);
      const waiter = this.waiters.shift();
      if (waiter) {
        waiter({ tag: msg.tag, payload: msg.payload });
      } else {
        this.pending.push({ tag: msg.tag, payload: msg.payload });
      }
    }
  }

  nextMessage() {
    const ready = this.pending.shift();
    if (ready) return Promise.resolve(ready);
    return new Promise((resolve, reject) => {
      this.waiters.push((msg) => (msg.error ? reject(msg.error) : resolve(msg)));
    });
  }

  sendMessage(tag, payload) {
    this.socket.write(wireWriteMessage(tag, payload));
  }

  async handleAuthentication(authMsg, password) {
    const { type, data } = wireParseAuthentication(authMsg.payload);
    
    switch (type) {
      case WIRE_AUTH_OK:
        // Trust authentication - already authenticated, proceed to startup messages
        return;
        
      case WIRE_AUTH_MD5_PASSWORD: {
        const salt = data.subarray(0, 4);
        const md5Pass = wireMd5Password(password, this.config.username, salt);
        const payload = Buffer.from(md5Pass + '\0', 'utf8');
        this.sendMessage(WIRE_FE_PASSWORD, payload);
        break;
      }
      
      case WIRE_AUTH_CLEARTEXT_PASSWORD: {
        const payload = Buffer.from(password + '\0', 'utf8');
        this.sendMessage(WIRE_FE_PASSWORD, payload);
        break;
      }
      
      case WIRE_AUTH_SASL:
      case WIRE_AUTH_SASL_CONTINUE:
      case WIRE_AUTH_SASL_FINAL:
        // For testing, we don't implement SASL
        throw new DatabaseDriverError('SASL authentication not supported', 'AUTH_NOT_SUPPORTED');
        
      default:
        throw new DatabaseDriverError(`Unsupported authentication type: ${type}`, 'AUTH_NOT_SUPPORTED');
    }
    
    // Wait for AuthenticationOk or ErrorResponse (for non-trust auth)
    const msg = await this.nextMessage();
    if (msg.tag === WIRE_BE_ERROR_RESPONSE) {
      const error = wireParseErrorResponse(msg.payload);
      throw new DatabaseDriverError(error.message || 'Authentication failed', error.code || 'AUTH_FAILED');
    }
    if (msg.tag !== WIRE_BE_AUTHENTICATION) {
      throw new DatabaseDriverError('Expected AuthenticationOk', 'PROTOCOL_ERROR');
    }
    const authResult = wireParseAuthentication(msg.payload);
    if (authResult.type !== WIRE_AUTH_OK) {
      throw new DatabaseDriverError('Authentication failed', 'AUTH_FAILED');
    }
  }

  async waitForReadyForQuery() {
    for (;;) {
      const msg = await this.nextMessage();
      switch (msg.tag) {
        case WIRE_BE_PARAMETER_STATUS:
          wireParseParameterStatus(msg.payload);
          break;
        case WIRE_BE_BACKEND_KEY_DATA:
          const keys = wireParseBackendKeyData(msg.payload);
          this.processId = keys.processId;
          this.secretKey = keys.secretKey;
          break;
        case WIRE_BE_READY_FOR_QUERY:
          this.transactionStatus = wireParseReadyForQuery(msg.payload);
          return;
        case WIRE_BE_ERROR_RESPONSE:
          const error = wireParseErrorResponse(msg.payload);
          throw new DatabaseDriverError(error.message || 'Server error', error.code || 'SERVER_ERROR');
        case WIRE_BE_NOTICE_RESPONSE:
          // Ignore notices
          break;
        default:
          // Ignore other messages during startup
          break;
      }
    }
  }

  /**
   * Execute a simple query
   */
  async query(sql, params = []) {
    this._checkConnected();
    
    if (params.length > 0) {
      // Use extended query protocol for parameterized queries
      return this.queryExtended(sql, params);
    }
    
    // Simple query protocol
    this.sendMessage(WIRE_FE_QUERY, Buffer.from(sql + '\0', 'utf8'));
    
    const result = await this.readQueryResult();
    return result;
  }

  /**
   * Execute extended query (Parse/Bind/Execute/Sync)
   */
  async queryExtended(sql, params) {
    this._checkConnected();
    
    const statementName = `stmt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const portalName = `portal_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    // Parse
    let parsePayload = Buffer.concat([
      Buffer.from(statementName + '\0', 'utf8'),
      Buffer.from(sql + '\0', 'utf8'),
      Buffer.alloc(2), // num params = 0 (we'll infer from params)
    ]);
    // Write param count
    parsePayload.writeUInt16BE(params.length, parsePayload.length - 2);
    // Param OIDs (all 0 = unspecified)
    for (let i = 0; i < params.length; i++) {
      const oidBuf = Buffer.alloc(4);
      oidBuf.writeUInt32BE(0, 0);
      parsePayload = Buffer.concat([parsePayload, oidBuf]);
    }
    this.sendMessage(WIRE_FE_PARSE, parsePayload);
    
    // Wait for ParseComplete
    let msg = await this.nextMessage();
    if (msg.tag === WIRE_BE_ERROR_RESPONSE) {
      const error = wireParseErrorResponse(msg.payload);
      throw new DatabaseDriverError(error.message || 'Parse failed', error.code || 'PARSE_FAILED');
    }
    if (msg.tag !== WIRE_BE_PARSE_COMPLETE) {
      throw new DatabaseDriverError('Expected ParseComplete', 'PROTOCOL_ERROR');
    }
    
    // Bind
    let bindPayload = Buffer.concat([
      Buffer.from(portalName + '\0', 'utf8'),
      Buffer.from(statementName + '\0', 'utf8'),
      Buffer.from([0x00, 0x00]), // num param formats = 0
      Buffer.alloc(2), // num params
    ]);
    bindPayload.writeUInt16BE(params.length, bindPayload.length - 2);
    
    for (const param of params) {
      if (param === null) {
        bindPayload = Buffer.concat([bindPayload, Buffer.from([0xff, 0xff, 0xff, 0xff])]);
      } else {
        const str = String(param);
        const buf = Buffer.from(str, 'utf8');
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(buf.length, 0);
        bindPayload = Buffer.concat([bindPayload, lenBuf, buf]);
      }
    }
    
    bindPayload = Buffer.concat([bindPayload, Buffer.from([0x00, 0x00])]); // num result formats = 0
    this.sendMessage(WIRE_FE_BIND, bindPayload);
    
    // Wait for BindComplete
    msg = await this.nextMessage();
    if (msg.tag === WIRE_BE_ERROR_RESPONSE) {
      const error = wireParseErrorResponse(msg.payload);
      throw new DatabaseDriverError(error.message || 'Bind failed', error.code || 'BIND_FAILED');
    }
    if (msg.tag !== WIRE_BE_BIND_COMPLETE) {
      throw new DatabaseDriverError('Expected BindComplete', 'PROTOCOL_ERROR');
    }
    
    // Execute
    const executePayload = Buffer.concat([
      Buffer.from(portalName + '\0', 'utf8'),
      Buffer.alloc(4), // max rows = 0 (no limit)
    ]);
    executePayload.writeUInt32BE(0, portalName.length + 1);
    this.sendMessage(WIRE_FE_EXECUTE, executePayload);
    
    // Read result
    const result = await this.readQueryResult();
    
    // Sync
    this.sendMessage(WIRE_FE_SYNC, Buffer.alloc(0));
    await this.waitForReadyForQuery();
    
    // Close statement and portal
    const closePayload = Buffer.concat([
      Buffer.from([0x53]), // 'S' for statement
      Buffer.from(statementName + '\0', 'utf8'),
    ]);
    this.sendMessage(WIRE_FE_CLOSE, closePayload);
    msg = await this.nextMessage();
    if (msg.tag !== WIRE_BE_CLOSE_COMPLETE) {
      // Ignore
    }
    
    const closePortalPayload = Buffer.concat([
      Buffer.from([0x50]), // 'P' for portal
      Buffer.from(portalName + '\0', 'utf8'),
    ]);
    this.sendMessage(WIRE_FE_CLOSE, closePortalPayload);
    msg = await this.nextMessage();
    if (msg.tag !== WIRE_BE_CLOSE_COMPLETE) {
      // Ignore
    }
    
    return result;
  }

  /**
   * Read query result (handles both simple and extended query results)
   */
  async readQueryResult() {
    this.columns = [];
    const rows = [];
    let commandTag = '';
    
    for (;;) {
      const msg = await this.nextMessage();
      
      switch (msg.tag) {
        case WIRE_BE_ROW_DESCRIPTION:
          this.columns = wireParseRowDescription(msg.payload);
          break;
          
        case WIRE_BE_DATA_ROW:
          if (this.columns.length > 0) {
            rows.push(wireParseDataRow(msg.payload, this.columns));
          }
          break;
          
        case WIRE_BE_COMMAND_COMPLETE:
          commandTag = wireParseCommandComplete(msg.payload);
          break;
          
        case WIRE_BE_READY_FOR_QUERY:
          this.transactionStatus = wireParseReadyForQuery(msg.payload);
          return {
            columns: this.columns,
            rows,
            rowCount: rows.length,
            commandTag,
          };
          
        case WIRE_BE_ERROR_RESPONSE:
          const error = wireParseErrorResponse(msg.payload);
          // Read ReadyForQuery after error
          await this.waitForReadyForQuery();
          throw new DatabaseDriverError(error.message || 'Query failed', error.code || 'QUERY_FAILED');
          
        case WIRE_BE_EMPTY_QUERY_RESPONSE:
          // Empty query (e.g., semicolon only)
          break;
          
        case WIRE_BE_NO_DATA:
          // No data returned
          break;
          
        case WIRE_BE_PARAMETER_STATUS:
        case WIRE_BE_NOTICE_RESPONSE:
          // Ignore
          break;
          
        default:
          // Ignore unknown messages
          break;
      }
    }
  }

  /**
   * List tables in the database
   */
  async listTables() {
    this._checkConnected();
    const result = await this.query(`
      SELECT tablename FROM pg_tables 
      WHERE schemaname = 'public' 
      ORDER BY tablename
    `);
    return result.rows.map(r => r.tablename);
  }

  /**
   * Close the connection
   */
  async close() {
    if (this.closed) return;
    
    try {
      this.sendMessage(WIRE_FE_TERMINATE, Buffer.alloc(0));
    } catch {
      // Ignore
    }
    
    this.closed = true;
    this.connected = false;
    
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }

  _checkConnected() {
    if (!this.connected || this.closed) {
      throw new DatabaseDriverError('Not connected to database', 'NOT_CONNECTED');
    }
  }

  isConnected() {
    return this.connected && !this.closed;
  }
}

/**
 * Factory function to create a PostgresWireDriver
 */
export function createPostgresWireDriver(config = {}) {
  return new PostgresWireDriver(config);
}
