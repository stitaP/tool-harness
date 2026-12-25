// US0277: GraphQL reference page generator.
// Renders searchable schema documentation: a left pane with the type list and a
// search box, and a right pane with the details of each type.
// Autocompletion explorer is deferred to a later story.

import { escapeHtml, renderParameterTable } from './shared.mjs';

/**
 * Search the types of a GraphQL model by name (case-insensitive substring).
 * @param {Object} apiModel
 * @param {string} query
 * @returns {Array<Object>} matching types
 */
export function searchTypes(apiModel, query) {
  const types = Array.isArray(apiModel?.types) ? apiModel.types : [];
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return types;
  return types.filter((type) => {
    const name = String(type?.name || '').toLowerCase();
    const description = String(type?.description || '').toLowerCase();
    return name.includes(needle) || description.includes(needle);
  });
}

/**
 * Render the details of one GraphQL type.
 * @param {Object} type
 * @returns {string} HTML string
 */
export function renderTypeDetails(type) {
  const name = type?.name || 'Unknown';
  const kind = type?.kind || 'Object';
  let html = `<article class="graphql-type" data-type-name="${escapeHtml(name)}" data-type-kind="${escapeHtml(kind)}">`;
  html += `<h3 class="graphql-type-name">${escapeHtml(name)}</h3>`;
  html += `<span class="graphql-type-kind">${escapeHtml(kind)}</span>`;
  if (type?.description) {
    html += `<p class="graphql-type-description">${escapeHtml(type.description)}</p>`;
  }

  const fields = Array.isArray(type?.fields) ? type.fields : [];
  if (fields.length) {
    html += '<table class="reference-table graphql-fields"><thead><tr>'
      + '<th>Field</th><th>Type</th><th>Required</th><th>Description</th>'
      + '</tr></thead><tbody>';
    for (const field of fields) {
      html += '<tr class="graphql-field">'
        + `<td class="graphql-field-name">${escapeHtml(field.name)}</td>`
        + `<td class="graphql-field-type">${escapeHtml(field.type || '')}</td>`
        + `<td class="graphql-field-required">${field.required ? 'yes' : 'no'}</td>`
        + `<td class="graphql-field-description">${escapeHtml(field.description || '')}</td>`
        + '</tr>';
    }
    html += '</tbody></table>';
  }

  const values = Array.isArray(type?.values) ? type.values : [];
  if (values.length) {
    html += '<ul class="graphql-enum-values">';
    for (const value of values) {
      html += `<li class="graphql-enum-value">${escapeHtml(value.name)}</li>`;
    }
    html += '</ul>';
  }

  const possibleTypes = Array.isArray(type?.possibleTypes) ? type.possibleTypes : [];
  if (possibleTypes.length) {
    html += `<p class="graphql-possible-types">Possible types: ${escapeHtml(possibleTypes.join(', '))}</p>`;
  }

  html += '</article>';
  return html;
}

/**
 * Render the GraphQL reference page for an API model.
 * @param {Object} apiModel - Normalized API model with style 'graphql'
 * @returns {string} HTML string
 */
export function renderReference(apiModel) {
  const model = apiModel || {};
  const info = model.info || {};
  const types = Array.isArray(model.types) ? model.types : [];
  const operations = Array.isArray(model.operations) ? model.operations : [];

  let html = '<div class="reference-page reference-graphql" data-style="graphql">';
  html += '<header class="reference-header">';
  html += `<h1 class="reference-title">${escapeHtml(info.title || 'GraphQL API')}</h1>`;
  if (info.version) html += `<p class="reference-version">Version ${escapeHtml(info.version)}</p>`;
  if (info.description) html += `<p class="reference-description">${escapeHtml(info.description)}</p>`;
  html += '</header>';

  html += '<div class="graphql-docs">';
  html += '<aside class="graphql-sidebar">';
  html += '<label class="graphql-search-label" for="graphql-type-search">Search types</label>';
  html += '<input class="graphql-search" id="graphql-type-search" type="search"'
    + ' placeholder="Search schema types" autocomplete="off" data-target="graphql-type-list">';
  html += '<ul class="graphql-type-list" id="graphql-type-list">';
  for (const type of types) {
    html += `<li class="graphql-type-list-item" data-type-name="${escapeHtml(type.name)}">`
      + `<a class="graphql-type-link" href="#graphql-type-${escapeHtml(type.name)}">${escapeHtml(type.name)}</a>`
      + `<span class="graphql-type-list-kind">${escapeHtml(type.kind || '')}</span>`
      + '</li>';
  }
  html += '</ul>';
  html += '</aside>';

  html += '<div class="graphql-content">';
  html += '<section class="reference-section graphql-operations" id="graphql-operations">';
  html += '<h2 class="reference-section-title">Operations</h2>';
  if (!operations.length) {
    html += '<p class="reference-empty">This schema has no root operations.</p>';
  }
  for (const operation of operations) {
    const rootType = operation.metadata?.rootType || (operation.tags || [])[0] || 'Query';
    const fieldName = operation.metadata?.field || operation.id;
    html += `<article class="graphql-operation" data-root-type="${escapeHtml(rootType)}" data-field="${escapeHtml(fieldName)}">`;
    html += `<h3 class="graphql-operation-name">${escapeHtml(rootType)}.${escapeHtml(fieldName)}</h3>`;
    if (operation.summary) {
      html += `<p class="graphql-operation-summary">${escapeHtml(operation.summary)}</p>`;
    }
    if (operation.metadata?.returnType) {
      html += `<p class="graphql-operation-return">Returns: <code>${escapeHtml(operation.metadata.returnType)}</code></p>`;
    }
    html += renderParameterTable(operation.parameters);
    html += '</article>';
  }
  html += '</section>';

  html += '<section class="reference-section graphql-types" id="graphql-types">';
  html += '<h2 class="reference-section-title">Schema types</h2>';
  if (!types.length) {
    html += '<p class="reference-empty">This schema has no types.</p>';
  }
  for (const type of types) {
    html += `<div class="graphql-type-wrapper" id="graphql-type-${escapeHtml(type.name)}">`;
    html += renderTypeDetails(type);
    html += '</div>';
  }
  html += '</section>';
  html += '</div>';
  html += '</div>';

  html += '</div>';
  return html;
}

export default renderReference;
