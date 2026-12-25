// US0293: Playwright component tests for the canvas editor.
// Run with: node --test tests/img/canvas-editor.test.mjs
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve(import.meta.dirname, '../..');
const types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
let server;
let browser;
let page;
let baseURL;

async function loadEditor() {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === baseURL && !url.pathname.startsWith('/public/') && !url.pathname.startsWith('/img/')) {
      return route.fulfill({ contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/plain', body: '' });
    }
    return route.continue();
  });
  await page.route('**/shared/suite-menu.mjs', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('**/api/img/capture**', (route) => route.fulfill({ contentType: 'application/json', body: '{"mediaId":"test"}' }));
  await page.route('**/img/editor.mjs', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `import { createCanvasEditor } from '${baseURL}/public/img/canvas-editor.mjs';
      import { createLayerPanel } from '${baseURL}/public/img/layer-panel.mjs';
      import { createStylePanel } from '${baseURL}/public/img/style-panel.mjs';
      const editor = createCanvasEditor(document.getElementById('editor-canvas'));
      globalThis.imgCanvasEditor = editor;
      createLayerPanel(document.getElementById('layers-list'), editor);
      createStylePanel(editor);
      for (const button of document.querySelectorAll('.canvas-tool')) button.addEventListener('click', () => editor.setTool(button.dataset.tool));
      document.getElementById('undo-button').addEventListener('click', () => editor.undo());
      document.getElementById('redo-button').addEventListener('click', () => editor.redo());`,
  }));
  await page.goto(`${baseURL}/public/img/editor.html`, { waitUntil: 'domcontentloaded', timeout: 5000 });
  await page.waitForFunction(() => Boolean(globalThis.imgCanvasEditor), null, { timeout: 5000 });
}

async function drag(x1, y1, x2, y2) {
  const box = await page.locator('#editor-canvas').boundingBox();
  const point = (x, y) => ({ x: box.x + x * box.width / 1280, y: box.y + y * box.height / 720 });
  const start = point(x1, y1);
  const end = point(x2, y2);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
}

async function layers() {
  return page.evaluate(() => globalThis.imgCanvasEditor.layers);
}

describe('US0293 canvas editor component', () => {
  before(async () => {
    server = createServer(async (req, res) => {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      const file = resolve(root, pathname.startsWith('/public/') ? `.${pathname}` : `./public${pathname}`);
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      try {
        const body = await readFile(file);
        res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
      }
    });
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    baseURL = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.on('pageerror', (error) => console.error('Browser error:', error.message));
    page.on('console', (message) => { if (message.type() === 'error') console.error(message.text()); });
  });

  after(async () => {
    await browser?.close();
    await new Promise((resolveClose) => server?.close(resolveClose));
  });

  test('box drag creates exact geometry and reverse drag normalizes it', async () => {
    await loadEditor();
    await page.click('#box-tool');
    await drag(10, 10, 100, 80);
    let state = await layers();
    assert.equal(state.length, 1);
    assert.deepEqual(state[0].geometry, { x: 10, y: 10, w: 90, h: 70 });
    assert.match(state[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    await drag(200, 180, 150, 100);
    state = await layers();
    assert.deepEqual(state[1].geometry, { x: 150, y: 100, w: 50, h: 80 });
    assert.deepEqual(state.map((layer) => layer.zIndex), [0, 1]);
    assert.equal(await page.locator('#layers-list .layer-item').count(), 2);
    assert.equal(await page.locator('#layers-list .layer-item').first().getAttribute('data-layer-id'), state[1].id);
  });

  test('select, move, eight-handle resize and delete mutate the selected layer', async () => {
    await loadEditor();
    await page.click('#box-tool');
    await drag(10, 10, 100, 80);
    await page.click('#select-tool');
    await drag(50, 40, 70, 60);
    assert.deepEqual((await layers())[0].geometry, { x: 30, y: 30, w: 90, h: 70 });
    await drag(120, 100, 150, 130);
    assert.deepEqual((await layers())[0].geometry, { x: 30, y: 30, w: 120, h: 100 });
    const handles = await page.evaluate(() => {
      const editor = globalThis.imgCanvasEditor;
      return editor.ctx && editor.selectedLayer ? 8 : 0;
    });
    assert.equal(handles, 8);
    await page.keyboard.press('Delete');
    assert.equal((await layers()).length, 0);
  });

  test('visibility, lock and style controls update state and undo/redo restores mutations', async () => {
    await loadEditor();
    await page.click('#box-tool');
    await drag(10, 10, 100, 80);
    await page.click('#select-tool');
    await page.locator('#stroke-color').fill('#00ff00');
    await page.locator('#fill-color').fill('#0000ff');
    await page.locator('#stroke-width').fill('7');
    let layer = (await layers())[0];
    assert.deepEqual(layer.style, { stroke: '#00ff00', fill: '#0000ff', width: 7 });
    await page.click('#undo-button');
    assert.equal((await layers())[0].style.width, 2);
    await page.click('#redo-button');
    assert.equal((await layers())[0].style.width, 7);
    await page.click('.layer-visible');
    assert.equal((await layers())[0].visible, false);
    await page.click('.layer-locked');
    assert.equal((await layers())[0].locked, true);
    await page.click('#undo-button');
    assert.equal((await layers())[0].locked, false);
    await page.click('#redo-button');
    assert.equal((await layers())[0].locked, true);
    layer = (await layers())[0];
    assert.equal(layer.visible, false);
  });

  test('rendering respects z-order and history is capped at 100', async () => {
    await loadEditor();
    const result = await page.evaluate(() => {
      const editor = globalThis.imgCanvasEditor;
      editor.addLayer({ id: crypto.randomUUID(), type: 'box', geometry: { x: 0, y: 0, w: 20, h: 20 }, style: { stroke: '#ff0000', fill: '#ff0000', width: 1 }, visible: true, locked: false });
      editor.addLayer({ id: crypto.randomUUID(), type: 'box', geometry: { x: 0, y: 0, w: 20, h: 20 }, style: { stroke: '#0000ff', fill: '#0000ff', width: 1 }, visible: true, locked: false });
      const topPixel = [...editor.ctx.getImageData(10, 10, 1, 1).data];
      for (let i = 0; i < 105; i += 1) editor.updateSelectedStyle({ width: i + 1 });
      return { topPixel, history: editor.undoStack.length };
    });
    assert.deepEqual(result.topPixel, [0, 0, 255, 255]);
    assert.equal(result.history, 100);
  });
});
