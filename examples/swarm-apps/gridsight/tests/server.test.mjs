import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, startServer } from '../server.mjs';

describe('HTTP Server', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = await startServer(0); // Use port 0 to get a random available port
    const addr = server.address();
    baseUrl = `http://localhost:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test('GET /health returns 200 and correct JSON', async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(data, { status: 'ok' });
  });

  test('Unknown routes return 404', async () => {
    const response = await fetch(`${baseUrl}/unknown`);
    assert.equal(response.status, 404);
    const data = await response.json();
    assert.deepEqual(data, { status: 'error', message: 'not found' });
  });

  test('Server respects --port argument', async () => {
    // Start a new server on a specific port
    const testServer = await startServer(4701);
    const addr = testServer.address();
    assert.equal(addr.port, 4701);
    
    const response = await fetch(`http://localhost:4701/health`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(data, { status: 'ok' });
    
    await new Promise((resolve) => testServer.close(resolve));
  });
});