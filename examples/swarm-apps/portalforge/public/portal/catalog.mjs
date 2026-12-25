// Portal tool front-end: the API catalog list.
// Fetches /api/portal/catalogs (US0276) and renders one card per API with its
// kind, current version and links to the reference page and Try-It console.

const API_PREFIX = '/api/portal/catalogs';

const KIND_LABELS = {
  rest: 'REST',
  soap: 'SOAP',
  graphql: 'GraphQL',
  mcp: 'MCP',
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Build the HTML for one catalog card.
 * @param {{id:string,name:string,kind?:string,style?:string,latestVersion?:string|number}} catalog
 * @returns {string}
 */
export function renderCatalogCard(catalog) {
  const kind = KIND_LABELS[String(catalog.kind ?? catalog.style ?? '').toLowerCase()] ?? 'API';
  const version = catalog.latestVersion != null ? `v${catalog.latestVersion}` : 'no version yet';
  const id = escapeHtml(catalog.id);
  const name = escapeHtml(catalog.name ?? catalog.id);
  return `
    <article class="portal-catalog-card" data-catalog-id="${id}">
      <div class="portal-catalog-head">
        <h2 class="portal-catalog-name">${name}</h2>
        <span class="portal-catalog-kind">${escapeHtml(kind)}</span>
      </div>
      <p class="portal-catalog-version">Current version: <strong>${escapeHtml(version)}</strong></p>
      <div class="portal-catalog-actions">
        <a class="portal-catalog-open" href="/portal/reference.html?catalog=${id}&amp;version=${encodeURIComponent(String(catalog.latestVersion ?? 1))}">Open reference</a>
        <a class="portal-catalog-tryit" href="/portal/try-it.html?catalog=${id}&amp;version=${encodeURIComponent(String(catalog.latestVersion ?? 1))}">Try it</a>
      </div>
    </article>`;
}

/**
 * Render the full catalog list into the given root element.
 * @param {HTMLElement} root
 * @param {Array<object>} catalogs
 * @returns {string} the rendered HTML
 */
export function renderCatalogList(root, catalogs) {
  const items = (catalogs ?? []).map(renderCatalogCard).join('\n');
  root.innerHTML = items
    ? `<div class="portal-catalog-list">${items}</div>`
    : '<div class="portal-catalog-empty"><h2>No APIs yet</h2><p>Import an OpenAPI, WSDL, GraphQL or MCP document to fill your catalog.</p></div>';
  return root.innerHTML;
}

/**
 * Fetch the catalog list from the backend.
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Array<object>>}
 */
export async function fetchCatalogs(fetchImpl = fetch) {
  const response = await fetchImpl(API_PREFIX, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`Failed to load the API catalog (${response.status})`);
  const body = await response.json();
  return Array.isArray(body) ? body : (body.catalogs ?? body.entries ?? []);
}

/**
 * Load and render the catalog into #portal-root.
 * @param {Document} [doc]
 * @returns {Promise<string>}
 */
export async function initCatalogPage(doc = globalThis.document) {
  const root = doc?.getElementById('portal-root');
  if (!root) return '';
  try {
    const catalogs = await fetchCatalogs();
    return renderCatalogList(root, catalogs);
  } catch (error) {
    root.innerHTML = `<p class="portal-catalog-error">${escapeHtml(error.message)}</p>`;
    return '';
  }
}

if (typeof document !== 'undefined' && document.getElementById('portal-root')) {
  initCatalogPage();
}
