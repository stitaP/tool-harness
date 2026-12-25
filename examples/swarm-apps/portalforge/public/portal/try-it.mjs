// Portal tool front-end: the Try-It console.
// Reads ?catalog=&version= from the URL, loads the API model from
// /api/portal/catalogs/:id/versions/:ver, lets the user pick an endpoint and
// send a request through POST /api/portal/try-it (US0278).

const CATALOG_PREFIX = '/api/portal/catalogs';
const TRYIT_PREFIX = '/api/portal/try-it';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Read the catalog id and version from the page URL.
 * @param {Location} [loc]
 * @returns {{catalogId:string, version:string}}
 */
export function readTryItTarget(loc = globalThis.location) {
  const params = new URLSearchParams(loc?.search || '');
  return {
    catalogId: params.get('catalog') || params.get('id') || '',
    version: params.get('version') || params.get('ver') || '1',
  };
}

/**
 * Fetch the normalized API model for a catalog version.
 * @param {string} catalogId
 * @param {string} version
 * @param {typeof fetch} [fetchImpl]
 */
export async function fetchApiModel(catalogId, version, fetchImpl = fetch) {
  const url = `${CATALOG_PREFIX}/${encodeURIComponent(catalogId)}/versions/${encodeURIComponent(version)}`;
  const response = await fetchImpl(url, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Failed to load the API model (${response.status})`);
  return response.json();
}

/**
 * List the callable endpoints of a model (REST + GraphQL shapes).
 * @param {object} model
 * @returns {Array<{method:string,path:string,summary?:string}>}
 */
export function listEndpoints(model) {
  const endpoints = Array.isArray(model?.endpoints) ? model.endpoints : [];
  return endpoints.map((e) => ({
    method: String(e.method ?? 'GET').toUpperCase(),
    path: String(e.path ?? '/'),
    summary: e.summary ?? '',
  }));
}

/**
 * Render the console into the given root element.
 * @param {HTMLElement} root
 * @param {{catalogId:string, version:string, model:object}} target
 * @returns {string} the rendered HTML
 */
export function renderTryItConsole(root, { catalogId, version, model }) {
  const endpoints = listEndpoints(model);
  const options = endpoints
    .map((e, i) => `<option value="${i}">${escapeHtml(e.method)} ${escapeHtml(e.path)}</option>`)
    .join('\n');
  root.innerHTML = `
    <div class="tryit-panel">
      <p class="tryit-api">${escapeHtml(model?.title ?? catalogId)} <span class="tryit-version">v${escapeHtml(version)}</span></p>
      <label class="tryit-field">
        <span>Endpoint</span>
        <select class="tryit-endpoint">${options || '<option value="0">GET /</option>'}</select>
      </label>
      <label class="tryit-field">
        <span>Request body (JSON, optional)</span>
        <textarea class="tryit-body" rows="4" placeholder="{}"></textarea>
      </label>
      <button type="button" class="tryit-send">Send request</button>
      <section class="tryit-response" aria-label="Response" hidden>
        <p class="tryit-status"></p>
        <pre class="tryit-response-body"></pre>
      </section>
    </div>`;
  return root.innerHTML;
}

/**
 * Send one request through the Try-It proxy and show the response.
 * @param {Document} doc
 * @param {{catalogId:string, version:string, model:object}} target
 * @param {typeof fetch} [fetchImpl]
 */
export async function sendTryItRequest(doc, target, fetchImpl = fetch) {
  const root = doc.getElementById('tryit-root');
  const select = root.querySelector('.tryit-endpoint');
  const bodyField = root.querySelector('.tryit-body');
  const responseBox = root.querySelector('.tryit-response');
  const statusLine = root.querySelector('.tryit-status');
  const bodyPre = root.querySelector('.tryit-response-body');
  const endpoint = listEndpoints(target.model)[Number(select?.value ?? 0)] ?? { method: 'GET', path: '/' };

  let parsedBody;
  const raw = bodyField?.value?.trim();
  if (raw) {
    try {
      parsedBody = JSON.parse(raw);
    } catch {
      statusLine.textContent = 'Request body is not valid JSON';
      responseBox.hidden = false;
      return null;
    }
  }

  let payload;
  try {
    const response = await fetchImpl(TRYIT_PREFIX, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        catalog: target.catalogId,
        version: target.version,
        method: endpoint.method,
        path: endpoint.path,
        body: parsedBody,
      }),
    });
    payload = await response.json();
    statusLine.textContent = `HTTP ${response.status}`;
  } catch (error) {
    statusLine.textContent = `Request failed: ${error.message}`;
    responseBox.hidden = false;
    return null;
  }
  bodyPre.textContent = JSON.stringify(payload, null, 2);
  responseBox.hidden = false;
  return payload;
}

/**
 * Wire up the console on #tryit-root.
 * @param {Document} [doc]
 * @returns {Promise<string>}
 */
export async function initTryItPage(doc = globalThis.document) {
  const root = doc?.getElementById('tryit-root');
  if (!root) return '';
  const { catalogId, version } = readTryItTarget();
  if (!catalogId) {
    root.innerHTML = '<p class="tryit-empty">No API selected. Choose an API from the catalog.</p>';
    return '';
  }
  try {
    const model = await fetchApiModel(catalogId, version);
    renderTryItConsole(root, { catalogId, version, model });
    root.querySelector('.tryit-send')?.addEventListener('click', () => sendTryItRequest(doc, { catalogId, version, model }));
    return root.innerHTML;
  } catch (error) {
    root.innerHTML = `<p class="tryit-error">${escapeHtml(error.message)}</p>`;
    return '';
  }
}

if (typeof document !== 'undefined' && document.getElementById('tryit-root')) {
  initTryItPage();
}
