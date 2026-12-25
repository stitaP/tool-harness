// US0277: Shared HTML helpers for the reference page generators.
// Small, dependency-free helpers used by rest/soap/graphql/mcp generators.

const AMP = '\u0026';
const LT = '\u003c';
const GT = '\u003e';
const QUOT = '\u0022';
const APOS = '\u0027';

/**
 * Escape a value for safe inclusion in HTML text or attributes.
 * @param {any} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, AMP + 'amp;')
    .replace(/</g, AMP + 'lt;')
    .replace(/>/g, AMP + 'gt;')
    .replace(/"/g, AMP + 'quot;')
    .replace(/'/g, AMP + '#39;');
}

/**
 * Escape a value for inclusion inside a code block.
 * @param {any} value
 * @returns {string}
 */
export function escapeCode(value) {
  return escapeHtml(value);
}

/**
 * Render a JSON Schema as a recursive schema tree.
 * @param {Object} schema - JSON Schema (may be undefined)
 * @param {string} [name] - Optional property name shown next to the type
 * @returns {string} HTML string
 */
export function renderSchemaTree(schema, name = '') {
  if (!schema || typeof schema !== 'object') {
    return '<div class="schema-tree-empty">No schema</div>';
  }
  const type = schema.type || (schema.properties ? 'object' : 'any');
  const label = name
    ? `<span class="schema-name">${escapeHtml(name)}</span> <span class="schema-type">${escapeHtml(type)}</span>`
    : `<span class="schema-type">${escapeHtml(type)}</span>`;
  const required = Array.isArray(schema.required) ? schema.required : [];
  const requiredMark = required.length
    ? ` <span class="schema-required">required: ${escapeHtml(required.join(', '))}</span>`
    : '';

  let body = '';
  if (schema.description) {
    body += `<p class="schema-description">${escapeHtml(schema.description)}</p>`;
  }
  if (schema.enum && Array.isArray(schema.enum)) {
    body += `<p class="schema-enum">Allowed values: ${escapeHtml(schema.enum.join(', '))}</p>`;
  }
  if (schema.properties && typeof schema.properties === 'object') {
    const entries = Object.entries(schema.properties);
    if (entries.length) {
      body += '<ul class="schema-tree">';
      for (const [propName, propSchema] of entries) {
        const isRequired = required.includes(propName);
        body += `<li class="schema-node${isRequired ? ' is-required' : ''}">`;
        body += renderSchemaTree(propSchema, propName);
        body += '</li>';
      }
      body += '</ul>';
    }
  }
  if (Array.isArray(schema.items)) {
    body += '<ul class="schema-tree">';
    schema.items.forEach((item, index) => {
      body += `<li class="schema-node">${renderSchemaTree(item, `[${index}]`)}</li>`;
    });
    body += '</ul>';
  } else if (schema.items && typeof schema.items === 'object') {
    body += `<ul class="schema-tree"><li class="schema-node">${renderSchemaTree(schema.items, 'items')}</li></ul>`;
  }
  if (schema.$ref) {
    body += `<p class="schema-ref">Reference: ${escapeHtml(schema.$ref)}</p>`;
  }

  return `<div class="schema-tree-node">${label}${requiredMark}${body}</div>`;
}

/**
 * Render a table of parameters.
 * @param {Array<Object>} parameters
 * @returns {string} HTML string
 */
export function renderParameterTable(parameters) {
  if (!Array.isArray(parameters) || parameters.length === 0) {
    return '<p class="reference-empty">No parameters.</p>';
  }
  let html = '<table class="reference-table parameter-table"><thead><tr>'
    + '<th>Name</th><th>In</th><th>Type</th><th>Required</th><th>Description</th>'
    + '</tr></thead><tbody>';
  for (const param of parameters) {
    const type = param.schema?.type || param.schema?.$ref || param.type || 'string';
    html += '<tr>'
      + `<td class="param-name">${escapeHtml(param.name)}</td>`
      + `<td class="param-in">${escapeHtml(param.in || 'query')}</td>`
      + `<td class="param-type">${escapeHtml(type)}</td>`
      + `<td class="param-required">${param.required ? 'yes' : 'no'}</td>`
      + `<td class="param-description">${escapeHtml(param.description || '')}</td>`
      + '</tr>';
  }
  html += '</tbody></table>';
  return html;
}

/**
 * Extract the first JSON Schema from a request body definition.
 * @param {Object} requestBody
 * @returns {Object|undefined}
 */
export function requestSchemaOf(requestBody) {
  if (!requestBody || typeof requestBody !== 'object') return undefined;
  if (requestBody.schema) return requestBody.schema;
  const content = requestBody.content;
  if (content && typeof content === 'object') {
    for (const mediaType of Object.keys(content)) {
      const entry = content[mediaType];
      if (entry && entry.schema) return entry.schema;
    }
  }
  return undefined;
}

/**
 * Extract the first JSON Schema from a response definition.
 * @param {Object} response
 * @returns {Object|undefined}
 */
export function responseSchemaOf(response) {
  if (!response || typeof response !== 'object') return undefined;
  if (response.schema) return response.schema;
  const content = response.content;
  if (content && typeof content === 'object') {
    for (const mediaType of Object.keys(content)) {
      const entry = content[mediaType];
      if (entry && entry.schema) return entry.schema;
    }
  }
  return undefined;
}

/**
 * Build a placeholder example value for a JSON Schema.
 * @param {Object} schema
 * @returns {any}
 */
export function exampleValue(schema) {
  if (!schema || typeof schema !== 'object') return null;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum && schema.enum.length) return schema.enum[0];
  const type = schema.type || (schema.properties ? 'object' : 'string');
  switch (type) {
    case 'object': {
      const out = {};
      for (const [key, value] of Object.entries(schema.properties || {})) {
        out[key] = exampleValue(value);
      }
      return out;
    }
    case 'array':
      return schema.items ? [exampleValue(schema.items)] : [];
    case 'integer':
    case 'number':
      return 0;
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      return 'string';
  }
}

/**
 * Render a code block with a language label.
 * @param {string} language
 * @param {string} code
 * @returns {string} HTML string
 */
export function renderCodeBlock(language, code) {
  return `<figure class="code-block" data-language="${escapeHtml(language)}">`
    + `<figcaption class="code-language">${escapeHtml(language)}</figcaption>`
    + `<pre class="code-content"><code>${escapeCode(code)}</code></pre>`
    + '</figure>';
}

/**
 * Render a code block whose content is already safe (dynamic values escaped by
 * the caller). Used for generated XML envelopes so the markup stays readable.
 * @param {string} language
 * @param {string} code
 * @returns {string} HTML string
 */
export function renderRawCodeBlock(language, code) {
  return `<figure class="code-block" data-language="${escapeHtml(language)}">`
    + `<figcaption class="code-language">${escapeHtml(language)}</figcaption>`
    + `<pre class="code-content"><code>${code}</code></pre>`
    + '</figure>';
}

/**
 * Render a section wrapper.
 * @param {string} id
 * @param {string} title
 * @param {string} body
 * @param {string} [extraClass]
 * @returns {string} HTML string
 */
export function renderSection(id, title, body, extraClass = '') {
  return `<section class="reference-section ${escapeHtml(extraClass)}" id="${escapeHtml(id)}">`
    + `<h2 class="reference-section-title">${escapeHtml(title)}</h2>`
    + `${body}`
    + '</section>';
}
