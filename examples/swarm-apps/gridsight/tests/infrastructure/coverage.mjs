// Coverage gate: run `node --test --experimental-test-coverage` over the
// project tests, parse the coverage report and enforce the line threshold.
// Run directly: `node tests/infrastructure/coverage.mjs` (CI gate, exit 1 on
// low coverage).
import { spawnSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_LINE_THRESHOLD = 80;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Parse the "all files" line of a node --test coverage report.
 * Returns { lines, branches, functions } in percent, or null when the
 * report has no summary line.
 */
export function parseCoverageSummary(reportText) {
  const lines = String(reportText).split('\n');
  for (const line of lines) {
    if (!/^\s*ℹ\s+all files\s*\|/.test(line) && !/^\s*all files\s*\|/.test(line)) continue;
    const cells = line.split('|').map((c) => c.trim());
    // cells: ['ℹ all files', 'line %', 'branch %', 'funcs %', 'uncovered'] (or with a leading '' when the line starts with '|')
    const nums = cells
      .slice(1)
      .filter((c) => /^\d+(\.\d+)?$/.test(c))
      .map((c) => parseFloat(c));
    if (nums.length >= 3) {
      return { lines: nums[0], branches: nums[1], functions: nums[2] };
    }
  }
  return null;
}

/** Extract per-file rows: [{ file, lines, branches, functions, uncovered }]. */
export function parseCoverageFiles(reportText) {
  const out = [];
  for (const line of String(reportText).split('\n')) {
    const m = line.match(/^\s*ℹ\s+(.+?)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*(.*?)\s*$/);
    if (!m) continue;
    const file = m[1].trim();
    if (file === 'all files' || file === 'file') continue;
    out.push({
      file,
      lines: parseFloat(m[2]),
      branches: parseFloat(m[3]),
      functions: parseFloat(m[4]),
      uncovered: m[5].trim(),
    });
  }
  return out;
}

/**
 * Run the test suite with coverage and return { summary, files, report, code }.
 * testPaths defaults to the project's tests/ directory.
 */
export function runCoverage({ testPaths = ['tests/**/*.test.mjs'], threshold = DEFAULT_LINE_THRESHOLD, cwd = ROOT } = {}) {
  const args = ['--test', '--experimental-test-coverage', ...testPaths];
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  const report = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const summary = parseCoverageSummary(report);
  const files = parseCoverageFiles(report);
  return { summary, files, report, code: result.status ?? 1, threshold };
}

/** True when the coverage summary meets the line threshold. */
export function coveragePasses({ summary, threshold = DEFAULT_LINE_THRESHOLD }) {
  if (!summary) return false;
  return summary.lines >= threshold;
}

// CLI / CI gate: exit 1 when tests fail or line coverage is below threshold.
// Env overrides: COVERAGE_LINE_THRESHOLD (percent), COVERAGE_TEST_PATHS
// (comma-separated paths passed to node --test, default "tests/**/*.test.mjs").
// A glob is used because Node's test runner treats a bare directory argument
// as a module to execute; globs are expanded by the runner itself.
const invokedDirectly = !!process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const threshold = Number(process.env.COVERAGE_LINE_THRESHOLD ?? DEFAULT_LINE_THRESHOLD);
  const testPaths = (process.env.COVERAGE_TEST_PATHS ?? 'tests/**/*.test.mjs').split(',').map((p) => p.trim()).filter(Boolean);
  const result = runCoverage({ testPaths, threshold });
  if (result.code !== 0) {
    console.error(`Coverage gate FAILED: test run exited with code ${result.code}.`);
    process.exit(1);
  }
  if (!result.summary) {
    console.error('Coverage gate FAILED: no coverage summary found in test output.');
    process.exit(1);
  }
  const { lines, branches, functions } = result.summary;
  console.log(`Coverage: lines ${lines.toFixed(2)}% (threshold ${threshold}%), branches ${branches.toFixed(2)}%, functions ${functions.toFixed(2)}%.`);
  if (lines < threshold) {
    console.error(`Coverage gate FAILED: line coverage ${lines.toFixed(2)}% is below ${threshold}%.`);
    for (const f of result.files) {
      if (Number.isFinite(f.lines) && f.lines < threshold) {
        console.error(`  ${f.file}: ${f.lines.toFixed(2)}% lines, uncovered: ${f.uncovered || '-'}`);
      }
    }
    process.exit(1);
  }
  console.log('Coverage gate OK.');
}
