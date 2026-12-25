#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));

export function discoverTestFiles(testsDir = join(ROOT, 'tests')) {
  if (!existsSync(testsDir)) return [];
  const files = [];
  for (const entry of readdirSync(testsDir, { withFileTypes: true })) {
    const path = join(testsDir, entry.name);
    if (entry.isDirectory()) files.push(...discoverTestFiles(path));
    else if (entry.isFile() && /\.test\.(?:js|mjs|ts)$/.test(entry.name)) {
      files.push(relative(ROOT, path).replaceAll('\\', '/'));
    }
  }
  return files.sort();
}

export function validateReport(report, testFiles = discoverTestFiles()) {
  const errors = [];
  if (!report || typeof report !== 'object' || Array.isArray(report)) {
    return ['report must be a JSON object'];
  }
  for (const field of ['totalTests', 'passed', 'failed']) {
    if (!Number.isInteger(report[field]) || report[field] < 0) {
      errors.push(`${field} must be a non-negative integer`);
    }
  }
  if (!Array.isArray(report.failures)) errors.push('failures must be an array');
  if (!Array.isArray(report.files)) errors.push('files must be an array');

  if (Number.isInteger(report.totalTests) && Number.isInteger(report.passed) && Number.isInteger(report.failed)) {
    if (report.totalTests !== report.passed + report.failed) {
      errors.push('totalTests must equal passed + failed');
    }
  }
  if (Array.isArray(report.failures) && Number.isInteger(report.failed)) {
    if (report.failures.length !== report.failed) {
      errors.push(`failures length (${report.failures.length}) must equal failed (${report.failed})`);
    }
    report.failures.forEach((failure, index) => {
      for (const field of ['file', 'testName', 'error']) {
        if (typeof failure?.[field] !== 'string' || failure[field].trim() === '') {
          errors.push(`failures[${index}].${field} must be a non-empty string`);
        }
      }
    });
  }

  if (Array.isArray(report.files)) {
    const byFile = new Map();
    report.files.forEach((entry, index) => {
      if (typeof entry?.file !== 'string' || entry.file.trim() === '') {
        errors.push(`files[${index}].file must be a non-empty string`);
        return;
      }
      if (byFile.has(entry.file)) errors.push(`duplicate file entry: ${entry.file}`);
      byFile.set(entry.file, entry);
      for (const field of ['totalTests', 'passed', 'failed']) {
        if (!Number.isInteger(entry[field]) || entry[field] < 0) {
          errors.push(`files[${index}].${field} must be a non-negative integer`);
        }
      }
      if (Number.isInteger(entry.totalTests) && Number.isInteger(entry.passed) && Number.isInteger(entry.failed)
          && entry.totalTests !== entry.passed + entry.failed) {
        errors.push(`${entry.file}: totalTests must equal passed + failed`);
      }
    });
    for (const file of testFiles) {
      if (!byFile.has(file)) errors.push(`missing test file: ${file}`);
    }
    for (const file of byFile.keys()) {
      if (!testFiles.includes(file)) errors.push(`unknown test file: ${file}`);
    }
    if (byFile.size === report.files.length) {
      for (const field of ['totalTests', 'passed', 'failed']) {
        if (Number.isInteger(report[field])) {
          const sum = report.files.reduce((total, entry) => total + (Number.isInteger(entry[field]) ? entry[field] : 0), 0);
          if (sum !== report[field]) errors.push(`${field} must equal the sum of per-file ${field} (${sum})`);
        }
      }
    }
  }
  return errors;
}

function main() {
  const path = process.argv[2];
  if (!path) {
    console.error('Usage: node validate-report.mjs test-report.json');
    process.exitCode = 2;
    return;
  }
  try {
    const report = JSON.parse(readFileSync(path, 'utf8'));
    const errors = validateReport(report);
    if (errors.length) {
      console.error(`Invalid test report:\n${errors.map((error) => `- ${error}`).join('\n')}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Valid test report: ${report.totalTests} tests, ${report.passed} passed, ${report.failed} failed, ${report.files.length} files.`);
  } catch (error) {
    console.error(`Invalid test report: ${error.message}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
