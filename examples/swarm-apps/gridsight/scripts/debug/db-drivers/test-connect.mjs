import { PostgresDriver } from '../../../src/db/drivers/postgres-driver.mjs';
import { startFakePgServer, createTestHandler } from '../../../tests/db/drivers/postgres-driver.test.mjs';

const USER = 'gridsight';
const PASSWORD = 's3cret-pass';
const DATABASE = 'gridsight_test';

async function main() {
  console.log('Starting fake server...');
  const server = await startFakePgServer(createTestHandler());
  console.log('Fake server started on port', server.port);
  
  const driver = new PostgresDriver({
    host: '127.0.0.1',
    port: server.port,
    user: USER,
    password: PASSWORD,
    database: DATABASE,
    ssl: false
  });
  
  // Add debug logging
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
    await driver.connect({ connectTimeout: 10000 });
    console.log('Driver: Connected!');
  } catch (e) {
    console.log('Driver: Error:', e.message);
  }
  
  console.log('Closing server...');
  await driver.close();
  for (const socket of server.sockets.keys()) socket.destroy();
  await new Promise((resolve) => server.server.close(resolve));
  console.log('Done');
}

main().catch(console.error);