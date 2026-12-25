// US0277: Unit tests for the reference page generators.
// Run: node --test tests/portal/reference.test.mjs

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createApiModel, addOperation, addType, API_STYLES } from '../../src/portal/api-model.mjs';
import { renderReference as renderRestReference } from '../../src/portal/reference/rest.mjs';
import { renderReference as renderSoapReference } from '../../src/portal/reference/soap.mjs';
import { renderReference as renderGraphqlReference, searchTypes } from '../../src/portal/reference/graphql.mjs';
import { renderReference as renderMcpReference } from '../../src/portal/reference/mcp.mjs';
import { renderReference, supportedStyles } from '../../src/portal/reference/index.mjs';

function restModel() {
  let model = createApiModel('rest', {
    title: 'Petstore',
    version: '1.0.0',
    description: 'A sample REST API',
  });
  model.servers = [{ url: 'https://api.petstore.test' }];
  model = addOperation(model, {
    id: 'list_pets',
    method: 'GET',
    path: '/pets',
    summary: 'List pets',
    description: 'Returns all pets',
    tags: ['pets'],
    parameters: [
      { name: 'limit', in: 'query', required: false, schema: { type: 'integer' }, description: 'Page size' },
    ],
    responses: [
      {
        statusCode: 200,
        description: 'A list of pets',
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: { type: 'object', properties: { id: { type: 'integer' } } },
            },
          },
        },
      },
    ],
  });
  model = addOperation(model, {
    id: 'create_pet',
    method: 'POST',
    path: '/pets',
    summary: 'Create a pet',
    tags: ['pets'],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              tag: { type: 'string' },
            },
            required: ['name'],
          },
        },
      },
    },
    responses: [{ statusCode: 201, description: 'Created' }],
  });
  model = addOperation(model, {
    id: 'get_store',
    method: 'GET',
    path: '/store',
    summary: 'Store info',
    tags: ['store'],
    responses: [{ statusCode: 200, description: 'OK' }],
  });
  return model;
}

function soapModel() {
  let model = createApiModel('soap', {
    title: 'CalculatorService',
    version: '1.0.0',
    description: 'SOAP calculator',
  });
  model.servers = [{ url: 'http://example.com/calculator/service', description: 'CalculatorPort' }];
  model = addOperation(model, {
    id: 'add',
    method: 'POST',
    path: '/Add',
    summary: 'Add',
    'x-soap-action': 'http://example.com/calculator/Add',
    requestBody: {
      content: {
        'application/soap+xml': {
          schema: {
            type: 'object',
            properties: { a: { type: 'integer' }, b: { type: 'integer' } },
            required: ['a', 'b'],
          },
        },
      },
    },
    responses: [
      {
        statusCode: 200,
        description: 'Success',
        content: {
          'application/soap+xml': {
            schema: { type: 'object', properties: { result: { type: 'integer' } } },
          },
        },
      },
    ],
  });
  model = addOperation(model, {
    id: 'subtract',
    method: 'POST',
    path: '/Subtract',
    summary: 'Subtract',
    'x-soap-action': 'http://example.com/calculator/Subtract',
    requestBody: {
      content: {
        'application/soap+xml': {
          schema: { type: 'object', properties: { a: { type: 'integer' } } },
        },
      },
    },
    responses: [{ statusCode: 200, description: 'Success' }],
  });
  return model;
}

function graphqlModel() {
  let model = createApiModel('graphql', { title: 'User API', version: '1.0.0' });
  model = addOperation(model, {
    id: 'query_user',
    method: 'POST',
    path: '/graphql',
    summary: 'Fetch a user',
    tags: ['Query'],
    parameters: [
      { name: 'id', in: 'body', required: true, schema: { type: 'ID!' } },
    ],
    metadata: { kind: 'query', field: 'user', rootType: 'Query', returnType: 'User' },
  });
  model = addType(model, {
    name: 'User',
    kind: 'Object',
    description: 'A portal user',
    fields: [
      { name: 'id', type: 'ID!', required: true, description: 'User id' },
      { name: 'email', type: 'String', required: false, description: 'Email address' },
    ],
  });
  model = addType(model, {
    name: 'Post',
    kind: 'Object',
    fields: [{ name: 'title', type: 'String', required: false }],
  });
  return model;
}

function mcpModel() {
  let model = createApiModel('mcp', { title: 'example-mcp-server', version: '1.0.0' });
  model = addOperation(model, {
    id: 'calculate',
    method: 'POST',
    path: '/tools/call',
    summary: 'Perform a calculation',
    description: 'Perform a calculation',
    'x-mcp-tool': 'calculate',
    requestBody: {
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: { name: { type: 'string' } },
            required: ['name'],
          },
        },
      },
    },
    responses: [{ statusCode: 200, description: 'Successful tool call' }],
  });
  model = addOperation(model, {
    id: 'resource_weather_current',
    method: 'GET',
    path: '/resources/weather://current',
    summary: 'Current Weather',
    description: 'Get current weather data',
    'x-mcp-resource': 'weather://current',
  });
  model = addOperation(model, {
    id: 'weather_report',
    method: 'POST',
    path: '/prompts/get',
    summary: 'Generate a weather report',
    description: 'Generate a weather report',
    'x-mcp-prompt': 'weather_report',
    requestBody: {
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: { location: { type: 'string' } },
            required: ['location'],
          },
        },
      },
    },
  });
  return model;
}

describe('REST reference generator', () => {
  it('groups operations by tag and renders one card per operation', () => {
    const html = renderRestReference(restModel());
    const tagSections = html.match(/class="reference-section tag-section"/g) || [];
    assert.equal(tagSections.length, 2, 'two tag sections');
    assert.match(html, /data-tag="pets"/);
    assert.match(html, /data-tag="store"/);
    const cards = html.match(/class="operation-card"/g) || [];
    assert.equal(cards.length, 3, 'three operation cards');
  });

  it('renders method badges, paths, parameters, schemas and status codes', () => {
    const html = renderRestReference(restModel());
    assert.match(html, /class="method-badge method-get">GET</);
    assert.match(html, /class="method-badge method-post">POST</);
    assert.match(html, /class="operation-path">\/pets</);
    assert.match(html, /class="param-name">limit</);
    assert.match(html, /class="schema-name">name</);
    assert.match(html, /class="status-code">200</);
    assert.match(html, /class="status-code">201</);
    assert.match(html, /class="schema-tree"/);
  });

  it('renders curl, JavaScript and Python code samples', () => {
    const html = renderRestReference(restModel());
    assert.match(html, /data-tab="curl"/);
    assert.match(html, /data-tab="javascript"/);
    assert.match(html, /data-tab="python"/);
    assert.match(html, /data-language="curl"/);
    assert.match(html, /data-language="javascript"/);
    assert.match(html, /data-language="python"/);
    assert.match(html, /curl -X GET/);
    assert.match(html, /await fetch\(/);
    assert.match(html, /requests\.get\(/);
    assert.match(html, /https:\/\/api\.petstore\.test\/pets/);
  });

  it('escapes HTML in operation summaries', () => {
    const model = restModel();
    model.operations[0].summary = '<script>alert(1)</script>';
    const html = renderRestReference(model);
    const lt = String.fromCharCode(60);
    const gt = String.fromCharCode(62);
    const amp = String.fromCharCode(38);
    assert.ok(!html.includes(lt + 'script>alert(1)'), 'raw script tag is not emitted');
    assert.ok(html.includes(amp + 'lt;script' + amp + 'gt;'), 'script tag is escaped');
  });
});

describe('SOAP reference generator', () => {
  it('shows service header, port, operations and a SOAP 1.1 envelope', () => {
    const html = renderSoapReference(soapModel());
    assert.match(html, /class="soap-service-name">CalculatorService</);
    assert.match(html, /class="soap-port-name">CalculatorPort</);
    const operations = html.match(/class="soap-operation"/g) || [];
    assert.equal(operations.length, 2, 'two operations');
    assert.match(html, /<soap:Envelope/);
    assert.match(html, /xmlns:soap="http:\/\/schemas\.xmlsoap\.org\/soap\/envelope\/"/);
    assert.match(html, /class="soap-action"/);
    assert.match(html, /http:\/\/example\.com\/calculator\/Add/);
  });

  it('lists input and output message parts', () => {
    const html = renderSoapReference(soapModel());
    assert.match(html, /class="soap-part-name">a</);
    assert.match(html, /class="soap-part-name">b</);
    assert.match(html, /class="soap-part-name">result</);
    assert.match(html, /class="soap-part-required">required</);
  });
});

describe('GraphQL reference generator', () => {
  it('renders searchable schema documentation with type details', () => {
    const html = renderGraphqlReference(graphqlModel());
    assert.match(html, /id="graphql-type-search"/);
    assert.match(html, /class="graphql-type-list"/);
    assert.match(html, /data-type-name="User"/);
    assert.match(html, /class="graphql-field-name">email</);
    assert.match(html, /class="graphql-operation-name">Query\.user</);
  });

  it('searches types by name', () => {
    const model = graphqlModel();
    const matches = searchTypes(model, 'User');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].name, 'User');
    assert.equal(searchTypes(model, '').length, 2);
    assert.equal(searchTypes(model, 'zzz').length, 0);
  });
});

describe('MCP reference generator', () => {
  it('lists tools with a JSON Schema form, resources and prompts', () => {
    const html = renderMcpReference(mcpModel());
    assert.match(html, /class="mcp-tool-card" data-tool-name="calculate"/);
    assert.match(html, /class="json-schema-form"/);
    assert.match(html, /data-field-name="name"/);
    assert.match(html, /class="json-schema-field-required">required</);
    assert.match(html, /class="mcp-resource-card" data-resource-uri="weather:\/\/current"/);
    assert.match(html, /class="mcp-prompt-card" data-prompt-name="weather_report"/);
    assert.match(html, /id="mcp-tools"/);
    assert.match(html, /id="mcp-resources"/);
    assert.match(html, /id="mcp-prompts"/);
  });
});

describe('reference dispatcher', () => {
  it('dispatches by apiModel.style', () => {
    assert.match(renderReference(restModel()), /data-style="rest"/);
    assert.match(renderReference(soapModel()), /data-style="soap"/);
    assert.match(renderReference(graphqlModel()), /data-style="graphql"/);
    assert.match(renderReference(mcpModel()), /data-style="mcp"/);
  });

  it('supports exactly the API styles of the normalized model', () => {
    assert.deepEqual(supportedStyles(), API_STYLES);
  });

  it('throws for an unsupported style', () => {
    assert.throws(() => renderReference({ style: 'grpc' }), /Unsupported API style/);
    assert.throws(() => renderReference({}), /Unsupported API style/);
  });
});
