// US0258: Mount every API route module on one router.
//   /api/auth     -> src/server/routes/auth.mjs     (US0253)
//   /api/media    -> src/server/routes/media.mjs    (US0254)
//   /api/projects -> src/server/routes/projects.mjs (US0255)
//   /api/settings -> src/server/routes/settings.mjs (US0257)
//   /api/ai       -> src/ai/routes.mjs              (US0267)
// The router itself already serves /healthz and /api/suite-menu (US0251).
// NO REUSE - The card spec requires specific route mounting that differs from
// dineflow's owner-dashboard.ts and gridsight's load-table.mjs patterns.

import { createAccounts } from '../../auth/accounts.mjs';
import { requireAuth } from '../../auth/middleware.mjs';
import { mountAuthRoutes } from './auth.mjs';
import { mountMediaRoutes } from './media.mjs';
import { mountProjectsRoutes } from './projects.mjs';
import { createSettingsRoutes } from './settings.mjs';
import { mountAIRoutes } from '../../ai/routes.mjs';
import { mountSettingsRoutes as mountAdminSettingsRoutes } from '../../settings/routes.mjs';
import { mountDocsRoutes } from './docs.mjs';
import { mountImgRoutes, mountApiImgRoutes } from '../../img/routes.mjs';
import { mountAIAppsRoutes } from './ai-apps.mjs';
import { mountVidLibraryRoutes } from '../../routes/vid-library.mjs';
import { mountCatalogRoutes } from '../../routes/portal/catalog.mjs';
import { mountTryItRoutes } from '../../routes/portal/try-it.mjs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Browser modules that live in src/ because Node tests import them too. public/portal/reference.mjs imports
// '../../src/portal/reference/index.mjs', which the browser asks for as /src/portal/reference/index.mjs; the static
// server serves only public/, so the reference page stayed empty (found by how-to video 3, US0353). Only these folders,
// only plain file names.
const BROWSER_SRC = { '/src/portal/reference/': '../../portal/reference/' };
function mountBrowserSrc(router) {
  for (const [prefix, rel] of Object.entries(BROWSER_SRC)) {
    const dir = fileURLToPath(new URL(rel, import.meta.url));
    router.mount(prefix, async (req, res) => {
      const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(prefix.length));
      if (req.method !== 'GET' || !/^[a-z0-9-]+\.mjs$/.test(name)) { res.writeHead(404); res.end(); return; }
      try {
        const body = await readFile(dir + name);
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
        res.end(body);
      } catch { res.writeHead(404); res.end(); }
    });
  }
}

const SETTINGS_PREFIX = '/api/settings';

/**
 * Mount all API routes on a router instance.
 *
 * @param {{mount:(path:string, handler:Function)=>void}} router
 * @param {{db?:object, store?:object, library?:object, autoSaveIntervalMs?:number}} [options]
 * @returns the router
 */
export function mountAllRoutes(router, options = {}) {
  const db = options.db ?? null;
  const store = options.store ?? (db ? createAccounts(db) : null);
  mountAuthRoutes(router, { ...options, store });
  mountMediaRoutes(router, { ...options, store });
  mountProjectsRoutes(router, { ...options, store });
  mountAIRoutes(router, { ...options, store });
  // US0321: client app registration and agent permissions
  mountAIAppsRoutes(router, { ...options, db, store });
  mountAdminSettingsRoutes(router, { ...options, store });
  // US0285: docs tree + full-text search (public read-only routes).
  if (db) mountDocsRoutes(router, { ...options, db });
  // US0266/US0291: role-enforced Img routes (captures, editor, library).
  mountImgRoutes(router, { ...options, store });
  // US0291: POST /api/img/capture runs the OS capture command and saves the PNG.
  mountApiImgRoutes(router, { ...options, store });
  // US0308: Vid project library page and API (/vid/library, /vid/library/:id).
  mountVidLibraryRoutes(router, { ...options, store });
  // US0276: API catalog routes (list catalogs, versions, changelog diff).
  if (db) mountCatalogRoutes(router, { ...options, db, store });
  // US0278: Try-It console proxy (allow-list, variables, mock, MCP).
  mountTryItRoutes(router, { ...options, db, store });
  mountBrowserSrc(router);
  // Settings routes read req.account, so resolve the session first (US0257).
  const settingsHandler = createSettingsRoutes(options);
  const authenticate = requireAuth(store ?? { getSession: () => null });
  router.mount(SETTINGS_PREFIX, (req, res) => {
    authenticate(req, res, () => { settingsHandler(req, res); });
  });
  return router;
}

export default mountAllRoutes;