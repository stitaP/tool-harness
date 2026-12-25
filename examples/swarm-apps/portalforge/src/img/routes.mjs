// US0266: Role-enforced HTTP routes for PortalForge Img.
// Writers and owners capture, annotate and manage images; readers may search
// the shared library and read exports for insertion into documentation.

import { createAccounts } from '../auth/accounts.mjs';
import { requireAuth } from '../auth/middleware.mjs';
import { requireRole } from '../auth/roles.mjs';
import { createLibrary } from '../media/library.mjs';
import { readJsonBody } from '../server/routes/media.mjs';
import { buildFullScreenCmd } from './capture.mjs';
import { createWebCaptureHandler } from './web-capture.mjs';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const IMG_PREFIX = '/img';
export const IMG_WRITER_ROLES = ['writer', 'owner'];
export const IMG_READER_ROLES = ['reader', 'writer', 'owner'];

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function mediaInput(body, fallback = {}) {
  return {
    project_id: body?.project_id ?? fallback.project_id ?? null,
    type: 'image',
    path: body?.path ?? fallback.path,
    title: body?.title ?? fallback.title ?? '',
    tags: body?.tags ?? fallback.tags ?? [],
  };
}

/**
 * Create the Img route handler on top of the shared media library.
 * @param {{db?:object, store?:object, library?:object}} [options]
 * @returns {(req:any, res:any)=>Promise<void>}
 */
export function createImgRoutes(options = {}) {
  const db = options.db ?? options.store?.db ?? null;
  if (!db && !options.library) throw new Error('createImgRoutes needs a db or a library');
  const library = options.library ?? createLibrary(db);
  const store = options.store ?? (db ? createAccounts(db) : null);
  const authenticate = requireAuth(store ?? { getSession: () => null });
  const requireWriter = requireRole(IMG_WRITER_ROLES);
  const requireReader = requireRole(IMG_READER_ROLES);

  function dispatch(req, res, guard, handler) {
    authenticate(req, res, () => {
      try {
        guard(req, res, () => {
          Promise.resolve(handler(req, res)).catch((error) => {
            sendJson(res, Number(error?.status) || 500, {
              error: error?.message || 'Internal Server Error',
            });
          });
        });
      } catch (error) {
        sendJson(res, Number(error?.status) || 500, {
          error: error?.message || 'Internal Server Error',
        });
      }
    });
  }

  async function createCapture(req, res) {
    const body = await readJsonBody(req);
    const media = library.createMedia(mediaInput(body, { path: 'captures/untitled.png' }));
    sendJson(res, 201, { media });
  }

  // US0291: POST /api/img/capture?delay=2 — run the OS full-screen capture
  // command, read the PNG from stdout, save it and register it in the library.
  async function captureScreen(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const rawDelay = url.searchParams.get('delay') ?? '0';
    const delay = Number(rawDelay);
    if (!Number.isFinite(delay) || delay < 0 || delay > 10) {
      sendJson(res, 400, { error: 'delay must be a number between 0 and 10' });
      return;
    }

    const argv = buildFullScreenCmd(process.platform, delay);
    const [cmd, ...args] = argv;

    const png = await new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks = [];
      child.stdout.on('data', (c) => chunks.push(c));
      child.on('error', reject);
      child.on('close', (code) => {
        const buf = Buffer.concat(chunks);
        if (code !== 0) {
          reject(Object.assign(new Error(`capture command exited with code ${code}`), { status: 500 }));
        } else if (buf.length === 0) {
          reject(Object.assign(new Error('capture command produced no output'), { status: 500 }));
        } else {
          resolve(buf);
        }
      });
    });

    const uploadsDir = path.resolve(process.cwd(), 'uploads', 'img');
    await mkdir(uploadsDir, { recursive: true });
    const filename = `capture-${Date.now()}.png`;
    await writeFile(path.join(uploadsDir, filename), png);

    const media = library.createMedia({
      project_id: null,
      type: 'image',
      path: `img/${filename}`,
      title: `Screen capture ${new Date().toISOString()}`,
      tags: ['capture', 'screenshot'],
    });
    sendJson(res, 200, { mediaId: media.id, url: `/uploads/img/${filename}` });
  }

  // US0292: POST /api/img/web-capture - capture a web page with Playwright.
  const webCaptureHandler = createWebCaptureHandler({ library });

  async function captureWebPage(req, res) {
    return webCaptureHandler(req, res);
  }

  async function listLibrary(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const media = library.listMedia({
      q: url.searchParams.get('q') ?? undefined,
      tag: url.searchParams.get('tag') ?? undefined,
      project_id: url.searchParams.get('project_id') ?? undefined,
      type: 'image',
      limit: url.searchParams.get('limit') ?? undefined,
      offset: url.searchParams.get('offset') ?? undefined,
    });
    sendJson(res, 200, { media, total: media.length });
  }

  async function updateLibrary(req, res, id) {
    const body = await readJsonBody(req);
    const changes = {};
    for (const key of ['title', 'tags', 'project_id']) {
      if (body?.[key] !== undefined) changes[key] = body[key];
    }
    sendJson(res, 200, { media: library.updateMedia(id, changes) });
  }

  async function deleteLibrary(req, res, id) {
    sendJson(res, 200, { media: library.deleteMedia(id) });
  }

  async function saveEditor(req, res, id) {
    const body = await readJsonBody(req);
    const media = id
      ? library.updateMedia(id, {
          title: body?.title,
          tags: body?.tags,
          project_id: body?.project_id,
        })
      : library.createMedia(mediaInput(body, { path: 'editor/untitled.png' }));
    sendJson(res, id ? 200 : 201, { media });
  }

  async function listExports(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const id = url.searchParams.get('id');
    if (id) {
      const media = library.getMedia(id);
      if (!media) {
        sendJson(res, 404, { error: 'media not found' });
        return;
      }
      sendJson(res, 200, { media });
      return;
    }
    sendJson(res, 200, { exports: library.listMedia({ type: 'image' }) });
  }

  return async function imgRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    let pathname = url.pathname.replace(/\/$/, '') || '/';
    // The same handler is mounted at /img and at /api/img, so strip the API
    // prefix before matching the paths below.
    if (pathname === '/api/img') pathname = '/';
    else if (pathname.startsWith('/api/img/')) pathname = pathname.slice('/api/img'.length);
    const method = req.method ?? 'GET';

    if (pathname === '/img/captures' && method === 'POST') {
      return dispatch(req, res, requireWriter, createCapture);
    }
    // US0291: full-screen capture API (mounted under /api, see mountApiImgRoutes).
    if (pathname === '/capture' && method === 'POST') {
      return dispatch(req, res, requireWriter, captureScreen);
    }
    // US0292: web capture API (mounted under /api, see mountApiImgRoutes).
    if (pathname === '/web-capture' && method === 'POST') {
      return dispatch(req, res, requireWriter, captureWebPage);
    }
    if (pathname === '/img/library' && method === 'GET') {
      return dispatch(req, res, requireReader, listLibrary);
    }
    if (pathname === '/img/library' && method === 'POST') {
      return dispatch(req, res, requireWriter, createCapture);
    }
    if (pathname === '/img/exports' && method === 'GET') {
      return dispatch(req, res, requireReader, listExports);
    }

    const libraryMatch = pathname.match(/^\/img\/library\/([^/]+)$/);
    if (libraryMatch && method === 'PUT') {
      return dispatch(req, res, requireWriter, (rq, rs) =>
        updateLibrary(rq, rs, decodeURIComponent(libraryMatch[1])));
    }
    if (libraryMatch && method === 'DELETE') {
      return dispatch(req, res, requireWriter, (rq, rs) =>
        deleteLibrary(rq, rs, decodeURIComponent(libraryMatch[1])));
    }

    const editorMatch = pathname.match(/^\/img\/editor(?:\/([^/]+))?$/);
    if (editorMatch && (method === 'POST' || method === 'PUT')) {
      return dispatch(req, res, requireWriter, (rq, rs) =>
        saveEditor(rq, rs, editorMatch[1] ? decodeURIComponent(editorMatch[1]) : null));
    }

    sendJson(res, 404, { error: 'Not Found' });
  };
}

/** Mount Img routes on the shared router. */
export function mountImgRoutes(router, options = {}) {
  router.mount(IMG_PREFIX, createImgRoutes(options));
  return router;
}

/** US0291: mount the capture API at /api/img (POST /api/img/capture). */
export function mountApiImgRoutes(router, options = {}) {
  router.mount('/api/img', createImgRoutes(options));
  return router;
}

export default createImgRoutes;
