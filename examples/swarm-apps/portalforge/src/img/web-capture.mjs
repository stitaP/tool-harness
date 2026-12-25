// US0292: Playwright web capture for a single viewport.
// Captures a web page at a given URL and viewport preset and returns a PNG Buffer.
// Full-page / scrolling capture is deferred to a later story.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readJsonBody } from '../server/routes/media.mjs';

/** Viewport presets accepted by the API and the UI panel. */
export const VIEWPORT_PRESETS = Object.freeze({
  desktop: Object.freeze({ width: 1280, height: 720 }),
  tablet: Object.freeze({ width: 768, height: 1024 }),
  mobile: Object.freeze({ width: 375, height: 667 }),
});

/** Default navigation/screenshot timeout in milliseconds. */
export const DEFAULT_CAPTURE_TIMEOUT_MS = 30000;

/**
 * Resolve a viewport preset name (or an explicit {width,height}) to a viewport.
 * @param {string|{width:number,height:number}} viewport
 * @returns {{width:number,height:number}}
 */
export function resolveViewport(viewport) {
  if (viewport && typeof viewport === 'object') {
    const width = Number(viewport.width);
    const height = Number(viewport.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw validationError('viewport must have positive width and height');
    }
    return { width: Math.floor(width), height: Math.floor(height) };
  }
  const name = String(viewport ?? '').trim();
  const preset = VIEWPORT_PRESETS[name];
  if (!preset) {
    throw validationError(
      `viewport must be one of ${Object.keys(VIEWPORT_PRESETS).join(', ')}`,
    );
  }
  return { ...preset };
}

/**
 * Validate a URL for capture. Only http(s) URLs are allowed.
 * @param {string} url
 * @returns {string} the normalized URL
 */
export function validateCaptureUrl(url) {
  const raw = String(url ?? '').trim();
  if (!raw) throw validationError('url is required');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw validationError('url must be a valid absolute URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw validationError('url must use http or https');
  }
  return parsed.toString();
}

function validationError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/**
 * Load the real Playwright module lazily so the module can be imported (and
 * unit tested with a fake adapter) even when Playwright is not installed.
 * TODO_VERIFY: Playwright is expected as a devDependency from E1; it is not
 * present in this worktree's package.json, so the import is deferred.
 * @returns {Promise<any>}
 */
export async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch (error) {
    const err = new Error(
      `Playwright is not available: ${error?.message || 'module not found'}`,
    );
    err.status = 500;
    throw err;
  }
}

/**
 * Capture a web page at the given URL and viewport.
 *
 * @param {string} url - absolute http(s) URL
 * @param {string|{width:number,height:number}} viewport - preset name or explicit size
 * @param {{playwright?:any, timeoutMs?:number}} [options]
 *   playwright: adapter with `chromium.launch()` (defaults to the real Playwright)
 * @returns {Promise<Buffer>} PNG buffer
 */
export async function captureUrl(url, viewport, options = {}) {
  const target = validateCaptureUrl(url);
  const size = resolveViewport(viewport);
  const timeout = Number(options.timeoutMs) > 0
    ? Number(options.timeoutMs)
    : DEFAULT_CAPTURE_TIMEOUT_MS;

  const playwright = options.playwright ?? (await loadPlaywright());
  const browser = await playwright.chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: size });
    await page.goto(target, { waitUntil: 'load', timeout });
    const shot = await page.screenshot({ type: 'png' });
    return Buffer.isBuffer(shot) ? shot : Buffer.from(shot);
  } finally {
    try {
      await browser.close();
    } catch {
      // closing must never mask the capture result
    }
  }
}

/**
 * Validate the JSON body of POST /api/img/web-capture.
 * @param {{url?:string, viewport?:string}} body
 * @returns {{url:string, viewport:{width:number,height:number}, preset:string}}
 */
export function validateWebCaptureRequest(body) {
  const url = validateCaptureUrl(body?.url);
  const rawViewport = body?.viewport ?? 'desktop';
  const preset = String(rawViewport).trim();
  if (!Object.prototype.hasOwnProperty.call(VIEWPORT_PRESETS, preset)) {
    throw validationError(
      `viewport must be one of ${Object.keys(VIEWPORT_PRESETS).join(', ')}`,
    );
  }
  return { url, viewport: { ...VIEWPORT_PRESETS[preset] }, preset };
}

/**
 * Create the POST /api/img/web-capture handler.
 *
 * @param {{library:object, capture?:Function, savePng?:Function, timeoutMs?:number}} options
 *   library: media library service (createMedia)
 *   capture: capture function (defaults to captureUrl)
 *   savePng: async (buffer, filename) => relative path (defaults to uploads/img)
 * @returns {(req:any, res:any)=>Promise<void>}
 */
export function createWebCaptureHandler(options = {}) {
  const library = options.library;
  if (!library || typeof library.createMedia !== 'function') {
    throw new Error('createWebCaptureHandler needs a media library');
  }
  const capture = options.capture ?? captureUrl;
  const timeoutMs = options.timeoutMs ?? DEFAULT_CAPTURE_TIMEOUT_MS;
  const savePng = options.savePng ?? defaultSavePng;

  return async function webCaptureHandler(req, res) {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (error) {
      sendJson(res, Number(error?.status) || 400, {
        error: error?.message || 'Invalid JSON body',
      });
      return;
    }

    let request;
    try {
      request = validateWebCaptureRequest(body);
    } catch (error) {
      sendJson(res, Number(error?.status) || 400, {
        error: error?.message || 'Invalid request',
      });
      return;
    }

    try {
      const png = await capture(request.url, request.viewport, { timeoutMs });
      const filename = `web-capture-${Date.now()}.png`;
      const storedPath = await savePng(png, filename);
      const media = library.createMedia({
        project_id: body?.project_id ?? null,
        type: 'image',
        path: storedPath,
        title: `Web capture ${request.url}`,
        tags: ['capture', 'web', request.preset],
      });
      sendJson(res, 200, {
        mediaId: media.id,
        media,
        url: `/uploads/img/${filename}`,
        viewport: request.viewport,
      });
    } catch (error) {
      sendJson(res, Number(error?.status) || 500, {
        error: error?.message || 'Web capture failed',
      });
    }
  };
}

async function defaultSavePng(png, filename) {
  const uploadsDir = path.resolve(process.cwd(), 'uploads', 'img');
  await mkdir(uploadsDir, { recursive: true });
  await writeFile(path.join(uploadsDir, filename), png);
  return `img/${filename}`;
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

export default { captureUrl, resolveViewport, validateCaptureUrl, createWebCaptureHandler };
