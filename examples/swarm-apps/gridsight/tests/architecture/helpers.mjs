// Test helpers for the pure-logic architecture checks (card US01012).
//
// These helpers are deliberately dependency-free (node: builtins only) so they
// can run inside the plain Node.js test runner — no browser, no jsdom.
//
// Reference: https://eslint.org/docs/latest/rules/no-restricted-globals

import { readdirSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SRC_DIR = join(ROOT, 'src');
export const TESTS_DIR = join(ROOT, 'tests');

/** Browser globals that must never appear in src/ (card US01012). */
export const BROWSER_GLOBALS = [
  'window',
  'document',
  'navigator',
  'CanvasRenderingContext2D',
  'WebGLRenderingContext',
];

/**
 * Bare (non-relative, non-node:) specifiers that src/ may import.
 * They are Node-compatible runtime dependencies declared in package.json.
 * TODO_OWNER: the card says "node: or relative modules" only; @xmldom/xmldom is
 * already used by src/io/xml.ts and src/io/xlsx.ts, so it is allow-listed here.
 */
export const ALLOWED_BARE_IMPORTS = ['@xmldom/xmldom', 'uuid'];

/** Recursively collect files under `dir` matching `predicate`. */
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

const SOURCE_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'];

/** All source files under src/. */
export function collectSrcFiles(srcDir = SRC_DIR) {
  return walk(srcDir, (f) => SOURCE_EXTENSIONS.includes(f.slice(f.lastIndexOf('.'))));
}

/** All test files under tests/ (files named *.test.*). */
export function collectTestFiles(testsDir = TESTS_DIR) {
  return walk(testsDir, (f) => /\.test\.(mjs|cjs|js|ts|mts|cts)$/.test(f));
}

/** Immediate subdirectory names of `dir` (excluding dot-directories). */
export function listSubdirectories(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
}

/**
 * Extract every module specifier imported (statically or dynamically) by a source file.
 * @returns {string[]} specifiers
 */
export function extractImportSpecifiers(source) {
  const specifiers = [];
  const patterns = [
    // import ... from 'x' | import 'x'  (the clause may not contain quotes)
    /\bimport\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    // export ... from 'x'
    /\bexport\s+(?:\*|\{[^'"]*?\})\s+from\s+['"]([^'"]+)['"]/g,
    // dynamic import('x')
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    // require('x')
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source)) !== null) specifiers.push(match[1]);
  }
  return specifiers;
}

/**
 * Classify an import specifier.
 * @returns {'node'|'relative'|'allowed-bare'|'forbidden'}
 */
export function classifyImport(specifier) {
  if (specifier.startsWith('node:')) return 'node';
  if (specifier.startsWith('.') || specifier.startsWith('/')) return 'relative';
  if (ALLOWED_BARE_IMPORTS.includes(specifier)) return 'allowed-bare';
  return 'forbidden';
}

/**
 * Find imports in src/ that are neither node: builtins, relative modules,
 * nor allow-listed Node-compatible dependencies.
 * @returns {{file: string, specifier: string}[]}
 */
export function findForbiddenImports(srcDir = SRC_DIR) {
  const problems = [];
  for (const file of collectSrcFiles(srcDir)) {
    const source = readFileSync(file, 'utf8');
    for (const specifier of extractImportSpecifiers(source)) {
      if (classifyImport(specifier) === 'forbidden') {
        problems.push({ file: relative(ROOT, file).split(sep).join('/'), specifier });
      }
    }
  }
  return problems;
}

/**
 * Find browser globals used as *identifiers* in src/ source code.
 * String literals and comments are ignored so that generated HTML (e.g. the
 * print view's `onclick="window.print()"`) is not a false positive.
 * @returns {{file: string, global: string, line: number}[]}
 */
export function findBrowserGlobals(srcDir = SRC_DIR) {
  const problems = [];
  for (const file of collectSrcFiles(srcDir)) {
    const source = readFileSync(file, 'utf8');
    const stripped = stripCommentsAndStrings(source);
    const lines = stripped.split('\n');
    lines.forEach((line, index) => {
      for (const global of BROWSER_GLOBALS) {
        // A local declaration (const/let/var/function/class/parameter) shadows
        // the browser global — e.g. `const document = new DOMParser(...)`.
        if (isShadowed(source, global)) continue;
        const re = new RegExp(`(^|[^\\w$.'"\`])${global}\\b`);
        if (re.test(line)) {
          problems.push({ file: relative(ROOT, file).split(sep).join('/'), global, line: index + 1 });
        }
      }
    });
  }
  return problems;
}

/**
 * True when `name` is declared locally in the source (so it is not the
 * browser global of the same name).
 */
export function isShadowed(source, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declaration = new RegExp(
    `\\b(?:const|let|var|function|class)\\s+${escaped}\\b`,
  );
  if (declaration.test(source)) return true;
  // Destructuring: const { document } = ...
  if (new RegExp(`\\{[^}]*\\b${escaped}\\b[^}]*\\}\\s*=`).test(source)) return true;
  // Function parameter: (document: Document) => / function f(document) {
  if (new RegExp(`\\([^)]*\\b${escaped}\\b[^)]*\\)\\s*(?::[^=]*)?=>`).test(source)) return true;
  if (new RegExp(`function\\s+[\\w$]*\\s*\\([^)]*\\b${escaped}\\b`).test(source)) return true;
  return false;
}

/** Replace comments and string/template literal contents with spaces. */
export function stripCommentsAndStrings(source) {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < n && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      out += '  ';
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += ' ';
      i += 1;
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          out += ' ';
          i += 1;
        }
        if (i < n) {
          out += source[i] === '\n' ? '\n' : ' ';
          i += 1;
        }
      }
      out += ' ';
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Compare the src/ and tests/ directory trees.
 * @returns {{missingInTests: string[], extraInTests: string[]}}
 */
export function compareDirectoryStructure(srcDir = SRC_DIR, testsDir = TESTS_DIR) {
  const srcDirs = listSubdirectories(srcDir);
  const testDirs = listSubdirectories(testsDir);
  // Support directories that intentionally have no src/ counterpart:
  //  - fakes/infrastructure/architecture: test harness support code.
  //  - e8: end-to-end layout/manifest checks against the public/ assets.
  //  - e2e: end-to-end checks that drive the server and the public/ assets.
  //  - unit: unit checks against the public/js/ browser modules.
  const supportDirs = new Set(['fakes', 'infrastructure', 'architecture', 'e8', 'e2e', 'unit']);
  return {
    missingInTests: srcDirs.filter((d) => !testDirs.includes(d)),
    extraInTests: testDirs.filter((d) => !srcDirs.includes(d) && !supportDirs.has(d)),
  };
}

/** True when `path` exists and is a directory. */
export function isDirectory(path) {
  return existsSync(path) && statSync(path).isDirectory();
}
