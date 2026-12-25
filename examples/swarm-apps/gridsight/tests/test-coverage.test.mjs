import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  checkTestCoverage,
  expectedTestPath,
  findMissingTests,
  formatCoverageReport,
  inspectTest,
  listFiles,
} from '../scripts/check-test-coverage.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const CHECKER = join(ROOT, 'scripts/check-test-coverage.mjs');

function fixture(t, modules, tests) {
  const root = mkdtempSync(join(tmpdir(), 'gridsight-test-coverage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const srcDir = join(root, 'src');
  const testsDir = join(root, 'tests');
  for (const [base, files] of [[srcDir, modules], [testsDir, tests]]) {
    for (const file of files) {
      const path = join(base, file);
      mkdirSync(dirname(path), { recursive: true });
      const importPrefix = '../'.repeat(file.split('/').length);
      const source = base === testsDir
        ? `import test from 'node:test';\nimport '${importPrefix}src/${file.replace(/\.test\.js$/, '.js')}';\ntest('loads module', () => {});\n`
        : 'export const fixture = true;\n';
      writeFileSync(path, source);
    }
  }
  return { root, srcDir, testsDir };
}

test('expectedTestPath mirrors nested directories and changes only the suffix', () => {
  assert.equal(expectedTestPath('foo/bar.js'), 'foo/bar.test.js');
  assert.equal(expectedTestPath('charts/AreaChart.js'), 'charts/AreaChart.test.js');
  assert.throws(() => expectedTestPath('foo/bar.mjs'), /must be a \.js path/);
});

test('listFiles recursively finds JavaScript modules in deterministic order', (t) => {
  const { srcDir } = fixture(t, ['z.js', 'nested/a.js'], []);
  mkdirSync(join(srcDir, 'empty'), { recursive: true });
  writeFileSync(join(srcDir, 'ignored.ts'), 'export {};\n');
  assert.deepEqual(listFiles(srcDir), ['nested/a.js', 'z.js']);
});

test('all current src JavaScript modules have mirrored tests', () => {
  const result = checkTestCoverage();
  assert.ok(result.modules.length > 0, 'the real source inventory must not be empty');
  assert.deepEqual(result.missing, [], result.report);
});

test('a complete fixture passes and reports its module count', (t) => {
  const dirs = fixture(t, ['foo/bar.js', 'root.js'], ['foo/bar.test.js', 'root.test.js']);
  const result = checkTestCoverage(dirs);
  assert.deepEqual(result.missing, []);
  assert.match(result.report, /passed: all 2/);
});

test('removing one test fails with the exact missing test and source module', (t) => {
  const dirs = fixture(t, ['foo/bar.js', 'root.js'], ['root.test.js']);
  const missing = findMissingTests(dirs);
  assert.deepEqual(missing, [{ module: 'foo/bar.js', expectedTest: 'foo/bar.test.js', reason: 'missing test file' }]);
  const report = formatCoverageReport(missing, 2);
  assert.match(report, /failed: 1 of 2/);
  assert.match(report, /Invalid tests\/foo\/bar\.test\.js: missing test file \(required by src\/foo\/bar\.js\)/);
});

test('adding a new source module without a test fails', (t) => {
  const dirs = fixture(t, ['existing.js', 'new-module.js'], ['existing.test.js']);
  assert.deepEqual(findMissingTests(dirs), [
    { module: 'new-module.js', expectedTest: 'new-module.test.js', reason: 'missing test file' },
  ]);
});

test('an empty mirrored test is rejected instead of passing by filename', (t) => {
  const dirs = fixture(t, ['foo/bar.js'], ['foo/bar.test.js']);
  writeFileSync(join(dirs.testsDir, 'foo/bar.test.js'), '// placeholder\n');
  assert.deepEqual(findMissingTests(dirs), [{
    module: 'foo/bar.js',
    expectedTest: 'foo/bar.test.js',
    reason: 'does not import its source module',
  }]);
});

test('a test that imports its module but registers no test is rejected', (t) => {
  const dirs = fixture(t, ['foo/bar.js'], ['foo/bar.test.js']);
  writeFileSync(join(dirs.testsDir, 'foo/bar.test.js'), "import '../../src/foo/bar.js';\n");
  assert.equal(
    inspectTest(join(dirs.testsDir, 'foo/bar.test.js'), join(dirs.srcDir, 'foo/bar.js')),
    'does not register a node:test test',
  );
});

test('CLI exits 0 for the current repository in under two seconds', () => {
  const started = performance.now();
  const result = spawnSync(process.execPath, [CHECKER], { cwd: ROOT, encoding: 'utf8' });
  const elapsed = performance.now() - started;
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Test coverage check passed/);
  assert.ok(elapsed < 2000, `checker took ${elapsed.toFixed(0)}ms`);
});

test('package test workflow includes the coverage checker', async () => {
  const { readFile } = await import('node:fs/promises');
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['test:coverage-check'], 'node scripts/check-test-coverage.mjs');
  assert.match(pkg.scripts.test, /npm run test:coverage-check/);
});
