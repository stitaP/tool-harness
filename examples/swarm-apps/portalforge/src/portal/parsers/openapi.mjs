// US0272: OpenAPI 3.1 import parser
// Converts OpenAPI 3.1 JSON/YAML to normalized API model
// NO REUSE: gridsight measure-engine is a DAX expression evaluator, unrelated to OpenAPI parsing

import { createApiModel, addOperation, addType, generateOperationId } from '../api-model.mjs';
import { parse as parseYaml } from 'yaml';

/**
 * Parse an OpenAPI 3.1 document (JSON or YAML string) into a normalized API model.
 * @param {string} text - The OpenAPI document as JSON or YAML string
 * @returns {Object} ApiModel with style 'rest', operations, types, auth, servers
 * @throws {Error} If the document is invalid or missing required fields
 */
export function parseOpenAPI(text) {
  // Detect format and parse
  const trimmed = text.trim();
  let doc;
  
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    // JSON
    try {
      doc = JSON.parse(text);
    } catch (e) {
      throw new Error(`Invalid JSON: ${e.message}`);
    }
  } else {
    // YAML
    try {
      doc = parseYaml(text);
    } catch (e) {
      throw new Error(`Invalid YAML: ${e.message}`);
    }
  }
  
  // Validate required fields
  if (!doc.openapi) {
    throw new Error('Missing required field: openapi');
  }
  if (!doc.info) {
    throw new Error('Missing required field: info');
  }
  if (!doc.paths) {
    throw new Error('Missing required field: paths');
  }
  
  // Check OpenAPI version is 3.x
  const versionStr = String(doc.openapi);
  const version = versionStr.split('.')[0];
  if (version !== '3') {
    throw new Error(`Unsupported OpenAPI version: ${doc.openapi}. Only 3.x is supported.`);
  }
  
  // Create base model
  const model = createApiModel('rest', {
    title: doc.info.title || 'Untitled API',
    version: doc.info.version || '1.0.0',
    description: doc.info.description || '',
  });
  
  // Extract servers
  if (doc.servers && Array.isArray(doc.servers)) {
    model.servers = doc.servers.map(s => ({
      url: s.url,
      description: s.description,
    }));
  }
  
  // Extract security schemes
  const securitySchemes = doc.components?.securitySchemes || {};
  const globalSecurity = doc.security || [];
  
  // Build auth from security schemes
  if (Object.keys(securitySchemes).length > 0) {
    model.auth = {
      type: 'multiple',
      schemes: {},
    };
    
    for (const [name, scheme] of Object.entries(securitySchemes)) {
      model.auth.schemes[name] = {
        type: scheme.type,
        ...scheme,
      };
    }
  }
  
  // Resolve all $ref in the document
  const resolvedDoc = resolveRefs(doc, doc);
  
  // Extract types from components/schemas
  const schemas = resolvedDoc.components?.schemas || {};
  for (const [name, schema] of Object.entries(schemas)) {
    const type = {
      name,
      kind: 'schema',
      schema,
    };
    model.types = addType(model, type).types;
  }
  
  // Extract operations from paths
  for (const [path, pathItem] of Object.entries(resolvedDoc.paths)) {
    const httpMethods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
    
    for (const method of httpMethods) {
      const operation = pathItem[method];
      if (!operation) continue;
      
      // Build parameters
      const parameters = [];
      
      // Path-level parameters
      if (pathItem.parameters && Array.isArray(pathItem.parameters)) {
        for (const param of pathItem.parameters) {
          parameters.push(convertParameter(param));
        }
      }
      
      // Operation-level parameters
      if (operation.parameters && Array.isArray(operation.parameters)) {
        for (const param of operation.parameters) {
          parameters.push(convertParameter(param));
        }
      }
      
      // Build requestBody
      let requestBody = undefined;
      if (operation.requestBody) {
        const rb = operation.requestBody;
        const content = {};
        if (rb.content) {
          for (const [mediaType, mediaTypeObj] of Object.entries(rb.content)) {
            content[mediaType] = {
              schema: mediaTypeObj.schema,
            };
          }
        }
        requestBody = {
          description: rb.description,
          required: rb.required,
          content,
        };
      }
      
      // Build responses
      const responses = [];
      if (operation.responses) {
        for (const [statusCode, response] of Object.entries(operation.responses)) {
          const content = {};
          if (response.content) {
            for (const [mediaType, mediaTypeObj] of Object.entries(response.content)) {
              content[mediaType] = {
                schema: mediaTypeObj.schema,
              };
            }
          }
          responses.push({
            statusCode: parseInt(statusCode, 10) || statusCode,
            description: response.description || '',
            content: Object.keys(content).length > 0 ? content : undefined,
          });
        }
      }
      
      // Determine operation ID
      const opId = operation.operationId || generateOperationId(method.toUpperCase(), path);
      
      // Build operation
      const operationObj = {
        id: opId,
        method: method.toUpperCase(),
        path,
        summary: operation.summary,
        description: operation.description,
        parameters,
        requestBody,
        responses,
        tags: operation.tags || [],
        security: operation.security || globalSecurity,
      };
      
      model.operations = addOperation(model, operationObj).operations;
    }
  }
  
  return model;
}

/**
 * Convert OpenAPI parameter to normalized parameter.
 * @param {Object} param - OpenAPI parameter object
 * @returns {Object} Normalized parameter
 */
function convertParameter(param) {
  return {
    name: param.name,
    in: param.in,
    schema: param.schema,
    description: param.description,
    required: param.required || false,
  };
}

/**
 * Resolve all $ref references in the document (internal refs only).
 * @param {Object} obj - The object to resolve refs in
 * @param {Object} root - The root document for reference lookup
 * @returns {Object} Object with resolved references
 */
function resolveRefs(obj, root) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => resolveRefs(item, root));
  }
  
  // Check if this is a $ref
  if (obj.$ref && typeof obj.$ref === 'string') {
    const resolved = resolveRef(obj.$ref, root);
    // Recursively resolve in case the resolved value also has refs
    return resolveRefs(resolved, root);
  }
  
  // Recursively resolve in all properties
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    result[key] = resolveRefs(value, root);
  }
  return result;
}

/**
 * Resolve a single $ref pointer.
 * @param {string} ref - The $ref string (e.g., '#/components/schemas/Pet')
 * @param {Object} root - The root document
 * @returns {Object} The resolved value
 */
function resolveRef(ref, root) {
  // Only handle internal refs starting with #
  if (!ref.startsWith('#/')) {
    // External ref - return as-is for now (deferred to later story)
    return { $ref: ref };
  }
  
  // Remove leading #/
  const path = ref.substring(2).split('/');
  let current = root;
  
  for (const segment of path) {
    // Handle escaped characters per JSON Pointer spec
    const decoded = segment.replace(/~1/g, '/').replace(/~0/g, '~');
    if (current && typeof current === 'object' && decoded in current) {
      current = current[decoded];
    } else {
      throw new Error(`Cannot resolve reference: ${ref}`);
    }
  }
  
  return current;
}