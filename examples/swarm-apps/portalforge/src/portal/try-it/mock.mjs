// US0278: Mock responses for the Try-It console.
// Reads examples from apiModel.operations[].responses[].examples and falls back
// to a minimal example generated from the response schema.

/**
 * Find the response definition for a status code.
 * Falls back to the closest documented status (e.g. 200 -> 201 -> default).
 * @param {object} operation
 * @param {number|string} [statusCode]
 * @returns {object|null}
 */
export function findResponse(operation, statusCode) {
  const responses = Array.isArray(operation?.responses) ? operation.responses : [];
  if (!responses.length) return null;
  const wanted = Number(statusCode);
  if (Number.isFinite(wanted)) {
    const exact = responses.find((r) => Number(r?.statusCode) === wanted);
    if (exact) return exact;
    const fallback = responses.find((r) => Number(r?.statusCode) === 200);
    if (fallback) return fallback;
  }
  const def = responses.find((r) => String(r?.statusCode) === 'default');
  if (def) return def;
  return responses[0];
}

/**
 * Extract an example body from a response definition.
 * Supports `examples` (map or array), `example`, and `content[mediaType].example`.
 * @param {object} operation
 * @param {number|string} [statusCode]
 * @returns {any} the example body, or undefined when none is documented
 */
export function findExampleResponse(operation, statusCode) {
  const response = findResponse(operation, statusCode);
  if (!response) return undefined;

  const examples = response.examples;
  if (examples) {
    if (Array.isArray(examples)) {
      if (examples.length) return examples[0]?.value ?? examples[0]?.example ?? examples[0];
    } else if (typeof examples === 'object') {
      const keys = Object.keys(examples);
      if (keys.length) {
        const first = examples[keys[0]];
        return first?.value ?? first?.example ?? first;
      }
    } else if (examples !== undefined) {
      return examples;
    }
  }

  if (response.example !== undefined) return response.example;

  const content = response.content;
  if (content && typeof content === 'object') {
    for (const media of Object.values(content)) {
      if (media?.example !== undefined) return media.example;
      if (media?.examples) {
        const keys = Object.keys(media.examples);
        if (keys.length) {
          const first = media.examples[keys[0]];
          return first?.value ?? first?.example ?? first;
        }
      }
    }
  }

  return undefined;
}

/**
 * Generate a minimal example value from a JSON schema.
 * Full schema-driven generation is deferred; this covers the common primitives.
 * @param {object} schema
 * @returns {any}
 */
export function generateFromSchema(schema) {
  if (!schema || typeof schema !== 'object') return null;
  if (schema.example !== undefined) return schema.example;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum && schema.enum.length) return schema.enum[0];

  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  switch (type) {
    case 'integer':
    case 'number':
      return 0;
    case 'boolean':
      return false;
    case 'array':
      return [];
    case 'object':
    default: {
      const properties = schema.properties || {};
      const out = {};
      for (const [key, prop] of Object.entries(properties)) {
        out[key] = generateFromSchema(prop);
      }
      return out;
    }
  }
}

/**
 * Build a mock response for an operation.
 * @param {object} operation
 * @param {number|string} [statusCode]
 * @returns {{status:number, headers:object, body:any, mockUsed:true}}
 */
export function buildMockResponse(operation, statusCode = 200) {
  const response = findResponse(operation, statusCode);
  const status = Number(response?.statusCode) || Number(statusCode) || 200;

  let body = findExampleResponse(operation, statusCode);
  if (body === undefined) {
    const schema = response?.schema
      ?? response?.content?.['application/json']?.schema
      ?? response?.content?.['application/xml']?.schema;
    body = generateFromSchema(schema);
  }

  return {
    status,
    headers: { 'content-type': 'application/json' },
    body,
    mockUsed: true,
  };
}

export default { findExampleResponse, findResponse, generateFromSchema, buildMockResponse };
