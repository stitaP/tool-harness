// US0292: Tests for Playwright web capture (single viewport).
// Covers the card's acceptance criteria:
//   - captureUrl(url, viewport) returns a PNG Buffer and sets the viewport
//     before taking the screenshot
//   - the API route accepts a viewport preset and returns a mediaId
//   - the media library row is inserted for a successful capture
//   - invalid URL -> 400, Playwright error -> 500 with the error message
// and the card's test cases:
//   - captureUrl('http://example.com', {width:1280,height:720}) sets viewport
//     then screenshots
//   - invalid URL returns 400; Playwright error returns 500 with message

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  captureUrl,
  createWebCaptureHandler,
  resolveViewport,
  validateCaptureUrl,
  validateWebCaptureRequest,
  VIEWPORT_PRESETS,
} from '../../src/img/web-capture.mjs';
import { createFakePlaywright, FAKE_PNG } from '../fixtures/fake-playwright.mjs';
import { openDatabase } from '../../src/db/sqlite.mjs';
import { createLibrary } from '../../src/media/library.mjs';

function makeRes() {
  const res = {
    statusCode: null,
    body: null,
    headers: {},
    writeHead(status, headers) {
      res.statusCode = status;
      res.headers = headers ?? {};
      return res;
    },
    end(payload) {
      res.body = payload ? JSON.parse(payload) : null;
      return res;
    },
  };
  return res;
}

function makeReq(body) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    method: 'POST',
    url: '/api/img/web-capture',
    headers: { host: 'localhost' },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(raw);
    },
  };
}

describe('captureUrl', () => {
  test('sets the viewport then screenshots and returns a PNG Buffer', async () => {
    const { playwright, calls } = createFakePlaywright();
    const png = await captureUrl('http://example.com', { width: 1280, height: 720 }, { playwright });

    assert.ok(Buffer.isBuffer(png), 'captureUrl must return a Buffer');
    assert.deepEqual(png, FAKE_PNG);

    const types = calls.map((c) => c.type);
    assert.deepEqual(types, ['launch', 'newPage', 'goto', 'screenshot', 'close']);

    const newPage = calls.find((c) => c.type === 'newPage');
    assert.deepEqual(newPage.options.viewport, { width: 1280, height: 720 });

    const shot = calls.find((c) => c.type === 'screenshot');
    assert.equal(shot.options.type, 'png');

    // viewport must be applied before the screenshot is taken
    assert.ok(types.indexOf('newPage') < types.indexOf('screenshot'));
  });

  test('resolves viewport presets', () => {
    assert.deepEqual(resolveViewport('desktop'), { width: 1280, height: 720 });
    assert.deepEqual(resolveViewport('tablet'), { width: 768, height: 1024 });
    assert.deepEqual(resolveViewport('mobile'), { width: 375, height: 667 });
    assert.throws(() => resolveViewport('huge'), /viewport must be one of/);
  });

  test('rejects an invalid URL', () => {
    assert.throws(() => validateCaptureUrl('not a url'), /valid absolute URL/);
    assert.throws(() => validateCaptureUrl('ftp://example.com'), /http or https/);
    assert.throws(() => validateCaptureUrl(''), /url is required/);
  });

  test('propagates a Playwright error', async () => {
    const { playwright } = createFakePlaywright({ error: new Error('navigation failed') });
    await assert.rejects(
      () => captureUrl('http://example.com', 'desktop', { playwright }),
      /navigation failed/,
    );
  });
});

describe('POST /api/img/web-capture', () => {
  test('returns a mediaId and inserts the media library row', async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'portalforge-web-capture-'));
    const db = openDatabase(':memory:');
    try {
      const library = createLibrary(db, { mediaRoot: tmpDir });
      const { playwright, calls } = createFakePlaywright();
      const handler = createWebCaptureHandler({
        library,
        capture: (url, viewport, options) => captureUrl(url, viewport, { ...options, playwright }),
        savePng: async () => 'img/web-capture-test.png',
      });

      const res = makeRes();
      await handler(makeReq({ url: 'http://example.com', viewport: 'tablet' }), res);

      assert.equal(res.statusCode, 200);
      assert.ok(res.body.mediaId, 'response must include mediaId');
      assert.deepEqual(res.body.viewport, { width: 768, height: 1024 });

      const newPage = calls.find((c) => c.type === 'newPage');
      assert.deepEqual(newPage.options.viewport, { width: 768, height: 1024 });

      const media = library.getMedia(res.body.mediaId);
      assert.ok(media, 'media row must exist in the library');
      assert.equal(media.type, 'image');
      assert.equal(media.path, 'img/web-capture-test.png');
      assert.ok(media.tags.includes('web'));
    } finally {
      db.close();
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('invalid URL returns 400', async () => {
    const library = { createMedia: () => { throw new Error('should not be called'); } };
    const handler = createWebCaptureHandler({
      library,
      capture: async () => FAKE_PNG,
      savePng: async () => 'img/x.png',
    });

    const res = makeRes();
    await handler(makeReq({ url: 'not-a-url', viewport: 'desktop' }), res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /valid absolute URL/);
  });

  test('invalid viewport preset returns 400', async () => {
    const library = { createMedia: () => { throw new Error('should not be called'); } };
    const handler = createWebCaptureHandler({
      library,
      capture: async () => FAKE_PNG,
      savePng: async () => 'img/x.png',
    });

    const res = makeRes();
    await handler(makeReq({ url: 'http://example.com', viewport: 'watch' }), res);

    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /viewport must be one of/);
  });

  test('a Playwright error returns 500 with the message', async () => {
    const library = { createMedia: () => { throw new Error('should not be called'); } };
    const handler = createWebCaptureHandler({
      library,
      capture: async () => { throw new Error('browser crashed'); },
      savePng: async () => 'img/x.png',
    });

    const res = makeRes();
    await handler(makeReq({ url: 'http://example.com', viewport: 'desktop' }), res);

    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, 'browser crashed');
  });
});

describe('validateWebCaptureRequest', () => {
  test('defaults to the desktop preset', () => {
    const request = validateWebCaptureRequest({ url: 'http://example.com' });
    assert.equal(request.preset, 'desktop');
    assert.deepEqual(request.viewport, VIEWPORT_PRESETS.desktop);
  });
});
