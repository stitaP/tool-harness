import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Project root = parent of tests/, so the test works in any worktree/clone.
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

// Helper to make HTTP requests
function makeRequest(port, path = '/health') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: 'localhost',
        port: port,
        path: path,
        method: 'GET',
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Start the server before tests
let serverProcess;
let testPort = 4702;

before(async () => {
  serverProcess = spawn('node', ['server.mjs', '--port', testPort.toString()], {
    cwd: projectRoot,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  // Wait for server to start by checking the port
  await new Promise((resolve, reject) => {
    const check = setInterval(() => {
      http
        .get({ hostname: 'localhost', port: testPort, path: '/health' }, () => {
          clearInterval(check);
          resolve();
        })
        .on('error', () => {
          // port not yet listening, continue checking
        });
    }, 100);

    // Timeout after 5 seconds
    setTimeout(() => {
      clearInterval(check);
      reject(new Error('Server failed to start'));
    }, 5000);
  });
});

after(() => {
  if (serverProcess) {
    serverProcess.kill();
  }
});

describe('QuillDeck Server', () => {
  it('GET /health returns 200 and correct JSON', async () => {
    const response = await makeRequest(testPort, '/health');
    assert.strictEqual(response.status, 200);
    const body = JSON.parse(response.body);
    assert.deepStrictEqual(body, { status: 'ok' });
  });

  it('GET / returns 200 with server message', async () => {
    const response = await makeRequest(testPort, '/');
    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.body, 'QuillDeck server running');
  });
});
