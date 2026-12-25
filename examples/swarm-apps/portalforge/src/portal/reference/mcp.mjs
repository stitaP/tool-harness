// US0277: MCP reference page generator.
// Three sections: Tools (name, description, JSON Schema input with required
// fields), Resources (URI template, description) and Prompts (name,
// description, arguments schema).

import {
  escapeHtml,
  renderSchemaTree,
  requestSchemaOf,
  exampleValue,
  renderCodeBlock,
} from './shared.mjs';

/**
 * Split an MCP model into its tools, resources and prompts.
 * @param {Object} apiModel
 * @returns {{tools:Array<Object>, resources:Array<Object>, prompts:Array<Object>}}
 */
export function collectMcpSections(apiModel) {
  const operations = Array.isArray(apiModel?.operations) ? apiModel.operations : [];
  const tools = [];
  const resources = [];
  const prompts = [];

  for (const operation of operations) {
    if (operation['x-mcp-tool']) {
      tools.push(operation);
    } else if (operation['x-mcp-resource']) {
      resources.push(operation);
    } else if (operation['x-mcp-prompt']) {
      prompts.push(operation);
    }
  }

  // Fall back to path based detection for hand-built models.
  for (const operation of operations) {
    const path = String(operation.path || '');
    if (operation['x-mcp-tool']) continue;
    if (operation['x-mcp-resource']) continue;
    if (operation['x-mcp-prompt']) continue;
    if (path.startsWith('/tools/')) tools.push(operation);
    else if (path.startsWith('/resources/')) resources.push(operation);
    else if (path.startsWith('/prompts/')) prompts.push(operation);
  }

  return { tools, resources, prompts };
}

/**
 * Render a JSON Schema as a simple form (one input per property).
 * @param {Object} schema
 * @param {string} prefix - Prefix for generated input ids
 * @returns {string} HTML string
 */
export function renderSchemaForm(schema, prefix) {
  if (!schema || typeof schema !== 'object') {
    return '<p class="reference-empty">No input schema.</p>';
  }
  const properties = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  const entries = Object.entries(properties);
  if (!entries.length) {
    return '<p class="reference-empty">This schema has no properties.</p>';
  }
  let html = '<form class="json-schema-form" data-schema-type="object">';
  html += '<ul class="json-schema-fields">';
  for (const [name, propSchema] of entries) {
    const type = propSchema?.type || 'string';
    const isRequired = required.includes(name);
    html += `<li class="json-schema-field${isRequired ? ' is-required' : ''}" data-field-name="${escapeHtml(name)}">`;
    html += `<label class="json-schema-label" for="${escapeHtml(prefix)}-${escapeHtml(name)}">${escapeHtml(name)}</label>`;
    html += `<input class="json-schema-input" id="${escapeHtml(prefix)}-${escapeHtml(name)}" type="text"`
      + ` data-type="${escapeHtml(type)}" value="${escapeHtml(String(exampleValue(propSchema)))}">`;
    html += `<span class="json-schema-field-type">${escapeHtml(type)}</span>`;
    if (isRequired) html += '<span class="json-schema-field-required">required</span>';
    if (propSchema?.description) {
      html += `<p class="json-schema-description">${escapeHtml(propSchema.description)}</p>`;
    }
    html += '</li>';
  }
  html += '</ul>';
  html += '</form>';
  return html;
}

/**
 * Render the MCP reference page for an API model.
 * @param {Object} apiModel - Normalized API model with style 'mcp'
 * @returns {string} HTML string
 */
export function renderReference(apiModel) {
  const model = apiModel || {};
  const info = model.info || {};
  const { tools, resources, prompts } = collectMcpSections(model);

  let html = '<div class="reference-page reference-mcp" data-style="mcp">';
  html += '<header class="reference-header">';
  html += `<h1 class="reference-title">${escapeHtml(info.title || 'MCP Server')}</h1>`;
  if (info.version) html += `<p class="reference-version">Version ${escapeHtml(info.version)}</p>`;
  if (info.description) html += `<p class="reference-description">${escapeHtml(info.description)}</p>`;
  if (model.protocolVersion) {
    html += `<p class="reference-protocol">Protocol version: ${escapeHtml(model.protocolVersion)}</p>`;
  }
  html += '</header>';

  html += '<section class="reference-section mcp-tools" id="mcp-tools">';
  html += '<h2 class="reference-section-title">Tools</h2>';
  if (!tools.length) {
    html += '<p class="reference-empty">This server exposes no tools.</p>';
  }
  for (const tool of tools) {
    const name = tool['x-mcp-tool'] || tool.id || 'tool';
    const schema = requestSchemaOf(tool.requestBody) || { type: 'object' };
    html += `<article class="mcp-tool-card" data-tool-name="${escapeHtml(name)}">`;
    html += `<h3 class="mcp-tool-name">${escapeHtml(name)}</h3>`;
    html += `<p class="mcp-tool-description">${escapeHtml(tool.description || tool.summary || '')}</p>`;
    html += '<div class="mcp-tool-schema">';
    html += '<h4 class="mcp-subtitle">Input schema</h4>';
    html += renderSchemaTree(schema);
    html += renderSchemaForm(schema, `tool-${name}`);
    html += '</div>';
    html += '</article>';
  }
  html += '</section>';

  html += '<section class="reference-section mcp-resources" id="mcp-resources">';
  html += '<h2 class="reference-section-title">Resources</h2>';
  if (!resources.length) {
    html += '<p class="reference-empty">This server exposes no resources.</p>';
  }
  for (const resource of resources) {
    const uri = resource['x-mcp-resource'] || resource.path || '';
    html += `<article class="mcp-resource-card" data-resource-uri="${escapeHtml(uri)}">`;
    html += `<h3 class="mcp-resource-uri"><code>${escapeHtml(uri)}</code></h3>`;
    if (resource.summary) {
      html += `<p class="mcp-resource-name">${escapeHtml(resource.summary)}</p>`;
    }
    html += `<p class="mcp-resource-description">${escapeHtml(resource.description || '')}</p>`;
    html += '</article>';
  }
  html += '</section>';

  html += '<section class="reference-section mcp-prompts" id="mcp-prompts">';
  html += '<h2 class="reference-section-title">Prompts</h2>';
  if (!prompts.length) {
    html += '<p class="reference-empty">This server exposes no prompts.</p>';
  }
  for (const prompt of prompts) {
    const name = prompt['x-mcp-prompt'] || prompt.id || 'prompt';
    const schema = requestSchemaOf(prompt.requestBody);
    html += `<article class="mcp-prompt-card" data-prompt-name="${escapeHtml(name)}">`;
    html += `<h3 class="mcp-prompt-name">${escapeHtml(name)}</h3>`;
    html += `<p class="mcp-prompt-description">${escapeHtml(prompt.description || prompt.summary || '')}</p>`;
    if (schema) {
      html += '<div class="mcp-prompt-arguments">';
      html += '<h4 class="mcp-subtitle">Arguments schema</h4>';
      html += renderSchemaTree(schema);
      html += renderSchemaForm(schema, `prompt-${name}`);
      html += '</div>';
    }
    html += '</article>';
  }
  html += '</section>';

  html += '</div>';
  return html;
}

export default renderReference;
