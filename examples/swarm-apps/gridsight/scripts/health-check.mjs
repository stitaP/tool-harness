#!/usr/bin/env node
// Health check script for GridSight server (US0104)
// Starts server, polls /health endpoint, validates response, shuts down

import { spawn } from 'node:child_process';
import { get } from 'node:http';

const PORT = 4700;
const TIMEOUT_MS = 10000;
const POLL_INTERVAL_MS = 100;

async function pollHealth() {
  return new Promise((resolve, reject) => {
    const url = `http://localhost:${PORT}/health`;
    const req = get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode === 200) {
          try {
            const body = JSON.parse(data);
            if (body.status === 'ok') {
              resolve(true);
            } else {
              reject(new Error(`Unexpected response body: ${data}`));
            }
          } catch (e) {
            reject(new Error(`Invalid JSON: ${data}`));
          }
        } else {
          reject(new Error(`Unexpected status: ${res.statusCode}`));
        }
      });
    });
    req.on('error', (e) => reject(e));
    req.setTimeout(1000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
  });
}

async function main() {
  // Start the server as a child process
  const server = spawn('node', ['server.mjs', '--port=4700'], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env }
  });

  let serverReady = false;
  let stderr = '';

  // Capture stderr for debugging
  server.stderr.on('data', (data) => {
    stderr += data.toString();
  });

  // Wait for server to be ready or timeout
  const startTime = Date.now();
  while (Date.now() - startTime < TIMEOUT_MS) {
    try {
      await pollHealth();
      serverReady = true;
      break;
    } catch (e) {
      // Server not ready yet, wait and retry
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    }
  }

  if (!serverReady) {
    server.kill();
    console.error('Server failed to start within timeout');
    console.error('stderr:', stderr);
    process.exit(1);
  }

  // Server is healthy, shut it down
  server.kill();
  
  // Wait for process to exit
  await new Promise((resolve) => {
    server.on('exit', resolve);
    setTimeout(resolve, 2000); // Force exit after 2s
  });

  process.exit(0);
}

main().catch((e) => {
  console.error('Health check failed:', e.message);
  process.exit(1);
});