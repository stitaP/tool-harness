// NO REUSE: module:gridsight/src/model/measure-engine.mjs is a DAX measure expression evaluator and does not fit GraphQL SDL or introspection parsing.
// US0274: GraphQL SDL and introspection import parser.

import { parse, buildSchema, buildClientSchema, valueFromASTUntyped, isSpecifiedDirective } from 'graphql';
import { createApiModel, addOperation, addType } from '../api-model.mjs';

const BUILT_IN_SCALARS = new Set(['String', 'Int', 'Float', 'Boolean', 'ID']);
const ROOT_TYPE_NAMES = ['Query', 'Mutation', 'Subscription'];

const TYPE_KINDS = {
  GraphQLObjectType: 'Object',
  GraphQLInterfaceType: 'Interface',
  GraphQLUnionType: 'Union',
  GraphQLScalarType: 'Scalar',
  GraphQLEnumType: 'Enum',
  GraphQLInputObjectType: 'InputObject',
};

function isIntrospectionType(name) {
  return name.startsWith('__');
}

function typeKindOf(type) {
  return TYPE_KINDS[type.constructor.name] || 'Unknown';
}

function printType(type) {
  return String(type);
}

function isRequiredType(type) {
  return type.constructor.name === 'GraphQLNonNull';
}

function unwrapType(type) {
  let current = type;
  while (current && current.ofType) current = current.ofType;
  return current;
}

function directiveValue(value) {
  if (value && typeof value === 'object' && typeof value.kind === 'string') {
    try {
      return valueFromASTUntyped(value);
    } catch {
      return value.value;
    }
  }
  return value;
}

function directiveToJson(directive) {
  const args = {};
  const rawArgs = directive.args || directive.arguments || [];
  for (const arg of rawArgs) {
    const name = typeof arg.name === 'string' ? arg.name : arg.name.value;
    args[name] = directiveValue(arg.value);
  }
  const name = typeof directive.name === 'string' ? directive.name : directive.name.value;
  return { name, args };
}

/**
 * Collect applied directives from a parsed SDL document, keyed by type name.
 * @param {Object} document - GraphQL AST DocumentNode
 * @returns {Map<string, Object>}
 */
function collectSdlDirectives(document) {
  const byType = new Map();
  for (const definition of document.definitions) {
    if (!definition.name || !definition.name.value) continue;
    const typeName = definition.name.value;
    if (!byType.has(typeName)) {
      byType.set(typeName, { directives: [], fields: new Map(), values: new Map() });
    }
    const entry = byType.get(typeName);
    entry.directives.push(...(definition.directives || []).map(directiveToJson));

    const fieldDefs = [
      ...(definition.fields || []),
      ...(definition.inputFields || []),
    ];
    for (const field of fieldDefs) {
      entry.fields.set(field.name.value, (field.directives || []).map(directiveToJson));
    }
    for (const value of definition.values || []) {
      entry.values.set(value.name.value, (value.directives || []).map(directiveToJson));
    }
  }
  return byType;
}

function sdlDirectivesFor(sdlDirectives, typeName, fieldName) {
  const entry = sdlDirectives.get(typeName);
  if (!entry) return [];
  if (fieldName && entry.fields.has(fieldName)) return entry.fields.get(fieldName);
  if (fieldName && entry.values.has(fieldName)) return entry.values.get(fieldName);
  return entry.directives;
}

function introspectionDirectivesFor(source) {
  const directives = [];
  if (!source) return directives;
  if (source.deprecationReason) {
    directives.push({ name: 'deprecated', args: { reason: source.deprecationReason } });
  }
  if (source.specifiedByURL) {
    directives.push({ name: 'specifiedBy', args: { url: source.specifiedByURL } });
  }
  if (Array.isArray(source.appliedDirectives)) {
    for (const directive of source.appliedDirectives) {
      directives.push(directiveToJson(directive));
    }
  }
  return directives;
}

function defaultValueOf(arg) {
  if (arg.defaultValue !== undefined) return arg.defaultValue;
  const literal = arg.default && arg.default.literal;
  if (literal) {
    try {
      return valueFromASTUntyped(literal);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function argumentToParameter(arg) {
  const type = printType(arg.type);
  return {
    name: arg.name,
    in: 'body',
    required: isRequiredType(arg.type),
    description: arg.description || undefined,
    schema: {
      type: type,
      required: isRequiredType(arg.type),
      defaultValue: defaultValueOf(arg),
    },
  };
}

function fieldToJson(field, directives) {
  const args = (field.args || []).map(argumentToParameter);
  return {
    name: field.name,
    type: printType(field.type),
    required: isRequiredType(field.type),
    description: field.description || undefined,
    deprecationReason: field.deprecationReason || undefined,
    arguments: args,
    directives,
  };
}

function mergeDirectives(...lists) {
  const seen = new Set();
  const merged = [];
  for (const list of lists) {
    for (const directive of list || []) {
      const key = `${directive.name}:${JSON.stringify(directive.args || {})}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(directive);
    }
  }
  return merged;
}

function typeToJson(type, directivesFor) {
  const kind = typeKindOf(type);
  const typeDirectives = directivesFor(type.name);
  const json = {
    name: type.name,
    kind,
    description: type.description || undefined,
    fields: [],
    metadata: {
      directives: typeDirectives,
    },
  };

  if (kind === 'Object' || kind === 'Interface' || kind === 'InputObject') {
    const fieldMap = type.getFields ? type.getFields() : {};
    json.fields = Object.values(fieldMap).map(field =>
      fieldToJson(field, directivesFor(type.name, field.name)),
    );
    json.metadata.directives = mergeDirectives(
      typeDirectives,
      ...json.fields.map(field => field.directives),
    );
  } else if (kind === 'Enum') {
    json.values = type.getValues().map(value => ({
      name: value.name,
      description: value.description || undefined,
      deprecationReason: value.deprecationReason || undefined,
      directives: directivesFor(type.name, value.name),
    }));
    json.metadata.directives = mergeDirectives(
      typeDirectives,
      ...json.values.map(value => value.directives),
    );
  } else if (kind === 'Union') {
    json.possibleTypes = type.getTypes().map(member => member.name);
  } else if (kind === 'Scalar') {
    json.specifiedByURL = type.specifiedByURL || undefined;
  }

  return json;
}

function rootTypeOf(schema, name) {
  const getter = {
    Query: 'getQueryType',
    Mutation: 'getMutationType',
    Subscription: 'getSubscriptionType',
  }[name];
  const root = getter ? schema[getter]() : undefined;
  return root && root.name === name ? root : undefined;
}

function operationFromField(rootKind, field) {
  const args = (field.args || []).map(argumentToParameter);
  return {
    id: `${rootKind.toLowerCase()}_${field.name}`,
    method: 'POST',
    path: '/graphql',
    summary: field.description || `${rootKind} ${field.name}`,
    description: field.description || undefined,
    parameters: args,
    requestBody: {
      required: args.length > 0,
      content: 'application/json',
      schema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          variables: { type: 'object' },
          operationName: { type: 'string' },
        },
      },
    },
    responses: [
      {
        statusCode: 200,
        description: 'GraphQL response',
        schema: { type: 'object' },
      },
    ],
    tags: [rootKind],
    metadata: {
      kind: rootKind.toLowerCase(),
      field: field.name,
      rootType: rootKind,
      returnType: printType(field.type),
      arguments: args,
    },
  };
}

/**
 * Convert a GraphQLSchema into the normalized API model.
 * @param {Object} schema - GraphQLSchema
 * @param {Function} directivesFor - (typeName, fieldName) => directive list
 * @param {Object} [info] - API info overrides
 * @returns {Object} ApiModel
 */
function schemaToApiModel(schema, directivesFor, info = {}) {
  let model = createApiModel('graphql', {
    title: info.title || 'GraphQL API',
    version: info.version || '1.0.0',
    description: info.description || schema.description || undefined,
  });

  for (const rootKind of ROOT_TYPE_NAMES) {
    const rootType = rootTypeOf(schema, rootKind);
    if (!rootType) continue;
    const fields = rootType.getFields ? rootType.getFields() : {};
    for (const field of Object.values(fields)) {
      model = addOperation(model, operationFromField(rootKind, field));
    }
  }

  const typeMap = schema.getTypeMap();
  for (const type of Object.values(typeMap)) {
    if (isIntrospectionType(type.name)) continue;
    if (type.constructor.name === 'GraphQLScalarType' && BUILT_IN_SCALARS.has(type.name)) continue;
    model = addType(model, typeToJson(type, directivesFor));
  }

  return model;
}

/**
 * Parse a GraphQL SDL string into the normalized API model.
 * @param {string} sdlString - GraphQL SDL source
 * @returns {Object} ApiModel with style 'graphql'
 */
export function parseGraphQLSDL(sdlString) {
  if (typeof sdlString !== 'string' || sdlString.trim() === '') {
    throw new TypeError('parseGraphQLSDL requires a non-empty SDL string');
  }
  const document = parse(sdlString);
  const schema = buildSchema(sdlString, { assumeValidSDL: false });
  const sdlDirectives = collectSdlDirectives(document);
  const directivesFor = (typeName, fieldName) => sdlDirectivesFor(sdlDirectives, typeName, fieldName);
  return schemaToApiModel(schema, directivesFor);
}

/**
 * Parse a GraphQL introspection result into the normalized API model.
 * @param {Object} json - Introspection JSON (result of an introspection query)
 * @returns {Object} ApiModel with style 'graphql'
 */
export function parseGraphQLIntrospection(json) {
  const payload = json && json.data ? json.data : json;
  if (!payload || !payload.__schema) {
    throw new TypeError('parseGraphQLIntrospection requires an introspection result with __schema');
  }
  const schema = buildClientSchema(payload);
  const directivesFor = (typeName, fieldName) => {
    const type = schema.getType(typeName);
    if (!type) return [];
    if (fieldName) {
      const fields = type.getFields ? type.getFields() : {};
      const field = fields[fieldName];
      if (field) return introspectionDirectivesFor(field);
      const values = type.getValues ? type.getValues() : [];
      const value = values.find(v => v.name === fieldName);
      if (value) return introspectionDirectivesFor(value);
      return [];
    }
    return introspectionDirectivesFor(type);
  };
  return schemaToApiModel(schema, directivesFor);
}

// US0274: exported for callers that need to distinguish built-in GraphQL
// directives (deprecated, specifiedBy, ...) from custom applied directives.
export { isSpecifiedDirective };
