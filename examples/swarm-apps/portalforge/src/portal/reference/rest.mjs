// US0277: REST reference page generator.
// Groups operations by tag and renders method badge, path, summary, parameters,
// request/response schema trees, status codes and curl / JavaScript / Python samples.

import {
  escapeHtml,
  renderSchemaTree,
  renderParameterTable,
  requestSchemaOf,
  responseSchemaOf,
  exampleValue,
  renderCodeBlock,
} from './shared.mjs';

/**
 * Group operations by their first tag (operations without tags go to "default").
 * @param {Array<Object>} operations
 * @returns {Array<{tag:string, operations:Array<Object>}>}
 */
export function groupOperationsByTag(operations) {
  const groups = new Map();
  for (const operation of operations || []) {
    const tags = Array.isArray(operation.tags) ? operation.tags.filter(Boolean) : [];
    const tag = tags.length ? String(tags[0]) : 'default';
    if (!groups.has(tag)) groups.set(tag, []);
    groups.get(tag).push(operation);
  }
  return [...groups.entries()].map(([tag, ops]) => ({ tag, operations: ops }));
}

/**
 * Build a curl sample for an operation.
 * @param {Object} operation
 * @param {string} baseUrl
 * @returns {string}
 */
export function buildCurlSample(operation, baseUrl) {
  const method = String(operation.method || 'GET').toUpperCase();
  const url = `${baseUrl}${operation.path || ''}`;
  const lines = [`curl -X ${method} '${url}'`];
  const headers = ['Accept: application/json'];
  const schema = requestSchemaOf(operation.requestBody);
  if (schema) {
    headers.push('Content-Type: application/json');
    lines.push(`  -H '${headers.join('\' -H \'')}'`);
    lines.push(`  -d '${JSON.stringify(exampleValue(schema))}'`);
  } else {
    lines.push(`  -H '${headers.join('\' -H \'')}'`);
  }
  return lines.join(' \\\n');
}

/**
 * Build a JavaScript (fetch) sample for an operation.
 * @param {Object} operation
 * @param {string} baseUrl
 * @returns {string}
 */
export function buildFetchSample(operation, baseUrl) {
  const method = String(operation.method || 'GET').toUpperCase();
  const url = `${baseUrl}${operation.path || ''}`;
  const schema = requestSchemaOf(operation.requestBody);
  const init = [`  method: '${method}'`];
  init.push("  headers: { 'Accept': 'application/json' }");
  if (schema) {
    init.push("  headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' }");
    init.push(`  body: JSON.stringify(${JSON.stringify(exampleValue(schema), null, 2)})`);
  }
  return [
    `const response = await fetch('${url}', {`,
    init.join(',\n'),
    '});',
    'const data = await response.json();',
  ].join('\n');
}

/**
 * Build a Python (requests) sample for an operation.
 * @param {Object} operation
 * @param {string} baseUrl
 * @returns {string}
 */
export function buildPythonSample(operation, baseUrl) {
  const method = String(operation.method || 'GET').toLowerCase();
  const url = `${baseUrl}${operation.path || ''}`;
  const schema = requestSchemaOf(operation.requestBody);
  const lines = [`import requests`, '', `response = requests.${method}('${url}'`];
  lines.push("    headers={'Accept': 'application/json'}");
  if (schema) {
    lines.push("    headers={'Accept': 'application/json', 'Content-Type': 'application/json'}");
    lines.push(`    json=${JSON.stringify(exampleValue(schema))}`);
  }
  lines.push(')');
  lines.push('print(response.json())');
  return lines.join('\n');
}

/**
 * Render one operation card.
 * @param {Object} operation
 * @param {string} baseUrl
 * @returns {string} HTML string
 */
export function renderOperation(operation, baseUrl) {
  const method = String(operation.method || 'GET').toUpperCase();
  const opId = operation.id || `${method}_${operation.path}`;
  let html = `<article class="operation-card" id="operation-${escapeHtml(opId)}" data-operation-id="${escapeHtml(opId)}">`;
  html += '<header class="operation-header">';
  html += `<span class="method-badge method-${escapeHtml(method.toLowerCase())}">${escapeHtml(method)}</span>`;
  html += `<span class="operation-path">${escapeHtml(operation.path || '')}</span>`;
  html += '</header>';
  if (operation.summary) {
    html += `<p class="operation-summary">${escapeHtml(operation.summary)}</p>`;
  }
  if (operation.description && operation.description !== operation.summary) {
    html += `<p class="operation-description">${escapeHtml(operation.description)}</p>`;
  }

  html += '<div class="operation-parameters">';
  html += '<h3 class="operation-subtitle">Parameters</h3>';
  html += renderParameterTable(operation.parameters);
  html += '</div>';

  const requestSchema = requestSchemaOf(operation.requestBody);
  html += '<div class="operation-request">';
  html += '<h3 class="operation-subtitle">Request body</h3>';
  html += renderSchemaTree(requestSchema);
  html += '</div>';

  html += '<div class="operation-responses">';
  html += '<h3 class="operation-subtitle">Responses</h3>';
  const responses = Array.isArray(operation.responses) ? operation.responses : [];
  if (!responses.length) {
    html += '<p class="reference-empty">No responses documented.</p>';
  }
  for (const response of responses) {
    const status = response.statusCode ?? response.status ?? 'default';
    html += `<div class="response-card" data-status="${escapeHtml(status)}">`;
    html += `<span class="status-code">${escapeHtml(status)}</span>`;
    if (response.description) {
      html += `<span class="response-description">${escapeHtml(response.description)}</span>`;
    }
    html += renderSchemaTree(responseSchemaOf(response));
    html += '</div>';
  }
  html += '</div>';

  html += '<div class="operation-samples">';
  html += '<h3 class="operation-subtitle">Code samples</h3>';
  html += '<div class="code-tabs" role="tablist">';
  html += '<button class="code-tab" role="tab" data-tab="curl">curl</button>';
  html += '<button class="code-tab" role="tab" data-tab="javascript">JavaScript</button>';
  html += '<button class="code-tab" role="tab" data-tab="python">Python</button>';
  html += '</div>';
  html += '<div class="code-panel" data-panel="curl">';
  html += renderCodeBlock('curl', buildCurlSample(operation, baseUrl));
  html += '</div>';
  html += '<div class="code-panel" data-panel="javascript">';
  html += renderCodeBlock('javascript', buildFetchSample(operation, baseUrl));
  html += '</div>';
  html += '<div class="code-panel" data-panel="python">';
  html += renderCodeBlock('python', buildPythonSample(operation, baseUrl));
  html += '</div>';
  html += '</div>';

  html += '</article>';
  return html;
}

/**
 * Render the REST reference page for an API model.
 * @param {Object} apiModel - Normalized API model with style 'rest'
 * @returns {string} HTML string
 */
export function renderReference(apiModel) {
  const model = apiModel || {};
  const info = model.info || {};
  const servers = Array.isArray(model.servers) ? model.servers : [];
  const baseUrl = servers.length ? servers[0].url : 'https://api.example.com';
  const groups = groupOperationsByTag(model.operations);

  let html = '<div class="reference-page reference-rest" data-style="rest">';
  html += '<header class="reference-header">';
  html += `<h1 class="reference-title">${escapeHtml(info.title || 'REST API')}</h1>`;
  if (info.version) html += `<p class="reference-version">Version ${escapeHtml(info.version)}</p>`;
  if (info.description) html += `<p class="reference-description">${escapeHtml(info.description)}</p>`;
  html += `<p class="reference-base-url">Base URL: <code>${escapeHtml(baseUrl)}</code></p>`;
  html += '</header>';

  if (!groups.length) {
    html += '<p class="reference-empty">This API has no operations yet.</p>';
  }

  groups.forEach((group, index) => {
    const sectionId = `tag-${group.tag}`;
    let body = '';
    for (const operation of group.operations) {
      body += renderOperation(operation, baseUrl);
    }
    html += `<section class="reference-section tag-section" id="${escapeHtml(sectionId)}"`
      + ` data-tag="${escapeHtml(group.tag)}" data-tag-index="${index}">`;
    html += `<h2 class="reference-section-title">${escapeHtml(group.tag)}</h2>`;
    html += body;
    html += '</section>';
  });

  html += '</div>';
  return html;
}

export default renderReference;
