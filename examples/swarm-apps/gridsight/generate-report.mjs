#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverTestFiles } from './validate-report.mjs';

function clean(text) {
  return text.replace(/\u001b\[[0-9;]*m/g, '').trim();
}

/** Parse the file summaries and failure diagnostics emitted by the spec reporter. */
export function parseSpecOutput(output, testFiles = discoverTestFiles()) {
  const lines = output.replace(/\u001b\[[0-9;]*m/g, '').split(/\r?\n/);
  const files = new Map(testFiles.map((file) => [file, { file, totalTests: 0, passed: 0, failed: 0 }]));
  const failures = [];
  let currentFile = null;
  let currentFailure = null;

  for (const line of lines) {
    const fileMatch = line.match(/^▶\s+(.+\.test\.(?:js|mjs|ts))\s*$/);
    if (fileMatch) {
      currentFile = fileMatch[1].replaceAll('\\', '/');
      if (!files.has(currentFile)) files.set(currentFile, { file: currentFile, totalTests: 0, passed: 0, failed: 0 });
      currentFailure = null;
      continue;
    }
    const result = line.match(/^\s+[✔✖]\s+(.+?)\s+\([\d.]+ms\)\s*$/);
    if (result && currentFile) {
      const entry = files.get(currentFile);
      entry.totalTests += 1;
      if (line.trimStart().startsWith('✔')) entry.passed += 1;
      else {
        entry.failed += 1;
        currentFailure = { file: currentFile, testName: clean(result[1]), error: '' };
        failures.push(currentFailure);
      }
      continue;
    }
    if (currentFailure) {
      const errorMatch = line.match(/^\s+(?:Error|AssertionError|TypeError|ReferenceError|SyntaxError)(?::|\s+\[)/);
      if (errorMatch) currentFailure.error = clean(line);
      else if (currentFailure.error && /^\s+(?:at\s|code:|expected:|actual:|operator:|stack:)/.test(line)) {
        currentFailure.error += `\n${clean(line)}`;
      }
    }
  }

  // A file-level failure can occur before any test result (for example, an import error).
  for (const entry of files.values()) {
    if (entry.failed === 0 && output.includes(`✖ ${entry.file}`)) {
      entry.totalTests += 1;
      entry.failed += 1;
      failures.push({ file: entry.file, testName: 'test file execution', error: 'Test file failed; see test-output.log for diagnostics.' });
    }
  }
  for (const failure of failures) {
    if (!failure.error) failure.error = 'Test failed; see test-output.log for diagnostics.';
  }
  const fileList = [...files.values()].sort((a, b) => a.file.localeCompare(b.file));
  const passed = fileList.reduce((sum, entry) => sum + entry.passed, 0);
  const failed = fileList.reduce((sum, entry) => sum + entry.failed, 0);
  return { totalTests: passed + failed, passed, failed, failures, files: fileList };
}

function main() {
  const input = process.argv[2] || 'test-output.log';
  const output = process.argv[3] || 'test-report.json';
  const report = parseSpecOutput(readFileSync(input, 'utf8'));
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${output}: ${report.totalTests} tests, ${report.passed} passed, ${report.failed} failed, ${report.files.length} files.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
