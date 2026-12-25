// Test: Frontend Structure (E8-G1)
// Verifies public/ frontend with plain ES modules, static serving, SW caching.
//
// Acceptance criteria covered here:
//   - Server serves public/ statically at /
//   - index.html loads without errors in a browser (module entry, manifest,
//     service-worker registration, no unresolved element ids)
//   - All imports resolve via relative paths
//   - Service worker caches all public/ assets

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const TEST_PORT = 4701;

/** Every file under public/ as a root-relative URL (e.g. "/css/app.css"). */
function listPublicAssets(dir = PUBLIC_DIR, prefix = '') {
  const entries = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      entries.push(...listPublicAssets(path.join(dir, entry.name), rel));
    } else {
      entries.push(rel);
    }
  }
  return entries;
}

/** Collect the module specifiers imported by a JS module. */
function collectImports(filePath) {
  const source = fs.readFileSync(filePath, 'utf-8');
  const specifiers = [];
  const patterns = [
    /\bimport\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/g,
    /\bexport\s+(?:\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(source)) !== null) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

describe('E8-G1: Frontend Structure', () => {
  let server;

  before(async () => {
    // Start a simple static server for testing
    server = http.createServer((req, res) => {
      let filePath = path.join(PUBLIC_DIR, req.url === '/' ? 'index.html' : req.url);

      // Security: prevent directory traversal
      if (!filePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      const ext = path.extname(filePath);
      const mimeTypes = {
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'application/javascript',
        '.mjs': 'application/javascript',
        '.json': 'application/json',
        '.svg': 'image/svg+xml',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.ico': 'image/x-icon',
        '.webmanifest': 'application/manifest+json'
      };

      fs.readFile(filePath, (err, content) => {
        if (err) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
        res.end(content);
      });
    });

    await new Promise((resolve) => server.listen(TEST_PORT, resolve));
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('public/index.html exists', () => {
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    assert.ok(fs.existsSync(indexPath), 'public/index.html should exist');
  });

  it('public/css/app.css exists', () => {
    const cssPath = path.join(PUBLIC_DIR, 'css', 'app.css');
    assert.ok(fs.existsSync(cssPath), 'public/css/app.css should exist');
  });

  it('public/js/app.mjs exists', () => {
    const appPath = path.join(PUBLIC_DIR, 'js', 'app.mjs');
    assert.ok(fs.existsSync(appPath), 'public/js/app.mjs should exist');
  });

  it('public/js/components/ directory exists with .mjs files', () => {
    const componentsDir = path.join(PUBLIC_DIR, 'js', 'components');
    assert.ok(fs.existsSync(componentsDir), 'public/js/components/ directory should exist');

    const files = fs.readdirSync(componentsDir);
    const mjsFiles = files.filter(f => f.endsWith('.mjs'));
    assert.ok(mjsFiles.length > 0, 'Should have at least one .mjs component file');
  });

  it('index.html loads without errors (has module script entry)', async () => {
    const response = await fetch(`http://localhost:${TEST_PORT}/`);
    const html = await response.text();

    assert.strictEqual(response.status, 200);
    assert.ok(html.includes('<script type="module"'), 'Should have module script entry');
    assert.ok(html.includes('app.mjs'), 'Should reference app.mjs');
    assert.ok(html.includes('manifest'), 'Should have manifest link');
  });

  it('Module imports resolve (no 404 for app.mjs)', async () => {
    const response = await fetch(`http://localhost:${TEST_PORT}/js/app.mjs`);
    assert.strictEqual(response.status, 200, 'app.mjs should be served');
    const content = await response.text();
    assert.ok(content.includes('import'), 'app.mjs should contain ES module imports');
  });

  it('CSS custom properties defined in app.css', () => {
    const cssPath = path.join(PUBLIC_DIR, 'css', 'app.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    assert.ok(css.includes('--'), 'Should have CSS custom properties (--*)');
    assert.ok(css.includes(':root'), 'Should define custom properties in :root');
  });

  it('Component .mjs files are served correctly', async () => {
    const componentsDir = path.join(PUBLIC_DIR, 'js', 'components');
    const files = fs.readdirSync(componentsDir).filter(f => f.endsWith('.mjs'));

    for (const file of files) {
      const response = await fetch(`http://localhost:${TEST_PORT}/js/components/${file}`);
      assert.strictEqual(response.status, 200, `${file} should be served`);
      const content = await response.text();
      assert.ok(content.includes('export'), `${file} should have exports`);
    }
  });

  it('Service worker file exists', () => {
    const swPath = path.join(PUBLIC_DIR, 'service-worker.js');
    assert.ok(fs.existsSync(swPath), 'public/service-worker.js should exist');
  });

  it('Service worker caches all public/ assets (precache manifest)', () => {
    const manifestPath = path.join(PUBLIC_DIR, 'precache-manifest.json');
    assert.ok(fs.existsSync(manifestPath), 'precache manifest should exist');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    assert.ok(Array.isArray(manifest), 'Precache manifest should be an array');
    assert.ok(manifest.length > 0, 'Precache manifest should have entries');

    const urls = manifest.map(entry => (typeof entry === 'string' ? entry : entry?.url));
    for (const url of urls) {
      assert.ok(typeof url === 'string' && url.startsWith('/'), `precache entry must be a root-relative URL: ${url}`);
    }

    // Every file that ships in public/ must be precached by the service worker.
    const assets = listPublicAssets();
    for (const asset of assets) {
      assert.ok(urls.includes(asset), `service worker must precache ${asset}`);
    }
    assert.ok(urls.includes('/'), 'the app shell root must be precached');
    assert.ok(urls.includes('/index.html'), 'index.html must be precached');
  });

  it('index.html references service worker', async () => {
    const response = await fetch(`http://localhost:${TEST_PORT}/`);
    const html = await response.text();
    assert.ok(html.includes('service-worker'), 'Should register service worker');
  });

  it('every relative import in public/ resolves to an existing file', () => {
    const moduleFiles = [
      path.join(PUBLIC_DIR, 'js', 'app.mjs'),
      ...fs.readdirSync(path.join(PUBLIC_DIR, 'js', 'components'))
        .filter(f => f.endsWith('.mjs'))
        .map(f => path.join(PUBLIC_DIR, 'js', 'components', f)),
    ];

    for (const file of moduleFiles) {
      for (const specifier of collectImports(file)) {
        if (!specifier.startsWith('.') && !specifier.startsWith('/')) continue;
        const base = specifier.startsWith('/')
          ? path.join(ROOT, specifier)
          : path.resolve(path.dirname(file), specifier);
        assert.ok(
          fs.existsSync(base),
          `${path.relative(ROOT, file)} imports "${specifier}" which does not exist`
        );
      }
    }
  });

  it('index.html element ids referenced by the frontend exist', () => {
    const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf-8');
    const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));

    // Ids the app entry point and components look up at runtime.
    const required = [
      'toolbar',
      'formula-bar',
      'col-headers',
      'row-headers',
      'grid-viewport',
      'spreadsheet',
      'corner-header',
      'sheet-tabs',
      'status-bar',
      'workbook-toolbar',
    ];
    for (const id of required) {
      assert.ok(ids.has(id), `index.html must define #${id}`);
    }
  });

  it('the project server serves public/ statically at /', async () => {
    const { createServer } = await import('../server.mjs');
    const appServer = createServer();
    await new Promise(resolve => appServer.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = appServer.address();
      const response = await fetch(`http://127.0.0.1:${port}/`);
      assert.strictEqual(response.status, 200, 'GET / must return index.html');
      const html = await response.text();
      assert.ok(html.includes('<script type="module"'), 'GET / must return the app shell');

      const asset = await fetch(`http://127.0.0.1:${port}/js/app.mjs`);
      assert.strictEqual(asset.status, 200, 'GET /js/app.mjs must be served statically');
      assert.match(asset.headers.get('content-type') ?? '', /javascript/);
    } finally {
      appServer.closeAllConnections?.();
      await new Promise(resolve => appServer.close(resolve));
    }
  });
});
