// US0337: Full test suite verification and CI script
// Starts server on port 4701, runs all tests, stops server, exits with test result code

import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 4701;
const TIMEOUT_MS = 30000;

// Track test results
let testFailed = false;

/**
 * Wait for a condition to be true
 * @param {() => boolean} condition
 * @param {number} timeoutMs
 * @param {string} description
 */
async function waitFor(condition, timeoutMs, description) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (condition()) return true;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`Timeout waiting for: ${description}`);
}

/**
 * Make HTTP GET request and return status code
 */
function httpGet(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = get(`http://localhost:${port}${pathname}`, (res) => {
      resolve(res.statusCode);
    });
    req.on('error', (err) => {
      resolve(0);
    });
    setTimeout(() => {
      req.destroy();
      resolve(0);
    }, 5000);
  });
}

/**
 * Recursively find all test files
 */
async function findTestFiles(dir) {
  const testFiles = [];
  
  async function walk(currentDir) {
    const entries = await readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.name.endsWith('.test.mjs')) {
        testFiles.push(fullPath);
      }
    }
  }
  
  await walk(dir);
  return testFiles;
}

/**
 * Main test runner
 */
async function main() {
  console.log('US0337: Starting full test suite verification...');
  console.log(`Port: ${PORT}`);
  
  // Step 1: Start the server
  console.log('\n[1/4] Starting server...');
  const serverProcess = spawn('node', ['server.mjs', '--port', String(PORT)], {
    cwd: path.dirname(fileURLToPath(import.meta.url)) + '/..',
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  
  let serverStarted = false;
  serverProcess.stdout.on('data', (data) => {
    const output = data.toString();
    if (output.includes('listening')) {
      serverStarted = true;
    }
    console.log(`[server] ${output.trim()}`);
  });
  serverProcess.stderr.on('data', (data) => {
    console.error(`[server:err] ${data.toString().trim()}`);
  });
  
  // Wait for server to start
  try {
    await waitFor(() => serverStarted, TIMEOUT_MS, 'server startup');
    console.log('[server] Started successfully');
  } catch (err) {
    console.error('[server] Failed to start:', err.message);
    serverProcess.kill();
    process.exit(1);
  }
  
  // Step 2: Verify server routes
  console.log('\n[2/4] Verifying server routes...');
  
  // Check root page
  const rootStatus = await httpGet(PORT, '/');
  const rootOk = rootStatus === 200;
  console.log(`  / -> ${rootStatus} ${rootOk ? '✓' : '✗'}`);
  if (!rootOk) {
    console.error('  Root page check failed');
    testFailed = true;
  }
  
  // Check Vid page
  const vidStatus = await httpGet(PORT, '/vid/');
  const vidOk = vidStatus === 200;
  console.log(`  /vid/ -> ${vidStatus} ${vidOk ? '✓' : '✗'}`);
  if (!vidOk) {
    console.error('  Vid page check failed');
    testFailed = true;
  }
  
  // Check Img page
  const imgStatus = await httpGet(PORT, '/img/');
  const imgOk = imgStatus === 200;
  console.log(`  /img/ -> ${imgStatus} ${imgOk ? '✓' : '✗'}`);
  if (!imgOk) {
    console.error('  Img page check failed');
    testFailed = true;
  }
  
  // Check AI page (may redirect to login if not authenticated)
  const aiStatus = await httpGet(PORT, '/ai/');
  const aiOk = aiStatus === 200 || aiStatus === 302 || aiStatus === 401;
  console.log(`  /ai/ -> ${aiStatus} ${aiOk ? '✓' : '✗'}`);
  if (!aiOk) {
    console.error('  AI page check failed');
    testFailed = true;
  }
  
  // Step 3: Run the test suite
  console.log('\n[3/4] Running test suite...');
  
  // Get all test files
  const projectRoot = path.dirname(fileURLToPath(import.meta.url)) + '/..';
  const testFiles = await findTestFiles(projectRoot);
  console.log(`  Found ${testFiles.length} test files`);
  
  // Run tests using node --test with all test files
  const testProcess = spawn('node', ['--test', ...testFiles], {
    cwd: projectRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  
  let testOutput = '';
  testProcess.stdout.on('data', (data) => {
    const output = data.toString();
    testOutput += output;
    console.log(output);
  });
  testProcess.stderr.on('data', (data) => {
    console.error(data.toString());
  });
  
  const testExitCode = await new Promise((resolve) => {
    testProcess.on('close', resolve);
  });
  
  if (testExitCode !== 0) {
    console.error(`\n[tests] Failed with exit code ${testExitCode}`);
    testFailed = true;
  } else {
    console.log('\n[tests] All tests passed');
  }
  
  // Step 4: Stop the server
  console.log('\n[4/4] Stopping server...');
  serverProcess.kill('SIGTERM');
  
  // Wait for server to exit
  await new Promise((resolve) => {
    serverProcess.on('exit', resolve);
  });
  console.log('[server] Stopped');
  
  // Summary
  console.log('\n=== Summary ===');
  if (testFailed) {
    console.log('Status: FAILED');
    process.exit(1);
  } else {
    console.log('Status: PASSED');
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});