// US0268: Owner administration for API keys, account roles and rate plans.
// Reuses the account/session store, API-key service and rate-limit service.

import { createAccounts, ROLES } from '../auth/accounts.mjs';
import { requireAuth } from '../auth/middleware.mjs';
import { requireRole } from '../auth/roles.mjs';
import {
  applyApiKeysMigration,
  createKey,
  listKeys,
  revokeKey,
} from '../auth/api-keys.mjs';
import { listPlans, upsertPlan } from '../auth/rate-limits.mjs';
import { readJsonBody } from '../server/routes/auth.mjs';

export const SETTINGS_PREFIX = '/settings';
export const SETTINGS_API_PREFIX = '/settings/api';

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(html);
}

function settingsPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#2563eb">
  <title>Administration settings — PortalForge</title>
  <link rel="stylesheet" href="/shared/styles.css">
  <link rel="stylesheet" href="/settings/settings.css">
  <script type="module" src="/shared/suite-menu.mjs"></script>
  <script type="module" src="/settings/index.mjs"></script>
</head>
<body>
  <suite-menu data-tool="settings"></suite-menu>
  <main id="settings-app" class="settings-app">
    <h1>Administration settings</h1>
    <p>Manage API keys, account roles and rate-limit plans.</p>
    <div class="settings-tabs" role="tablist" aria-label="Administration settings">
      <button id="api-keys-tab" role="tab" aria-selected="true" aria-controls="api-keys-panel" data-tab="api-keys">API Keys</button>
      <button id="accounts-tab" role="tab" aria-selected="false" aria-controls="accounts-panel" data-tab="accounts">Accounts</button>
      <button id="plans-tab" role="tab" aria-selected="false" aria-controls="plans-panel" data-tab="plans">Rate Plans</button>
    </div>
    <p id="settings-status" role="status" aria-live="polite"></p>
    <section id="api-keys-panel" role="tabpanel" aria-labelledby="api-keys-tab">
      <h2>API Keys</h2>
      <form id="create-key-form"><label>Key name <input id="key-name" name="name" required autocomplete="off"></label><button id="create-key" type="submit">Create API key</button></form>
      <div id="new-key" hidden><p>Copy this key now. It will not be shown again.</p><code id="plain-key"></code><button id="copy-key" type="button">Copy key</button></div>
      <div id="api-keys-list"></div>
    </section>
    <section id="accounts-panel" role="tabpanel" aria-labelledby="accounts-tab" hidden>
      <h2>Accounts</h2><div id="accounts-list"></div>
    </section>
    <section id="plans-panel" role="tabpanel" aria-labelledby="plans-tab" hidden>
      <h2>Rate Plans</h2>
      <form id="create-plan-form"><label>Plan ID <input id="plan-id" name="id" required pattern="[a-z0-9-]+"></label><label>Name <input id="plan-name" name="name" required></label><label>Requests/minute <input id="plan-rpm" name="rpm" type="number" min="1" required></label><label>Requests/day <input id="plan-rpd" name="rpd" type="number" min="1" required></label><button id="save-plan" type="submit">Add or update plan</button></form>
      <div id="plans-list"></div>
    </section>
  </main>
</body>
</html>`;
}

function validatePlan(body) {
  const id = String(body?.id ?? '').trim();
  const name = String(body?.name ?? '').trim();
  const rpm = Number(body?.rpm);
  const rpd = Number(body?.rpd);
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) {
    const error = new Error('plan id must use lowercase letters, numbers and hyphens');
    error.status = 400;
    throw error;
  }
  if (!name || !Number.isSafeInteger(rpm) || rpm < 1 || !Number.isSafeInteger(rpd) || rpd < 1) {
    const error = new Error('name, positive integer rpm and positive integer rpd are required');
    error.status = 400;
    throw error;
  }
  return { id, name, rpm, rpd };
}

/** Create the owner-only settings page and JSON action handler. */
export function createSettingsRoutes(options = {}) {
  const db = options.db ?? options.store?.db ?? null;
  if (!db) throw new Error('createSettingsRoutes needs a db');
  const store = options.store ?? createAccounts(db);
  applyApiKeysMigration(db);
  const authenticate = requireAuth(store);
  const ownerOnly = requireRole(['owner']);

  function guarded(req, res, handler) {
    authenticate(req, res, () => {
      try {
        ownerOnly(req, res, () => {
          Promise.resolve(handler(req, res)).catch((error) => {
            sendJson(res, Number(error?.status) || 500, { error: error?.message || 'Internal Server Error' });
          });
        });
      } catch (error) {
        sendJson(res, Number(error?.status) || 500, { error: error?.message || 'Internal Server Error' });
      }
    });
  }

  async function createApiKey(req, res) {
    const body = await readJsonBody(req);
    const name = String(body?.name ?? '').trim();
    const accountId = String(body?.accountId ?? req.account.id);
    if (!name) return sendJson(res, 400, { error: 'name is required' });
    if (!db.prepare('SELECT id FROM accounts WHERE id = ?').get(accountId)) {
      return sendJson(res, 404, { error: 'account not found' });
    }
    const created = createKey(accountId, name, db);
    sendJson(res, 201, { key: created, plainKey: created.key });
  }

  async function revokeApiKey(req, res, id) {
    if (!revokeKey(id, db)) return sendJson(res, 404, { error: 'key not found' });
    sendJson(res, 200, { revoked: true, id });
  }

  async function changeRole(req, res, id) {
    const body = await readJsonBody(req);
    const role = String(body?.role ?? '');
    if (!ROLES.includes(role)) return sendJson(res, 400, { error: 'invalid role' });
    if (id === req.account.id && role !== 'owner') {
      return sendJson(res, 400, { error: 'owner cannot remove their own owner role' });
    }
    const result = db.prepare('UPDATE accounts SET role = ? WHERE id = ?').run(role, id);
    if (!Number(result.changes)) return sendJson(res, 404, { error: 'account not found' });
    const account = db.prepare('SELECT id, email, role FROM accounts WHERE id = ?').get(id);
    sendJson(res, 200, { account });
  }

  async function savePlan(req, res) {
    const plan = validatePlan(await readJsonBody(req));
    upsertPlan(plan.id, plan.name, plan.rpm, plan.rpd, db);
    sendJson(res, 200, { plan });
  }

  return async function settingsRouteHandler(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const path = url.pathname;
    const method = req.method ?? 'GET';
    if (path !== SETTINGS_PREFIX && !path.startsWith(`${SETTINGS_PREFIX}/`)) {
      return sendJson(res, 404, { error: 'Not Found' });
    }
    if (method === 'GET' && (path === SETTINGS_PREFIX || path === `${SETTINGS_PREFIX}/`)) {
      return guarded(req, res, () => sendHtml(res, 200, settingsPage()));
    }
    if (method === 'GET' && path === `${SETTINGS_API_PREFIX}/keys`) {
      return guarded(req, res, () => {
        const accountId = url.searchParams.get('accountId') ?? req.account.id;
        sendJson(res, 200, { keys: listKeys(accountId, db) });
      });
    }
    if (method === 'POST' && path === `${SETTINGS_API_PREFIX}/keys`) {
      return guarded(req, res, createApiKey);
    }
    const revokeMatch = path.match(/^\/settings\/api\/keys\/([^/]+)\/revoke$/);
    if (method === 'POST' && revokeMatch) {
      return guarded(req, res, (rq, rs) => revokeApiKey(rq, rs, decodeURIComponent(revokeMatch[1])));
    }
    if (method === 'GET' && path === `${SETTINGS_API_PREFIX}/accounts`) {
      return guarded(req, res, () => {
        const accounts = db.prepare('SELECT id, email, role, created_at FROM accounts ORDER BY created_at, id').all();
        sendJson(res, 200, { accounts });
      });
    }
    const roleMatch = path.match(/^\/settings\/api\/accounts\/([^/]+)\/role$/);
    if (method === 'POST' && roleMatch) {
      return guarded(req, res, (rq, rs) => changeRole(rq, rs, decodeURIComponent(roleMatch[1])));
    }
    if (method === 'GET' && path === `${SETTINGS_API_PREFIX}/plans`) {
      return guarded(req, res, () => sendJson(res, 200, { plans: listPlans(db) }));
    }
    if (method === 'POST' && path === `${SETTINGS_API_PREFIX}/plans`) {
      return guarded(req, res, savePlan);
    }
    sendJson(res, 404, { error: 'Not Found' });
  };
}

export function mountSettingsRoutes(router, options = {}) {
  router.mount(SETTINGS_PREFIX, createSettingsRoutes(options));
  return router;
}

export default createSettingsRoutes;
