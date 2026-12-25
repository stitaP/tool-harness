// US0271: Normalized API model schema and TypeScript interfaces.
// Defines the unified model for REST, SOAP, GraphQL, and MCP APIs.
// All four API styles share this catalog with versioning and changelog diffs.

import { randomUUID } from 'node:crypto';

/**
 * API style types.
 * @typedef {'rest' | 'soap' | 'graphql' | 'mcp'} ApiStyle
 */

/**
 * API information.
 * @typedef {Object} ApiInfo
 * @property {string} title - API title
 * @property {string} [version] - API version
 * @property {string} [description] - API description
 * @property {string[]} [servers] - Server URLs
 */

/**
 * API authentication configuration.
 * @typedef {Object} ApiAuth
 * @property {string} [type] - Auth type (apiKey, http, oauth2, etc.)
 * @property {Object} [scheme] - Auth scheme details
 */

/**
 * API server configuration.
 * @typedef {Object} ApiServer
 * @property {string} url - Server URL
 * @property {string} [description] - Server description
 */

/**
 * API operation parameter.
 * @typedef {Object} Parameter
 * @property {string} name - Parameter name
 * @property {string} in - Location (path, query, header, cookie, body)
 * @property {string} [schema] - JSON Schema for the parameter
 * @property {string} [description] - Parameter description
 * @property {boolean} [required] - Whether parameter is required
 */

/**
 * API operation response.
 * @typedef {Object} Response
 * @property {number} [statusCode] - HTTP status code
 * @property {string} [description] - Response description
 * @property {Object} [schema] - JSON Schema for the response
 */

/**
 * API operation.
 * @typedef {Object} Operation
 * @property {string} id - Unique operation identifier
 * @property {string} method - HTTP method or operation type
 * @property {string} path - Endpoint path or operation name
 * @property {string} [summary] - Short summary
 * @property {Parameter[]} [parameters] - Request parameters
 * @property {Object} [requestBody] - Request body schema
 * @property {Response[]} [responses] - Response definitions
 * @property {string[]} [tags] - Operation tags
 */

/**
 * API type definition.
 * @typedef {Object} Type
 * @property {string} name - Type name
 * @property {string} kind - Type kind (schema, interface, enum, etc.)
 * @property {Object} [schema] - JSON Schema definition
 */

/**
 * Normalized API model covering all four API styles.
 * @typedef {Object} ApiModel
 * @property {ApiStyle} style - API style (rest, soap, graphql, mcp)
 * @property {ApiInfo} info - API information
 * @property {Operation[]} [operations] - API operations
 * @property {Type[]} [types] - Type definitions
 * @property {ApiAuth} [auth] - Authentication configuration
 * @property {ApiServer[]} [servers] - Server configurations
 */

/**
 * Create a new API model.
 * @param {ApiStyle} style - API style
 * @param {ApiInfo} info - API information
 * @returns {ApiModel} The API model
 */
export function createApiModel(style, info) {
  return {
    style,
    info,
    operations: [],
    types: [],
    auth: undefined,
    servers: [],
  };
}

/**
 * Add an operation to an API model.
 * @param {ApiModel} model - The API model
 * @param {Operation} operation - The operation to add
 * @returns {ApiModel} The updated model
 */
export function addOperation(model, operation) {
  return {
    ...model,
    operations: [...model.operations, operation],
  };
}

/**
 * Add a type to an API model.
 * @param {ApiModel} model - The API model
 * @param {Type} type - The type to add
 * @returns {ApiModel} The updated model
 */
export function addType(model, type) {
  return {
    ...model,
    types: [...model.types, type],
  };
}

/**
 * Generate a unique operation ID from method and path.
 * @param {string} method - HTTP method
 * @param {string} path - Endpoint path
 * @returns {string} Operation ID
 */
export function generateOperationId(method, path) {
  const cleanPath = path.replace(/[{}]/g, '').replace(/\//g, '_').replace(/^_/, '');
  const verb = method.toLowerCase();
  return `${verb}_${cleanPath}`;
}

/**
 * Generate a unique type ID from name.
 * @param {string} name - Type name
 * @returns {string} Type ID
 */
export function generateTypeId(name) {
  return name;
}

/**
 * Deep equality check for objects.
 * @param {any} a - First value
 * @param {any} b - Second value
 * @returns {boolean} True if equal
 */
export function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== 'object' || typeof b !== 'object') return false;
  
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  
  if (keysA.length !== keysB.length) return false;
  
  for (const key of keysA) {
    if (!keysB.includes(key)) return false;
    if (!deepEqual(a[key], b[key])) return false;
  }
  
  return true;
}

/**
 * Compute the diff between two API models.
 * @param {ApiModel} oldModel - The old model
 * @param {ApiModel} newModel - The new model
 * @returns {Object} Changelog entry with added, removed, changed operations and types
 */
export function computeDiff(oldModel, newModel) {
  // Match operations by method:path (logical identity) rather than id
  // This allows detecting changes when operation IDs differ across versions
  const oldOps = new Map(oldModel.operations.map(op => [`${op.method}:${op.path}`, op]));
  const newOps = new Map(newModel.operations.map(op => [`${op.method}:${op.path}`, op]));
  
  const oldTypes = new Map(oldModel.types.map(t => [t.name, t]));
  const newTypes = new Map(newModel.types.map(t => [t.name, t]));
  
  const addedOperations = [];
  const removedOperations = [];
  const changedOperations = [];
  
  // Check for added and changed operations
  for (const [key, newOp] of newOps) {
    if (!oldOps.has(key)) {
      addedOperations.push(newOp);
    } else {
      const oldOp = oldOps.get(key);
      if (!deepEqual(oldOp, newOp)) {
        changedOperations.push({
          id: newOp.id,
          old: oldOp,
          new: newOp,
        });
      }
    }
  }
  
  // Check for removed operations
  for (const [key, oldOp] of oldOps) {
    if (!newOps.has(key)) {
      removedOperations.push(oldOp);
    }
  }
  
  const addedTypes = [];
  const removedTypes = [];
  const changedTypes = [];
  
  // Check for added and changed types
  for (const [name, newType] of newTypes) {
    if (!oldTypes.has(name)) {
      addedTypes.push(newType);
    } else {
      const oldType = oldTypes.get(name);
      if (!deepEqual(oldType, newType)) {
        changedTypes.push({
          name,
          old: oldType,
          new: newType,
        });
      }
    }
  }
  
  // Check for removed types
  for (const [name, oldType] of oldTypes) {
    if (!newTypes.has(name)) {
      removedTypes.push(oldType);
    }
  }
  
  return {
    addedOperations,
    removedOperations,
    changedOperations,
    addedTypes,
    removedTypes,
    changedTypes,
  };
}

// Export type constants
export const API_STYLES = ['rest', 'soap', 'graphql', 'mcp'];

/**
 * Validate an API style string.
 * @param {string} style - Style to validate
 * @returns {boolean} True if valid
 */
export function isValidApiStyle(style) {
  return API_STYLES.includes(style);
}