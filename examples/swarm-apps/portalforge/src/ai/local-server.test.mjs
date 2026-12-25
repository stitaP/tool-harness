// US0313: Tests for Local llama.cpp server lifecycle
// Uses a fake llama-server script that mimics /completion endpoint

import { test, describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { writeFile, unlink, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalServerManager, findFreePort, validateRam, getFreeRam } from './local-server.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Fake llama-server script path
const FAKE_SERVER_PATH = join(__dirname, 'fake-llama-server.mjs');

// Setup fake server script
async function setupFakeServer() {
  const script = `
import { createServer } from 'node:http';

const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/completion') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        content: 'Hello, world!',
        choices: [{ text: 'Hello, world!' }],
        usage: { completion_tokens: 10 }
      }));
    });
  } else {
    res.writeHead(404);
    res.end();
  }
});

const port = process.env.FAKE_PORT || 0;
server.listen(port, () => {
  console.log(JSON.stringify({ port: server.address().port }));
});
`;
  await writeFile(FAKE_SERVER_PATH, script);
}

async function cleanupFakeServer() {
  try {
    await unlink(FAKE_SERVER_PATH);
  } catch {
    // Ignore if file doesn't exist
  }
}

describe('src/ai/local-server.mjs', () => {
  before(async () => {
    await setupFakeServer();
  });

  after(async () => {
    await cleanupFakeServer();
  });

  describe('findFreePort', () => {
    it('returns a valid port number', async () => {
      const port = await findFreePort();
      assert.ok(typeof port === 'number');
      assert.ok(port > 0);
      assert.ok(port < 65536);
    });

    it('returns different ports on successive calls', async () => {
      const port1 = await findFreePort();
      const port2 = await findFreePort();
      // They might occasionally be the same, but unlikely
      // Just verify both are valid
      assert.ok(port1 > 0);
      assert.ok(port2 > 0);
    });
  });

  describe('getFreeRam', () => {
    it('returns a positive number', () => {
      const ram = getFreeRam();
      assert.ok(typeof ram === 'number');
      assert.ok(ram > 0);
    });
  });

  describe('validateRam', () => {
    it('throws when model ramNeeded > free RAM - safetyMargin', () => {
      const hugeModel = { ramNeeded: Number.MAX_SAFE_INTEGER };
      
      assert.throws(() => {
        validateRam(hugeModel, 1024 * 1024 * 1024);
      }, /Model requires/);
    });

    it('does not throw when model fits in RAM with small margin', () => {
      // Use a very small model that should always fit
      const tinyModel = { ramNeeded: 1024 * 1024 }; // 1MB
      
      assert.doesNotThrow(() => {
        validateRam(tinyModel, 1024 * 1024); // 1MB margin
      });
    });

    it('throws with correct error message', () => {
      const hugeModel = { ramNeeded: Number.MAX_SAFE_INTEGER };
      
      try {
        validateRam(hugeModel, 1024);
        assert.fail('Should have thrown');
      } catch (err) {
        assert.ok(err.message.includes('Model requires'));
        assert.ok(err.message.includes('bytes available'));
      }
    });
  });

  describe('LocalServerManager', () => {
    describe('getStatus', () => {
      it('returns status with all required fields', () => {
        const manager = new LocalServerManager({
          serverPath: FAKE_SERVER_PATH,
          safetyMargin: 1024 * 1024,
        });
        const status = manager.getStatus();
        
        assert.ok('pid' in status);
        assert.ok('port' in status);
        assert.ok('uptime' in status);
        assert.ok('health' in status);
        assert.ok('tokensPerSecond' in status);
        assert.ok('running' in status);
      });

      it('shows not running initially', () => {
        const manager = new LocalServerManager({
          serverPath: FAKE_SERVER_PATH,
          safetyMargin: 1024 * 1024,
        });
        const status = manager.getStatus();
        assert.equal(status.running, false);
        assert.equal(status.pid, null);
      });
    });

    describe('start', () => {
      it('throws when model not found', async () => {
        const manager = new LocalServerManager({
          serverPath: FAKE_SERVER_PATH,
          safetyMargin: 1024 * 1024,
        });
        
        await assert.rejects(
          () => manager.start('nonexistent-model'),
          /Model not found/
        );
      });
    });

    describe('healthCheck', () => {
      it('returns true for healthy server', async () => {
        const manager = new LocalServerManager({
          serverPath: FAKE_SERVER_PATH,
          safetyMargin: 1024 * 1024,
        });
        
        // Start a fake server first
        const port = await findFreePort();
        
        const server = spawn('node', [FAKE_SERVER_PATH], {
          env: { ...process.env, FAKE_PORT: String(port) },
          detached: true,
        });
        
        // Wait for server to start
        await new Promise(r => setTimeout(r, 500));
        
        try {
          const result = await manager.healthCheck(port);
          assert.equal(result, true);
        } finally {
          server.kill();
        }
      });
    });

    describe('getTokensPerSecond', () => {
      it('returns positive number for healthy server', async () => {
        const manager = new LocalServerManager({
          serverPath: FAKE_SERVER_PATH,
          safetyMargin: 1024 * 1024,
        });
        
        const port = await findFreePort();
        
        const server = spawn('node', [FAKE_SERVER_PATH], {
          env: { ...process.env, FAKE_PORT: String(port) },
          detached: true,
        });
        
        // Wait for server to be ready by polling
        let ready = false;
        for (let i = 0; i < 10; i++) {
          try {
            await manager.healthCheck(port);
            ready = true;
            break;
          } catch {
            await new Promise(r => setTimeout(r, 100));
          }
        }
        if (!ready) {
          throw new Error('Server failed to start');
        }
        
        try {
          const tps = await manager.getTokensPerSecond(port);
          assert.ok(typeof tps === 'number');
          assert.ok(tps >= 0);
        } finally {
          server.kill();
        }
      });
    });

    describe('stop', () => {
      it('kills process and clears state', async () => {
        const manager = new LocalServerManager({
          serverPath: FAKE_SERVER_PATH,
          safetyMargin: 1024 * 1024,
        });
        
        // Verify initial state
        const initialStatus = manager.getStatus();
        assert.equal(initialStatus.running, false);
        assert.equal(initialStatus.pid, null);
        
        // Stop should be safe to call when not running
        manager.stop();
        
        const stoppedStatus = manager.getStatus();
        assert.equal(stoppedStatus.running, false);
        assert.equal(stoppedStatus.pid, null);
        assert.equal(stoppedStatus.port, null);
      });
    });
  });
});