import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);

// Helper to make HTTP requests
function makeRequest(port, path = '/', method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: 'localhost',
        port: port,
        path: path,
        method: method,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, body: data }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

// Start the server before tests
let serverProcess;
let testPort = 4702;
let testFilePath;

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

  // Create a test text file
  const testDir = path.join(projectRoot, 'public');
  const testTxtPath = path.join(testDir, 'test.txt');
  await fs.promises.writeFile(testTxtPath, 'test content');
  testFilePath = testTxtPath;
});

after(async () => {
  if (serverProcess) {
    serverProcess.kill();
  }
  // Clean up test file
  if (testFilePath && fs.existsSync(testFilePath)) {
    fs.unlinkSync(testFilePath);
  }
});

describe('QuillDeck Static File Serving', () => {
  it('GET /test.txt returns 200 with correct Content-Type', async () => {
    const response = await makeRequest(testPort, '/test.txt');
    assert.strictEqual(response.status, 200);
    assert.strictEqual(
      response.headers['content-type'],
      'text/plain; charset=utf-8',
    );
  });

  it('GET /missing.js returns 404', async () => {
    const response = await makeRequest(testPort, '/missing.js');
    assert.strictEqual(response.status, 404);
  });

  it('Static HTML files load with correct Content-Type', async () => {
    const htmlPath = path.join(projectRoot, 'public', 'test.html');
    await fs.promises.writeFile(htmlPath, '<html><body>Hello</body></html>');
    try {
      const response = await makeRequest(testPort, '/test.html');
      assert.strictEqual(response.status, 200);
      assert.strictEqual(
        response.headers['content-type'],
        'text/html; charset=utf-8',
      );
    } finally {
      if (fs.existsSync(htmlPath)) {
        fs.unlinkSync(htmlPath);
      }
    }
  });

  it('API routes under /api/ are not intercepted by static handler', async () => {
    const response = await makeRequest(testPort, '/api/health');
    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.body, JSON.stringify({ status: 'ok' }));
  });
});
