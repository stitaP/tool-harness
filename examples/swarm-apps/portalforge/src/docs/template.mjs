// US0287: Shared HTML shell for statically exported portal pages.

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizeBaseUrl(baseUrl) {
  const value = String(baseUrl ?? '/').trim() || '/';
  return value.endsWith('/') ? value : `${value}/`;
}

/** Render a complete, self-contained static portal page. */
export function renderPage({
  title = 'PortalForge',
  html = '',
  sidebarHtml = '',
  version = 'latest',
  versions = [],
  baseUrl = '/',
  tryItEnabled = false,
} = {}) {
  const base = normalizeBaseUrl(baseUrl);
  const options = versions.map((entry) => {
    const item = typeof entry === 'string' ? { version: entry } : entry;
    const selected = item.version === version ? ' selected' : '';
    return `<option value="${escapeHtml(item.version)}"${selected}>${escapeHtml(item.label ?? item.version)}</option>`;
  }).join('');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <base href="${escapeHtml(base)}">
  <title>${escapeHtml(title)} · PortalForge</title>
  <style>
    :root{font-family:system-ui,sans-serif;color:#172033;background:#fff}body{margin:0}
    .portal-layout{display:grid;grid-template-columns:minmax(14rem,20rem) 1fr;min-height:100vh}
    #docs-sidebar{padding:1.25rem;background:#f4f6fa;border-right:1px solid #dce1ea}
    #docs-sidebar a{display:block;color:#174d8c;padding:.3rem 0;text-decoration:none}
    #docs-search-input{box-sizing:border-box;width:100%;padding:.55rem}
    #docs-search-results{margin:.5rem 0}.docs-search-result{border-bottom:1px solid #dce1ea}
    main{max-width:70rem;padding:2rem;line-height:1.55}img,video{max-width:100%}
    pre{overflow:auto;padding:1rem;background:#111827;color:#f9fafb}.static-notice{color:#526078}
    @media(max-width:700px){.portal-layout{display:block}#docs-sidebar{border-right:0}}
  </style>
</head>
<body data-static="true" data-try-it-enabled="${tryItEnabled}">
  <div class="portal-layout">
    <aside id="docs-sidebar">
      <a href="${escapeHtml(base)}index.html"><strong>PortalForge</strong></a>
      <label for="docs-version">Version</label>
      <select id="docs-version">${options}</select>
      <input id="docs-search-input" type="search" placeholder="Search docs…" aria-label="Search documentation">
      <div id="docs-search-results" hidden></div>
      <nav id="docs-sidebar-tree">${sidebarHtml}</nav>
    </aside>
    <main data-page-version="${escapeHtml(version)}">
      <article id="portal-content">${html}</article>
      ${tryItEnabled ? '' : '<p class="static-notice" data-try-it="disabled">Try it is unavailable in the static export.</p>'}
    </main>
  </div>
  <script type="module" src="${escapeHtml(base)}js/static-search.mjs"></script>
</body>
</html>`;
}

export { escapeHtml, normalizeBaseUrl };
export default renderPage;
