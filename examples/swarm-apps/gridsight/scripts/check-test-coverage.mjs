#!/usr/bin/env node
// Enforce the mirrored JavaScript test convention:
// src/foo/bar.js -> tests/foo/bar.test.js
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SOURCE_EXTENSIONS = new Set(['.js']);

/** Recursively list files, returning paths relative to root with / separators. */
export function listFiles(root, extensions = SOURCE_EXTENSIONS) {
  if (!existsSync(root)) return [];
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile() && extensions.has(entry.name.slice(entry.name.lastIndexOf('.')))) {
        files.push(relative(root, path).split(sep).join('/'));
      }
    }
  };
  visit(root);
  return files.sort();
}

/** Return the required test path for a source path relative to src/. */
export function expectedTestPath(sourcePath) {
  if (typeof sourcePath !== 'string' || !sourcePath.endsWith('.js')) {
    throw new TypeError('sourcePath must be a .js path relative to src/');
  }
  return `${sourcePath.slice(0, -3)}.test.js`;
}

/**
 * A mirrored test must actually load its source module and register a test.
 * Checking only filenames would let empty or unrelated placeholder files pass.
 */
export function inspectTest(testPath, modulePath, testsDir, srcDir) {
  const source = readFileSync(testPath, 'utf8');
  const importPath = relative(dirname(testPath), modulePath).split(sep).join('/');
  const specifier = importPath.startsWith('.') ? importPath : `./${importPath}`;
  const escaped = specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const loadsModule = new RegExp(
    `(?:import[\\s\\S]*?from|import|require)\\s*\\(?\\s*['\"]${escaped}['\"]`,
  ).test(source);
  if (!loadsModule) return 'does not import its source module';
  if (!/(?:^|[;\s])(?:test|it|describe)\s*\(/m.test(source)) {
    return 'does not register a node:test test';
  }
  return null;
}

/** Find source modules without a real mirrored test file. */
export function findMissingTests({ srcDir = join(ROOT, 'src'), testsDir = join(ROOT, 'tests') } = {}) {
  const tests = new Set(listFiles(testsDir, new Set(['.js'])));
  const problems = [];
  for (const module of listFiles(srcDir)) {
    const expectedTest = expectedTestPath(module);
    if (!tests.has(expectedTest)) {
      problems.push({ module, expectedTest, reason: 'missing test file' });
      continue;
    }
    const reason = inspectTest(join(testsDir, expectedTest), join(srcDir, module), testsDir, srcDir);
    if (reason) problems.push({ module, expectedTest, reason });
  }
  return problems;
}

/** Format a deterministic, actionable report for CI logs. */
export function formatCoverageReport(missing, moduleCount) {
  if (missing.length === 0) {
    return `Test coverage check passed: all ${moduleCount} src/**/*.js modules have mirrored tests.`;
  }
  return [
    `Test coverage check failed: ${missing.length} of ${moduleCount} src/**/*.js modules lack tests.`,
    ...missing.map(({ module, expectedTest, reason = 'missing test file' }) =>
      `Invalid tests/${expectedTest}: ${reason} (required by src/${module})`),
  ].join('\n');
}

export function checkTestCoverage(options = {}) {
  const srcDir = options.srcDir ?? join(ROOT, 'src');
  const modules = listFiles(srcDir);
  const missing = findMissingTests({ ...options, srcDir });
  return { modules, missing, report: formatCoverageReport(missing, modules.length) };
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const result = checkTestCoverage();
  if (result.missing.length > 0) {
    console.error(result.report);
    process.exitCode = 1;
  } else {
    console.log(result.report);
  }
}
