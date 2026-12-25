// US0324: OpenAPI 3.1 draft builder from network calls
// Groups network calls by path/method, infers JSON schemas from bodies,
// merges with provided OpenAPI file if present, outputs OpenAPI 3.1 JSON.

import { randomUUID } from 'node:crypto';
import { parseOpenAPI } from '../portal/parsers/openapi.mjs';
import { importVersion, getNextVersion } from '../portal/api-storage.mjs';

/**
 * Build an OpenAPI 3.1 draft from recorded network calls.
 * @param {Object} options
 * @param {Object[]} options.networkCalls - Array of network call objects from exploration
 * @param {string} [options.providedSpec] - Optional existing OpenAPI spec to merge with
 * @param {Object} options.agent - Agent configuration with budget tracking
 * @param {string} [options.catalogId] - API catalog ID to import into
 * @param {DatabaseSync} [options.db] - Database connection (optional, uses default if not provided)
 * @returns {Promise<Object>} OpenAPI 3.1 JSON object
 */
export async function buildOpenApiDraft({ networkCalls, providedSpec, agent, catalogId, db }) {
  // Group calls by normalized path and method
  const groupedCalls = groupCallsByPathAndMethod(networkCalls);
  
  // Build paths from grouped calls
  const paths = {};
  const schemas = {};
  const securitySchemes = {};
  
  for (const [pathKey, calls] of groupedCalls) {
    const [method, normalizedPath] = parsePathKey(pathKey);
    
    if (!paths[normalizedPath]) {
      paths[normalizedPath] = {};
    }
    
    // Collect all request/response samples for schema inference
    const requestSamples = calls
      .filter(c => c.requestBody && c.requestBody.trim())
      .map(c => safeParseJson(c.requestBody));
    
    const responseSamples = calls
      .filter(c => c.responseBody && c.responseBody.trim())
      .map(c => safeParseJson(c.responseBody));
    
    // Infer request body schema
    const requestBody = inferRequestBodySchema(requestSamples);
    
    // Infer response schemas by status code
    const responses = inferResponsesByStatus(calls, responseSamples);
    
    // Detect auth schemes from headers
    const auth = detectAuth(calls);
    if (auth) {
      for (const [schemeName, scheme] of Object.entries(auth)) {
        securitySchemes[schemeName] = scheme;
      }
    }
    
    paths[normalizedPath][method] = {
      summary: `Auto-generated from exploration`,
      responses,
      ...(requestBody && { requestBody }),
      ...(auth && { security: Object.keys(auth).map(s => ({ [s]: [] })) }),
    };
  }
  
  // Build OpenAPI 3.1 document
  const openApiDoc = {
    openapi: '3.1.0',
    info: {
      title: agent?.name ? `${agent.name} API` : 'Explored API',
      version: '1.0.0',
      description: 'Auto-generated from network exploration',
    },
    paths,
    ...(Object.keys(schemas).length > 0 && { components: { schemas } }),
    ...(Object.keys(securitySchemes).length > 0 && {
      components: {
        ...(Object.keys(schemas).length > 0 && { schemas }),
        securitySchemes,
      }
    }),
  };
  
  // Merge with provided spec if present
  let mergedDoc = openApiDoc;
  if (providedSpec) {
    try {
      const provided = typeof providedSpec === 'string' 
        ? JSON.parse(providedSpec) 
        : providedSpec;
      mergedDoc = mergeOpenApiSpecs(provided, openApiDoc);
    } catch (e) {
      // If provided spec is invalid, use inferred only
      console.warn('Failed to parse provided spec, using inferred only:', e.message);
    }
  }
  
  // Import into API catalog if catalogId provided
  if (catalogId) {
    const specHash = generateSpecHash(mergedDoc);
    const model = parseOpenAPI(JSON.stringify(mergedDoc));
    // Use next version if catalog already has versions
    const nextVersion = getNextVersion(catalogId, db);
    model.info.version = nextVersion;
    await importVersion(catalogId, model, specHash, db);
  }
  
  // Record tokens used against agent budget
  if (agent && typeof agent.recordTokens === 'function') {
    agent.recordTokens({
      prompt: 0,
      completion: 0,
      total: 0,
      purpose: 'openapi-draft-build',
    });
  }
  
  return mergedDoc;
}

/**
 * Group network calls by normalized path and HTTP method.
 * @param {Object[]} calls
 * @returns {Map<string, Object[]>} Map of "method:path" -> calls
 */
function groupCallsByPathAndMethod(calls) {
  const grouped = new Map();
  
  for (const call of calls) {
    const { method, url } = call;
    if (!method || !url) continue;
    
    try {
      const urlObj = new URL(url);
      const path = urlObj.pathname;
      const normalizedPath = normalizePath(path);
      const key = `${method.toUpperCase()}:${normalizedPath}`;
      
      if (!grouped.has(key)) {
        grouped.set(key, []);
      }
      grouped.get(key).push(call);
    } catch (e) {
      // Skip invalid URLs
    }
  }
  
  return grouped;
}

/**
 * Normalize a path by replacing dynamic segments with parameter names.
 * e.g., /users/123 -> /users/{userId}
 * @param {string} path
 * @returns {string}
 */
function normalizePath(path) {
  // Split path into segments
  const segments = path.split('/').filter(s => s.length > 0);
  const normalizedSegments = [];
  
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    
    // Check if it's a numeric ID
    if (/^\d+$/.test(segment)) {
      normalizedSegments.push('{id}');
      continue;
    }
    
    // Check if it's a UUID
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) {
      normalizedSegments.push('{uuid}');
      continue;
    }
    
    // Keep all other segments as-is
    normalizedSegments.push(segment);
  }
  
  return '/' + normalizedSegments.join('/');
}

/**
 * Convert a path segment to a parameter name.
 * @param {string} segment
 * @returns {string}
 */
function toParamName(segment) {
  const lower = segment.toLowerCase();
  if (lower.endsWith('ies')) {
    return lower.slice(0, -3) + 'y';
  }
  if (lower.endsWith('s')) {
    return lower.slice(0, -1);
  }
  return lower;
}

/**
 * Parse a path key into method and normalized path.
 * @param {string} key
 * @returns {[string, string]}
 */
function parsePathKey(key) {
  const [method, ...pathParts] = key.split(':');
  return [method.toLowerCase(), pathParts.join(':')];
}

/**
 * Safely parse JSON, returning null on failure.
 * @param {string} text
 * @returns {any}
 */
function safeParseJson(text) {
  if (!text || typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Infer request body schema from samples.
 * @param {Object[]} samples
 * @returns {Object|null}
 */
function inferRequestBodySchema(samples) {
  if (samples.length === 0) return null;
  
  // Use first valid sample to infer schema
  const validSamples = samples.filter(s => s !== null);
  if (validSamples.length === 0) return null;
  
  const schema = inferSchemaFromSamples(validSamples);
  
  return {
    required: true,
    content: {
      'application/json': {
        schema,
      },
    },
  };
}

/**
 * Infer response schemas grouped by status code.
 * @param {Object[]} calls
 * @param {Object[]} samples
 * @returns {Object}
 */
function inferResponsesByStatus(calls, samples) {
  const responses = {};
  
  // Group samples by status code
  const byStatus = new Map();
  for (let i = 0; i < calls.length; i++) {
    const call = calls[i];
    const sample = samples[i];
    const status = call.status || 200;
    
    if (!byStatus.has(status)) {
      byStatus.set(status, []);
    }
    if (sample) {
      byStatus.get(status).push(sample);
    }
  }
  
  // Build response for each status
  for (const [status, statusSamples] of byStatus) {
    const schema = inferSchemaFromSamples(statusSamples);
    
    responses[status] = {
      description: `Response with status ${status}`,
      content: {
        'application/json': {
          schema,
        },
      },
    };
  }
  
  return responses;
}

/**
 * Infer a JSON schema from multiple samples.
 * @param {Object[]} samples
 * @returns {Object}
 */
function inferSchemaFromSamples(samples) {
  if (samples.length === 0) return {};
  
  // Start with a basic schema
  const schema = {
    type: 'object',
    properties: {},
  };
  
  // Collect all keys from all samples
  const allKeys = new Set();
  for (const sample of samples) {
    if (sample && typeof sample === 'object' && !Array.isArray(sample)) {
      for (const key of Object.keys(sample)) {
        allKeys.add(key);
      }
    }
  }
  
  // Infer type for each property
  for (const key of allKeys) {
    const values = samples
      .filter(s => s && typeof s === 'object' && key in s)
      .map(s => s[key]);
    
    schema.properties[key] = inferPropertyType(values);
  }
  
  return schema;
}

/**
 * Infer the JSON Schema type for a set of values.
 * @param {any[]} values
 * @returns {Object}
 */
function inferPropertyType(values) {
  if (values.length === 0) return {};
  
  // Check if all are the same type
  const types = new Set(values.map(v => {
    if (v === null) return 'null';
    if (Array.isArray(v)) return 'array';
    if (typeof v === 'object') return 'object';
    return typeof v;
  }));
  
  if (types.size === 1) {
    const type = types.values().next().value;
    if (type === 'string') return { type: 'string' };
    if (type === 'number') return { type: 'number' };
    if (type === 'boolean') return { type: 'boolean' };
    if (type === 'null') return { type: 'null' };
    if (type === 'array') return { type: 'array' };
    if (type === 'object') return { type: 'object', properties: {} };
  }
  
  // Mixed types - allow multiple
  const typeArray = Array.from(types).filter(t => t !== 'null');
  if (typeArray.length > 0) {
    return { type: typeArray.length === 1 ? typeArray[0] : typeArray };
  }
  
  return {};
}

/**
 * Detect authentication schemes from request headers.
 * @param {Object[]} calls
 * @returns {Object|null}
 */
function detectAuth(calls) {
  const authHeaders = new Map();
  
  for (const call of calls) {
    const headers = call.requestHeaders || {};
    for (const [key, value] of Object.entries(headers)) {
      const lowerKey = key.toLowerCase();
      if (lowerKey === 'authorization' && value) {
        if (value.startsWith('Bearer ')) {
          authHeaders.set('bearerAuth', {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          });
        } else if (value.startsWith('ApiKey') || value.startsWith('API-Key')) {
          authHeaders.set('apiKeyAuth', {
            type: 'apiKey',
            in: 'header',
            name: 'X-API-Key',
          });
        } else if (value.startsWith('Basic ')) {
          authHeaders.set('basicAuth', {
            type: 'http',
            scheme: 'basic',
          });
        }
      }
      if (lowerKey === 'x-api-key' && value) {
        authHeaders.set('apiKeyAuth', {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
        });
      }
    }
  }
  
  return authHeaders.size > 0 ? Object.fromEntries(authHeaders) : null;
}

/**
 * Merge two OpenAPI specs, with providedSpec as base and inferred as additions.
 * @param {Object} provided
 * @param {Object} inferred
 * @returns {Object}
 */
function mergeOpenApiSpecs(provided, inferred) {
  const merged = { ...provided };
  
  // Merge paths
  if (!merged.paths) merged.paths = {};
  for (const [path, methods] of Object.entries(inferred.paths || {})) {
    if (!merged.paths[path]) {
      merged.paths[path] = {};
    }
    for (const [method, operation] of Object.entries(methods)) {
      if (!merged.paths[path][method]) {
        merged.paths[path][method] = operation;
      }
    }
  }
  
  // Merge components/schemas
  if (inferred.components?.schemas) {
    if (!merged.components) merged.components = {};
    if (!merged.components.schemas) merged.components.schemas = {};
    for (const [name, schema] of Object.entries(inferred.components.schemas)) {
      if (!merged.components.schemas[name]) {
        merged.components.schemas[name] = schema;
      }
    }
  }
  
  // Merge components/securitySchemes
  if (inferred.components?.securitySchemes) {
    if (!merged.components) merged.components = {};
    if (!merged.components.securitySchemes) merged.components.securitySchemes = {};
    for (const [name, scheme] of Object.entries(inferred.components.securitySchemes)) {
      if (!merged.components.securitySchemes[name]) {
        merged.components.securitySchemes[name] = scheme;
      }
    }
  }
  
  return merged;
}

/**
 * Generate a hash for the spec.
 * @param {Object} doc
 * @returns {string}
 */
function generateSpecHash(doc) {
  const str = JSON.stringify(doc);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return `spec-${Math.abs(hash).toString(36)}`;
}

export default buildOpenApiDraft;