// US0276: API Catalog backend routes and version diff API
// Provides routes for listing catalogs, versions, and computing changelogs.
//
// Routes:
//   GET /api/portal/catalogs - list all catalogs with latest version
//   GET /api/portal/catalogs/:id/versions - list versions for a catalog
//   GET /api/portal/catalogs/:id/versions/:ver - get a specific version's full model
//   GET /api/portal/catalogs/:id/changelog?from=v1&to=v2 - get diff between versions

import { SESSION_COOKIE } from '../../auth/accounts.mjs';
import { parseCookies } from '../../auth/middleware.mjs';
import { requireRole } from '../../auth/middleware.mjs';
import { listCatalogs, getCatalog, getVersion, listVersions, getChangelog } from '../../portal/api-storage.mjs';
import { computeDiff } from '../../portal/api-model.mjs';

const CATALOG_PREFIX = '/api/portal/catalogs';

const READER_ROLES = ['reader', 'writer', 'owner'];

/**
 * Send a JSON response.
 */
function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

/**
 * Get the latest version for a catalog.
 * @param {string} catalogId
 * @param {object} db
 * @returns {string|null}
 */
function getLatestVersion(catalogId, db) {
  const versions = listVersions(catalogId, db);
  if (versions.length === 0) return null;
  // Return the most recent version (last in the array since ordered by imported_at ASC)
  return versions[versions.length - 1].version;
}

/**
 * Create the catalog route handlers.
 * @param {{db?: object, store?: object}} [options]
 * @returns {(req: any, res: any) => Promise<void>}
 */
export function createCatalogRoutes({ db, store } = {}) {
  const requireReader = requireRole(READER_ROLES);

  return async function catalogHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    // Parse session cookie and validate
    const cookies = parseCookies(req?.headers?.cookie);
    const token = cookies[SESSION_COOKIE];
    const account = token && store ? store.getSession(token) : null;
    
    if (!account) {
      sendJson(res, 401, { error: 'not authenticated' });
      return;
    }
    
    req.account = account;

    // Check role
    if (!READER_ROLES.includes(account.role)) {
      sendJson(res, 403, { error: 'forbidden' });
      return;
    }

    // Parse catalog ID from path
    const idMatch = pathname.match(/^\/api\/portal\/catalogs\/([^/]+)$/);
    const versionMatch = pathname.match(/^\/api\/portal\/catalogs\/([^/]+)\/versions\/([^/]+)$/);
    const changelogMatch = pathname.match(/^\/api\/portal\/catalogs\/([^/]+)\/changelog$/);

    // GET /api/portal/catalogs - list all catalogs with latest version
    if (method === 'GET' && pathname === CATALOG_PREFIX) {
      const catalogs = listCatalogs(db);
      const result = catalogs.map(c => ({
        id: c.id,
        name: c.name,
        style: c.style,
        latestVersion: getLatestVersion(c.id, db),
        updatedAt: c.updated_at || c.created_at,
      }));
      sendJson(res, 200, result);
      return;
    }

    // GET /api/portal/catalogs/:id - get catalog details
    if (method === 'GET' && idMatch) {
      const catalogId = idMatch[1];
      const catalog = getCatalog(catalogId, db);
      if (!catalog) {
        sendJson(res, 404, { error: 'catalog not found' });
        return;
      }
      sendJson(res, 200, catalog);
      return;
    }

    // GET /api/portal/catalogs/:id/versions - list versions
    if (method === 'GET' && pathname.startsWith(CATALOG_PREFIX + '/') && pathname.includes('/versions') && !versionMatch && !changelogMatch) {
      const catalogId = pathname.split('/')[4];
      // Check if catalog exists
      const catalog = getCatalog(catalogId, db);
      if (!catalog) {
        sendJson(res, 404, { error: 'catalog not found' });
        return;
      }
      const versions = listVersions(catalogId, db);
      const result = versions.map(v => ({
        version: v.version,
        spec_hash: v.spec_hash,
        imported_at: v.imported_at,
      }));
      sendJson(res, 200, result);
      return;
    }

    // GET /api/portal/catalogs/:id/versions/:ver - get specific version
    if (method === 'GET' && versionMatch) {
      const catalogId = versionMatch[1];
      const version = versionMatch[2];
      const model = getVersion(catalogId, version, db);
      if (!model) {
        sendJson(res, 404, { error: 'version not found' });
        return;
      }
      sendJson(res, 200, model);
      return;
    }

    // GET /api/portal/catalogs/:id/changelog?from=v1&to=v2
    if (method === 'GET' && changelogMatch) {
      const catalogId = changelogMatch[1];
      const fromVersion = url.searchParams.get('from');
      const toVersion = url.searchParams.get('to');

      if (!fromVersion || !toVersion) {
        sendJson(res, 400, { error: 'from and to query parameters required' });
        return;
      }

      // Get both versions to compute diff
      const fromModel = getVersion(catalogId, fromVersion, db);
      const toModel = getVersion(catalogId, toVersion, db);

      if (!fromModel || !toModel) {
        sendJson(res, 404, { error: 'version not found' });
        return;
      }

      // Debug
      console.log('FROM MODEL:', JSON.stringify(fromModel, null, 2));
      console.log('TO MODEL:', JSON.stringify(toModel, null, 2));

      const diff = computeDiff(fromModel, toModel);
      console.log('DIFF:', JSON.stringify(diff, null, 2));
      sendJson(res, 200, diff);
      return;
    }

    sendJson(res, 404, { error: 'Not Found' });
  };
}

/**
 * Mount the catalog routes on a router.
 * @param {{mount: (path: string, handler: Function) => void}} router
 * @param {{db?: object, store?: object}} [options]
 */
export function mountCatalogRoutes(router, { db, store } = {}) {
  const handler = createCatalogRoutes({ db, store });
  router.mount(CATALOG_PREFIX, handler);
}

export { CATALOG_PREFIX };
export default createCatalogRoutes;