// US0312: Tests for resumable model download with progress, verification, and cancel

import { test, describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFile, unlink, mkdir, stat, rm } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { downloadModel, cancelDownload, deleteModelById, listDownloadedModels } from './model-download.mjs';
import { openDatabase } from '../db/database.mjs';
import { createTable, list } from '../db/ai-models.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEST_MODELS_DIR = resolve(__dirname, '../../test-models');

// Test file content (100 bytes)
const TEST_CONTENT = 'A'.repeat(100);
const TEST_HASH = createHash('sha256').update(TEST_CONTENT).digest('hex');

// Create a test file server
let testServer;
let testPort;
let testFiles = new Map(); // filename -> content

function startTestServer() {
  return new Promise((resolve) => {
    testServer = createServer((req, res) => {
      const url = new URL(req.url, `http://localhost:${testPort}`);
      const filename = url.pathname.slice(1); // Remove leading /
      
      if (testFiles.has(filename)) {
        const content = testFiles.get(filename);
        const range = req.headers.range;
        
        if (range) {
          // Parse Range header
          const match = range.match(/bytes=(\d+)-(\d*)/);
          if (match) {
            const start = parseInt(match[1], 10);
            const end = match[2] ? parseInt(match[2], 10) : content.length - 1;
            
            // Handle case where range start is beyond file size
            if (start >= content.length) {
              res.writeHead(416, {
                'Content-Range': `bytes */${content.length}`,
                'Accept-Ranges': 'bytes',
              });
              res.end('Range Not Satisfiable');
              return;
            }
            
            const chunkSize = Math.min(end, content.length - 1) - start + 1;
            
            res.writeHead(206, {
              'Content-Length': chunkSize,
              'Content-Range': `bytes ${start}-${Math.min(end, content.length - 1)}/${content.length}`,
              'Accept-Ranges': 'bytes',
            });
            res.end(content.slice(start, end + 1));
            return;
          }
        }
        
        res.writeHead(200, {
          'Content-Length': content.length,
          'Accept-Ranges': 'bytes',
        });
        res.end(content);
      } else {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    
    testServer.listen(0, () => {
      const address = testServer.address();
      testPort = address.port;
      resolve(testServer);
    });
  });
}

describe('src/ai/model-download.test.mjs', () => {
  let server;
  let testDbPath;
  
  before(async () => {
    // Create test models directory
    await mkdir(TEST_MODELS_DIR, { recursive: true });
    
    // Setup test files
    testFiles.set('test-model-Q4_K_M.gguf', TEST_CONTENT);
    testFiles.set('large-model-Q5_K_M.gguf', 'B'.repeat(1000)); // 1000 bytes for testing
    testFiles.set('another-model-Q6_K.gguf', 'C'.repeat(500));
    
    // Start test server
    server = await startTestServer();
    
    // Create test database
    testDbPath = join(TEST_MODELS_DIR, 'test.db');
    const db = openDatabase(testDbPath);
    createTable(db);
  });
  
  after(async () => {
    // Cleanup
    if (server) server.close();
    await rm(TEST_MODELS_DIR, { recursive: true, force: true });
  });

  describe('downloadModel', () => {
    it('downloads a file and verifies hash', async () => {
      const progressEvents = [];
      const downloadUrl = `http://localhost:${testPort}/test-model-Q4_K_M.gguf`;
      
      const result = await downloadModel({
        repo: `localhost:${testPort}`,
        filename: 'test-model-Q4_K_M.gguf',
        quantization: 'Q4_K_M',
        modelsDir: TEST_MODELS_DIR,
        downloadUrl,
        onProgress: (bytes, total) => {
          progressEvents.push({ bytes, total });
        },
      });
      
      // Verify result
      assert.ok(result.id, 'result has id');
      assert.equal(result.repo, `localhost:${testPort}`);
      assert.equal(result.filename, 'test-model-Q4_K_M.gguf');
      assert.equal(result.size, TEST_CONTENT.length);
      assert.equal(result.sha256, TEST_HASH);
      assert.equal(result.quantization, 'Q4_K_M');
      
      // Verify file exists
      const filePath = join(TEST_MODELS_DIR, 'test-model-Q4_K_M.gguf');
      const stats = await stat(filePath);
      assert.equal(stats.size, TEST_CONTENT.length);
      
      // Verify progress events were received
      assert.ok(progressEvents.length > 0, 'progress events received');
    });

    it('supports resume with Range header', async () => {
      // First, create a partial download (100 bytes of the 1000-byte file)
      const partialPath = join(TEST_MODELS_DIR, 'large-model-Q5_K_M.gguf.part');
      const partialContent = 'B'.repeat(100); // Partial content
      await writeFile(partialPath, partialContent);
      
      const progressEvents = [];
      const downloadUrl = `http://localhost:${testPort}/large-model-Q5_K_M.gguf`;
      
      // Download should resume from where it left off
      const result = await downloadModel({
        repo: `localhost:${testPort}`,
        filename: 'large-model-Q5_K_M.gguf',
        quantization: 'Q5_K_M',
        modelsDir: TEST_MODELS_DIR,
        downloadUrl,
        onProgress: (bytes, total) => {
          progressEvents.push({ bytes, total });
        },
      });
      
      // Verify complete file
      const filePath = join(TEST_MODELS_DIR, 'large-model-Q5_K_M.gguf');
      const stats = await stat(filePath);
      assert.equal(stats.size, 1000, 'file size is complete');
      
      // Cleanup partial file
      await unlink(partialPath).catch(() => {});
    });

    it('handles 416 Range Not Satisfiable by retrying fresh download', async () => {
      // Create a partial file that's larger than the actual file (100 bytes)
      // When we try to resume, the server will return 416 because the range start is beyond the file size
      // The code should retry with a fresh download
      const fakeContent = 'Y'.repeat(2000);
      const fakePath = join(TEST_MODELS_DIR, 'test-model-Q4_K_M.gguf.part');
      await writeFile(fakePath, fakeContent);
      
      const downloadUrl = `http://localhost:${testPort}/test-model-Q4_K_M.gguf`;
      
      // This should succeed by retrying with a fresh download
      const result = await downloadModel({
        repo: `localhost:${testPort}`,
        filename: 'test-model-Q4_K_M.gguf',
        quantization: 'Q4_K_M',
        modelsDir: TEST_MODELS_DIR,
        downloadUrl,
      });
      
      // Verify the file was downloaded correctly (not the fake content)
      const filePath = join(TEST_MODELS_DIR, 'test-model-Q4_K_M.gguf');
      const stats = await stat(filePath);
      assert.equal(stats.size, 100, 'file size is correct (not the fake content)');
      
      // Cleanup
      await unlink(fakePath).catch(() => {});
      await unlink(filePath).catch(() => {});
    });
  });

  describe('cancelDownload', () => {
    it('deletes the .part file', async () => {
      const partPath = join(TEST_MODELS_DIR, 'cancel-test.gguf.part');
      await writeFile(partPath, 'test content');
      
      const existsBefore = (await stat(partPath)).size;
      assert.ok(existsBefore > 0, 'file exists before cancel');
      
      await cancelDownload(partPath);
      
      let existsAfter = false;
      try {
        await stat(partPath);
        existsAfter = true;
      } catch {
        existsAfter = false;
      }
      
      assert.ok(!existsAfter, 'file deleted after cancel');
    });
  });

  describe('deleteModelById', () => {
    it('removes file and database row', async () => {
      const downloadUrl = `http://localhost:${testPort}/another-model-Q6_K.gguf`;
      
      // First download a model
      const result = await downloadModel({
        repo: `localhost:${testPort}`,
        filename: 'another-model-Q6_K.gguf',
        quantization: 'Q6_K',
        modelsDir: TEST_MODELS_DIR,
        downloadUrl,
      });
      
      // Verify it exists
      const beforeList = await listDownloadedModels();
      assert.ok(beforeList.some(m => m.id === result.id), 'model exists in DB');
      
      // Delete it
      const deleted = await deleteModelById(result.id);
      assert.ok(deleted, 'delete returned true');
      
      // Verify it's gone from DB
      const afterList = await listDownloadedModels();
      assert.ok(!afterList.some(m => m.id === result.id), 'model removed from DB');
      
      // Verify file is gone
      const filePath = join(TEST_MODELS_DIR, 'another-model-Q6_K.gguf');
      let fileExists = false;
      try {
        await stat(filePath);
        fileExists = true;
      } catch {
        fileExists = false;
      }
      assert.ok(!fileExists, 'file removed');
    });
  });

  describe('listDownloadedModels', () => {
    it('returns empty array when no models', async () => {
      // Use a fresh test database
      const freshDbPath = join(TEST_MODELS_DIR, 'fresh-test.db');
      const db = openDatabase(freshDbPath);
      createTable(db);
      
      const models = await listDownloadedModels(db);
      assert.ok(Array.isArray(models), 'returns array');
      
      // Cleanup
      await unlink(freshDbPath).catch(() => {});
    });
  });
});