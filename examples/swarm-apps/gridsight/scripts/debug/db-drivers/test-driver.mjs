import { createServer } from 'node:net';
import { PostgresDriver } from '../../../src/db/drivers/postgres-driver.mjs';
import { createHash, createHmac, randomBytes } from 'node:crypto';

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

  processClientFirstMessage(clientFirstMessage) {
    const parts = clientFirstMessage.split(',');
    const nPart = parts.find(p => p.startsWith('n='));
    const rPart = parts.find(p => p.startsWith('r='));
    
    if (!nPart || !rPart) {
      throw new Error('Invalid client-first-message');
    }
    
    this.clientNonce = rPart.slice(2);
    this.clientFirstMessageBare = `n=,r=${this.clientNonce}`;
    
    this.saltedPassword = hi(this.password, this.salt, this.iterations);
    this.clientKey = hmacSha256(this.saltedPassword, 'Client Key');
    this.storedKey = sha256(this.clientKey);
    this.serverKey = hmacSha256(this.saltedPassword, 'Server Key');
    
    this.serverFirstMessage = `r=${this.clientNonce}${this.serverNonce},s=${this.salt.toString('base64')},i=${this.iterations}`;
    
    return this.serverFirstMessage;
  }

  processClientFinalMessage(clientFinalMessage) {
    this.clientFinalMessage = clientFinalMessage;
    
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
    const clientFinalMessageWithoutProof = clientFinalMessage.substring(0, clientFinalMessage.lastIndexOf(',p='));
    
    this.authMessage = `${this.clientFirstMessageBare},${this.serverFirstMessage},${clientFinalMessageWithoutProof}`;
    
    const clientSignature = hmacSha256(this.storedKey, this.authMessage);
    
    const expectedProof = Buffer.alloc(this.clientKey.length);
    for (let i = 0; i < this.clientKey.length; i++) {
      expectedProof[i] = this.clientKey[i] ^ clientSignature[i];
    }
    
    if (!clientProof.equals(expectedProof)) {
      throw new Error('Invalid client proof');
    }
    
    const serverSignature = hmacSha256(this.serverKey, this.authMessage);
    
    return serverSignature.toString('base64');
  }
}

const server = createServer((socket) => {
  console.log('Server: client connected');
  let buffer = Buffer.alloc(0);
  let state = 'startup';
  let scramServer = null;
  
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    console.log('Server received:', chunk.length, 'bytes, total:', buffer.length, 'state:', state);
    
    // Process buffer
    while (buffer.length > 0) {
      if (state === 'startup') {
        if (buffer.length >= 4) {
          const length = buffer.readInt32BE(0);
          console.log('Startup message length:', length, 'buffer.length:', buffer.length);
          if (buffer.length >= length) {
            const payload = buffer.subarray(4, length);
            console.log('Startup payload:', payload.toString('hex'));
            buffer = buffer.subarray(length);
            
            // Send SASL auth request
            const mech = Buffer.from('SCRAM-SHA-256\0\0', 'utf8');
            const payloadLen = 4 + mech.length;
            const totalLen = 4 + payloadLen;
            
            const authMsg = Buffer.alloc(1 + 4 + payloadLen);
            authMsg[0] = 0x52;
            authMsg.writeInt32BE(totalLen, 1);
            authMsg.writeInt32BE(10, 5);
            mech.copy(authMsg, 9);
            
            console.log('Sending auth:', authMsg.toString('hex'), 'length:', totalLen);
            socket.write(authMsg);
            state = 'sasl_initial';
          }
        }
      } else if (state === 'sasl_initial') {
        if (buffer.length >= 5) {
          const tag = String.fromCharCode(buffer[0]);
          const length = buffer.readInt32BE(1);
          console.log('SASL message tag:', tag, 'length:', length);
          if (buffer.length >= 1 + length) {
            const payload = buffer.subarray(5, 1 + length);
            console.log('SASL payload:', payload.toString('hex'));
            buffer = buffer.subarray(1 + length);
            
            // Parse mechanism and client-first-message
            const mechEnd = payload.indexOf(0x00);
            if (mechEnd > 0) {
              const mechanism = payload.toString('utf8', 0, mechEnd);
              console.log('Mechanism:', mechanism);
              if (mechanism === 'SCRAM-SHA-256') {
                // Skip mechanism name + null terminator + 4-byte length
                const clientFirstMessage = payload.toString('utf8', mechEnd + 1 + 4);
                console.log('Client first message:', clientFirstMessage);
                
                // Create SCRAM server
                scramServer = new ScramSha256Server('test');
                
                const serverFirstMessage = scramServer.processClientFirstMessage(clientFirstMessage);
                console.log('Server first message:', serverFirstMessage);
                
                // Send SASL continue
                const saslContinue = Buffer.alloc(1 + 4 + 4 + Buffer.byteLength(serverFirstMessage));
                saslContinue[0] = 0x52;
                saslContinue.writeInt32BE(4 + 4 + Buffer.byteLength(serverFirstMessage), 1);
                saslContinue.writeInt32BE(11, 5);
                Buffer.from(serverFirstMessage, 'utf8').copy(saslContinue, 9);
                
                console.log('Sending SASL continue:', saslContinue.toString('hex'));
                socket.write(saslContinue);
                state = 'sasl_continue';
              }
            }
          }
        }
      } else if (state === 'sasl_continue') {
        if (buffer.length >= 5) {
          const tag = String.fromCharCode(buffer[0]);
          const length = buffer.readInt32BE(1);
          console.log('SASL final message tag:', tag, 'length:', length);
          if (buffer.length >= 1 + length) {
            const payload = buffer.subarray(5, 1 + length);
            console.log('SASL final payload:', payload.toString('hex'));
            buffer = buffer.subarray(1 + length);
            
            // Skip 4-byte length prefix
            const clientFinalMessage = payload.toString('utf8', 4);
            console.log('Client final message:', clientFinalMessage);
            
            const serverSignature = scramServer.processClientFinalMessage(clientFinalMessage);
            console.log('Server signature:', serverSignature);
            
            // Send SASL final
            const saslFinal = Buffer.alloc(1 + 4 + 4 + Buffer.byteLength(serverSignature));
            saslFinal[0] = 0x52;
            saslFinal.writeInt32BE(4 + 4 + Buffer.byteLength(serverSignature), 1);
            saslFinal.writeInt32BE(12, 5);
            Buffer.from(serverSignature, 'utf8').copy(saslFinal, 9);
            
            socket.write(saslFinal);
            
            // Send parameter status, backend key data, ready for query
            // ParameterStatus: 'S' + length(4) + 'server_version\0' + '16.0\0'
            const paramStatusPayload = Buffer.concat([
              Buffer.from('server_version\0', 'utf8'),
              Buffer.from('16.0\0', 'utf8')
            ]);
            const paramStatus = Buffer.alloc(1 + 4 + paramStatusPayload.length);
            paramStatus[0] = 0x53; // 'S'
            paramStatus.writeInt32BE(4 + paramStatusPayload.length, 1);
            paramStatusPayload.copy(paramStatus, 5);
            socket.write(paramStatus);
            
            // BackendKeyData: 'K' + length(4) + pid(4) + secret(4)
            const backendKey = Buffer.alloc(1 + 4 + 8);
            backendKey[0] = 0x4b; // 'K'
            backendKey.writeInt32BE(12, 1); // length = 4 + 8
            backendKey.writeInt32BE(12345, 5); // pid
            backendKey.writeInt32BE(67890, 9); // secret
            socket.write(backendKey);
            
            // ReadyForQuery: 'Z' + length(4) + status(1)
            const readyForQuery = Buffer.alloc(1 + 4 + 1);
            readyForQuery[0] = 0x5a; // 'Z'
            readyForQuery.writeInt32BE(5, 1); // length = 4 + 1
            readyForQuery[5] = 0x49; // 'I' = idle
            socket.write(readyForQuery);
            
            console.log('Sent ready for query');
            state = 'ready';
          }
        }
      } else {
        console.log('Unknown state, breaking');
        break;
      }
    }
  });
});

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  console.log('Server listening on port', port);
  
  const driver = new PostgresDriver({
    host: '127.0.0.1',
    port,
    user: 'test',
    password: 'test',
    database: 'test',
    ssl: false
  });
  
  // Add some debug logging
  const originalProcessAuth = driver._processAuthentication;
  driver._processAuthentication = async function() {
    console.log('Driver: _processAuthentication called');
    try {
      const result = await originalProcessAuth.call(this);
      console.log('Driver: _processAuthentication returned');
      return result;
    } catch (e) {
      console.log('Driver: _processAuthentication error:', e.message);
      throw e;
    }
  };
  
  const originalProcessBuffer = driver._processBuffer;
  driver._processBuffer = function() {
    console.log('Driver: _processBuffer called, buffer length:', this.buffer.length);
    const result = originalProcessBuffer.call(this);
    console.log('Driver: _processBuffer done, buffer length:', this.buffer.length, 'waiters:', this.waiters.length, 'pending:', this.pending.length);
    return result;
  };
  
  const originalNextMessage = driver._nextMessage;
  driver._nextMessage = async function() {
    console.log('Driver: _nextMessage called, pending:', this.pending.length, 'waiters:', this.waiters.length);
    const result = await originalNextMessage.call(this);
    console.log('Driver: _nextMessage got:', result?.tag, result?.payload?.length);
    return result;
  };
  
  try {
    console.log('Driver: calling connect()');
    await driver.connect({ connectTimeout: 5000 });
    console.log('Driver: Connected!');
  } catch (e) {
    console.log('Driver: Error:', e.message);
  }
  
  await driver.close();
  await new Promise((resolve) => server.close(resolve));
});