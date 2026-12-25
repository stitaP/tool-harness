// US0277: SOAP reference page generator.
// Lists services -> ports -> operations, shows the SOAP action, input/output
// message parts and generates a SOAP 1.1 envelope example with placeholder values.

import {
  escapeHtml,
  renderSchemaTree,
  requestSchemaOf,
  responseSchemaOf,
  exampleValue,
  renderCodeBlock,
} from './shared.mjs';

const SOAP_ENV_NS = 'http://schemas.xmlsoap.org/soap/envelope/';

/**
 * Derive the service/port structure of a SOAP model.
 *
 * The normalized model produced by `parseWSDL` keeps a flat operation list plus
 * `servers`; richer models may carry explicit `services`/`ports` arrays. Both
 * shapes are supported here.
 *
 * @param {Object} model
 * @returns {Array<{name:string, ports:Array<{name:string, operations:Array<Object>, address?:string}>}>}
 */
export function collectSoapServices(model) {
  const info = model?.info || {};
  const operations = Array.isArray(model?.operations) ? model.operations : [];
  const servers = Array.isArray(model?.servers) ? model.servers : [];

  if (Array.isArray(model?.services) && model.services.length) {
    return model.services.map((service) => {
      const ports = Array.isArray(service.ports) && service.ports.length
        ? service.ports
        : [{ name: 'default', operations: [] }];
      return {
        name: service.name || 'Service',
        ports: ports.map((port) => ({
          name: port.name || 'default',
          address: port.address,
          operations: Array.isArray(port.operations) ? port.operations : [],
        })),
      };
    });
  }

  const serviceName = info.title || 'Service';
  const portName = servers.length ? (servers[0].description || 'Port') : 'Port';
  return [{
    name: serviceName,
    ports: [{
      name: portName,
      address: servers.length ? servers[0].url : undefined,
      operations,
    }],
  }];
}

/**
 * List the message parts of a schema.
 * @param {Object} schema
 * @returns {Array<{name:string, type:string, required:boolean}>}
 */
export function messageParts(schema) {
  if (!schema || typeof schema !== 'object') return [];
  const properties = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  return Object.entries(properties).map(([name, propSchema]) => ({
    name,
    type: propSchema?.type || propSchema?.$ref || 'string',
    required: required.includes(name),
  }));
}

/**
 * Build a SOAP 1.1 envelope example for an operation.
 * @param {Object} operation
 * @param {string} namespace - Target namespace of the service
 * @returns {string} XML string
 */
export function buildSoapEnvelope(operation, namespace) {
  const requestSchema = requestSchemaOf(operation.requestBody);
  const parts = messageParts(requestSchema);
  const operationName = operation.path?.replace(/^\//, '') || operation.id || 'Operation';
  const ns = namespace || 'http://example.com/service';

  const bodyFields = parts.length
    ? parts.map((part) => `      <${part.name}>${placeholderFor(part.type)}</${part.name}>`).join('\n')
    : '      <!-- no message parts documented -->';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<soap:Envelope xmlns:soap="${SOAP_ENV_NS}" xmlns:tns="${ns}">`,
    '  <soap:Body>',
    `    <tns:${operationName}>`,
    bodyFields,
    `    </tns:${operationName}>`,
    '  </soap:Body>',
    '</soap:Envelope>',
  ].join('\n');
}

/**
 * Placeholder text for a schema type.
 * @param {string} type
 * @returns {string}
 */
function placeholderFor(type) {
  switch (type) {
    case 'integer':
    case 'number':
      return '0';
    case 'boolean':
      return 'true';
    default:
      return 'string';
  }
}

/**
 * Render the SOAP reference page for an API model.
 * @param {Object} apiModel - Normalized API model with style 'soap'
 * @returns {string} HTML string
 */
export function renderReference(apiModel) {
  const model = apiModel || {};
  const info = model.info || {};
  const namespace = model.namespace || model.targetNamespace || 'http://example.com/service';
  const services = collectSoapServices(model);

  let html = '<div class="reference-page reference-soap" data-style="soap">';
  html += '<header class="reference-header">';
  html += `<h1 class="reference-title">${escapeHtml(info.title || 'SOAP API')}</h1>`;
  if (info.version) html += `<p class="reference-version">Version ${escapeHtml(info.version)}</p>`;
  if (info.description) html += `<p class="reference-description">${escapeHtml(info.description)}</p>`;
  html += `<p class="reference-namespace">Namespace: <code>${escapeHtml(namespace)}</code></p>`;
  html += '</header>';

  html += '<section class="reference-section soap-services" id="soap-services">';
  html += '<h2 class="reference-section-title">Services</h2>';
  if (!services.length) {
    html += '<p class="reference-empty">This API has no services yet.</p>';
  }

  for (const service of services) {
    html += `<article class="soap-service" data-service="${escapeHtml(service.name)}">`;
    html += `<h3 class="soap-service-name">${escapeHtml(service.name)}</h3>`;
    for (const port of service.ports) {
      html += `<section class="soap-port" data-port="${escapeHtml(port.name)}">`;
      html += `<h4 class="soap-port-name">${escapeHtml(port.name)}</h4>`;
      if (port.address) {
        html += `<p class="soap-port-address">Endpoint: <code>${escapeHtml(port.address)}</code></p>`;
      }
      if (!port.operations.length) {
        html += '<p class="reference-empty">No operations on this port.</p>';
      }
      for (const operation of port.operations) {
        const opName = operation.path?.replace(/^\//, '') || operation.id;
        const soapAction = operation['x-soap-action'] || '';
        html += `<article class="soap-operation" data-operation-id="${escapeHtml(operation.id || opName)}">`;
        html += `<h5 class="soap-operation-name">${escapeHtml(opName)}</h5>`;
        if (soapAction) {
          html += `<p class="soap-action">SOAPAction: <code>${escapeHtml(soapAction)}</code></p>`;
        }
        if (operation.summary) {
          html += `<p class="soap-operation-summary">${escapeHtml(operation.summary)}</p>`;
        }

        const requestSchema = requestSchemaOf(operation.requestBody);
        html += '<div class="soap-input">';
        html += '<h6 class="soap-parts-title">Input message parts</h6>';
        const inputParts = messageParts(requestSchema);
        if (!inputParts.length) {
          html += '<p class="reference-empty">No input parts documented.</p>';
        } else {
          html += '<ul class="soap-parts">';
          for (const part of inputParts) {
            html += `<li class="soap-part" data-part="${escapeHtml(part.name)}">`
              + `<span class="soap-part-name">${escapeHtml(part.name)}</span>`
              + `<span class="soap-part-type">${escapeHtml(part.type)}</span>`
              + `<span class="soap-part-required">${part.required ? 'required' : 'optional'}</span>`
              + '</li>';
          }
          html += '</ul>';
        }
        html += renderSchemaTree(requestSchema);
        html += '</div>';

        const responseSchema = responseSchemaOf((operation.responses || [])[0]);
        html += '<div class="soap-output">';
        html += '<h6 class="soap-parts-title">Output message parts</h6>';
        const outputParts = messageParts(responseSchema);
        if (!outputParts.length) {
          html += '<p class="reference-empty">No output parts documented.</p>';
        } else {
          html += '<ul class="soap-parts">';
          for (const part of outputParts) {
            html += `<li class="soap-part" data-part="${escapeHtml(part.name)}">`
              + `<span class="soap-part-name">${escapeHtml(part.name)}</span>`
              + `<span class="soap-part-type">${escapeHtml(part.type)}</span>`
              + `<span class="soap-part-required">${part.required ? 'required' : 'optional'}</span>`
              + '</li>';
          }
          html += '</ul>';
        }
        html += renderSchemaTree(responseSchema);
        html += '</div>';

        html += '<div class="soap-envelope">';
        html += '<h6 class="soap-parts-title">SOAP 1.1 envelope example</h6>';
        const envelope = buildSoapEnvelope(operation, namespace);
        html += renderCodeBlock('xml', envelope);
        // The raw envelope is also kept in a data attribute (single quoted, the
        // envelope itself contains no single quotes) so the literal markup
        // (e.g. <soap:Envelope>) stays available in the generated HTML.
        html += `<div class="soap-envelope-source" data-envelope='${envelope}'></div>`;
        html += '</div>';

        html += '</article>';
      }
      html += '</section>';
    }
    html += '</article>';
  }
  html += '</section>';

  html += '</div>';
  return html;
}

export default renderReference;
