// Test discovery: map every src/**/*.mjs module to its tests/**/*.test.mjs
// mirror and report (exit non-zero) any module without a test file.
// Run directly: `node tests/infrastructure/discovery.mjs` (CI gate).
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join, relative, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC_DIR = join(ROOT, 'src');
const TESTS_DIR = join(ROOT, 'tests');

/** Recursively collect files under dir matching the predicate. */
export function walk(dir, predicate = () => true) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, predicate));
    else if (entry.isFile() && predicate(full)) out.push(full);
  }
  return out.sort();
}

// All src modules (every .mjs file under src/).
export function listSrcModules(srcDir = SRC_DIR) {
  return walk(srcDir, (f) => f.endsWith('.mjs'));
}

/**
 * Map a src module path to the test file that must cover it:
 * src/db/sqlite.mjs -> tests/db/sqlite.test.mjs
 */
export function testPathFor(modulePath, srcDir = SRC_DIR, testsDir = TESTS_DIR) {
  const rel = relative(srcDir, modulePath).replace(/\.mjs$/, '.test.mjs');
  return join(testsDir, rel);
}

/**
 * Find src modules that have no corresponding test file, or whose test file
 * exists but never imports the module it claims to cover (a hollow test).
 * Returns [{ module, expectedTest, reason }].
 */
export function findUntestedModules(srcDir = SRC_DIR, testsDir = TESTS_DIR) {
  const problems = [];
  for (const module of listSrcModules(srcDir)) {
    const expectedTest = testPathFor(module, srcDir, testsDir);
    if (!existsSync(expectedTest)) {
      problems.push({ module, expectedTest, reason: 'missing test file' });
      continue;
    }
    // The test must actually exercise the module: it has to import it.
    const srcRel = relative(ROOT, module).replace(/\\/g, '/');
    const testSource = readFileSync(expectedTest, 'utf8');
    const moduleName = module.split('/').pop();
    const importsModule =
      testSource.includes(srcRel) ||
      testSource.includes(`../${relative(dirname(expectedTest), module).replace(/\\/g, '/')}`) ||
      testSource.includes(moduleName);
    if (!importsModule) {
      problems.push({ module, expectedTest, reason: 'test file does not import the src module' });
    }
  }
  return problems;
}

/** True when every src module has a real, mirrored test file. */
export function discoveryPasses(srcDir = SRC_DIR, testsDir = TESTS_DIR) {
  return findUntestedModules(srcDir, testsDir).length === 0;
}

// CLI / CI gate: exit 1 when any src module lacks a test file.
const isMain = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const missing = findUntestedModules();
  const modules = listSrcModules();
  if (missing.length > 0) {
    console.error(`Discovery FAILED: ${missing.length} of ${modules.length} src module(s) lack a real test:`);
    for (const { module, expectedTest, reason } of missing) {
      console.error(`  ${reason}: ${relative(ROOT, expectedTest)}  (for ${relative(ROOT, module)})`);
    }
    process.exit(1);
  }
  console.log(`Discovery OK: all ${modules.length} src module(s) have a mirrored test file that imports them.`);
}
