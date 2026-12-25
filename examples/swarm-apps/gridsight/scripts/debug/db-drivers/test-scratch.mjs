import { createServer } from 'node:net';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { PostgresDriver } from '../../../src/db/drivers/postgres-driver.mjs';

function hi(password, salt, iterations) {
  let u = createHmac('sha256', password).update(Buffer.concat([salt, Buffer.from([0, 0, 0, 1])])).digest();
  let result = Buffer.from(u);
  for (let i = 1; i < iterations; i++) {
    u = createHmac('sha256', password).update(u).digest();
    for (let j = 0; j < u.length; j++) result[j] ^= u[j];
  }
  return result;
}

const server = createServer((socket) => {
  console.log('Server: client connected');
  let buffer = Buffer.alloc(0);
  let state = 'startup';
  let clientNonce = '';
  let serverFirstMessage = '';
  let clientFirstMessageBare = '';
  let saltedPassword = null;
  let serverKey = null;
  
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    console.log('Server received:', chunk.length, 'bytes, total:', buffer.length, 'state:', state);
    
    if (state === 'startup') {
      if (buffer.length >= 4) {
        const length = buffer.readInt32BE(0);
        if (buffer.length >= length) {
          const payload = buffer.subarray(4, length);
          buffer = buffer.subarray(length);
          
          const mech = Buffer.from('SCRAM-SHA-256\0\0', 'utf8');
          const payloadLen = 4 + mech.length;
          const totalLen = 4 + payloadLen;
          
          const authMsg = Buffer.alloc(1 + 4 + payloadLen);
          authMsg[0] = 0x52;
          authMsg.writeInt32BE(totalLen, 1);
          authMsg.writeInt32BE(10, 5);
          mech.copy(authMsg, 9);
          
          socket.write(authMsg);
          state = 'sasl_initial';
        }
      }
    } else if (state === 'sasl_initial') {
      if (buffer.length >= 5) {
        const tag = String.fromCharCode(buffer[0]);
        const length = buffer.readInt32BE(1);
        if (buffer.length >= 1 + length) {
          const payload = buffer.subarray(5, 1 + length);
          buffer = buffer.subarray(1 + length);
          
          const mechEnd = payload.indexOf(0x00);
          if (mechEnd > 0) {
            const mechanism = payload.toString('utf8', 0, mechEnd);
            if (mechanism === 'SCRAM-SHA-256') {
              const clientFirstMessage = payload.toString('utf8', mechEnd + 1 + 4);
              console.log('Client first message:', clientFirstMessage);
              
              // Extract client nonce
              const rMatch = clientFirstMessage.match(/r=([^,]+)/);
              if (rMatch) {
                clientNonce = rMatch[1];
              }
              clientFirstMessageBare = 'n=,r=' + clientNonce;
              
              // Server nonce should START with client nonce
              const serverNonce = clientNonce + 'server123456789012';
              serverFirstMessage = 'r=' + serverNonce + ',s=QSXCR+Q6sek8bf92,i=4096';
              
              // Compute salted password
              const salt = Buffer.from('QSXCR+Q6sek8bf92', 'base64');
              saltedPassword = hi('test', salt, 4096);
              
              // ServerKey = HMAC(SaltedPassword, 'Server Key')
              serverKey = createHmac('sha256', saltedPassword).update('Server Key').digest();
              
              const saslContinue = Buffer.alloc(1 + 4 + 4 + Buffer.byteLength(serverFirstMessage));
              saslContinue[0] = 0x52;
              saslContinue.writeInt32BE(4 + 4 + Buffer.byteLength(serverFirstMessage), 1);
              saslContinue.writeInt32BE(11, 5);
              Buffer.from(serverFirstMessage, 'utf8').copy(saslContinue, 9);
              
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
        if (buffer.length >= 1 + length) {
          const payload = buffer.subarray(5, 1 + length);
          buffer = buffer.subarray(1 + length);
          
          const clientFinalMessage = payload.toString('utf8', 4);
          console.log('Client final message:', clientFinalMessage);
          
          // Build auth message
          const clientFinalMessageWithoutProof = clientFinalMessage.substring(0, clientFinalMessage.lastIndexOf(',p='));
          const authMessage = clientFirstMessageBare + ',' + serverFirstMessage + ',' + clientFinalMessageWithoutProof;
          console.log('Auth message:', authMessage);
          
          // ServerSignature = HMAC(ServerKey, AuthMessage)
          const serverSignature = createHmac('sha256', serverKey).update(authMessage).digest().toString('base64');
          console.log('Server signature:', serverSignature);
          
          const saslFinal = Buffer.alloc(1 + 4 + 4 + Buffer.byteLength(serverSignature));
          saslFinal[0] = 0x52;
          saslFinal.writeInt32BE(4 + 4 + Buffer.byteLength(serverSignature), 1);
          saslFinal.writeInt32BE(12, 5);
          Buffer.from(serverSignature, 'utf8').copy(saslFinal, 9);
          
          socket.write(saslFinal);
          
          // Send parameter status, backend key data, ready for query
          const paramStatus = Buffer.from([
            0x53, 0x00, 0x00, 0x00, 0x1a,
            0x73, 0x65, 0x72, 0x76, 0x65, 0x72, 0x5f, 0x76, 0x65, 0x72, 0x73, 0x69, 0x6f, 0x6e, 0x00,
            0x31, 0x36, 0x2e, 0x30, 0x00
          ]);
          socket.write(paramStatus);
          
          const backendKey = Buffer.from([
            0x4b, 0x00, 0x00, 0x00, 0x0c,
            0x00, 0x00, 0x30, 0x39,
            0x00, 0x00, 0x1a, 0x8a
          ]);
          socket.write(backendKey);
          
          const readyForQuery = Buffer.from([
            0x5a, 0x00, 0x00, 0x00, 0x05,
            0x49
          ]);
          socket.write(readyForQuery);
          
          console.log('Sent ready for query');
          state = 'ready';
        }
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
  
  try {
    await driver.connect({ connectTimeout: 5000 });
    console.log('Connected!');
  } catch (e) {
    console.log('Error:', e.message);
  }
  
  await driver.close();
  await new Promise((resolve) => server.close(resolve));
});