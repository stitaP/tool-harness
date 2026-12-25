// US0275: Tests for MCP manifest parser
// Run with: node --test tests/portal/parsers/mcp.test.mjs

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMCPManifest } from '../../../src/portal/parsers/mcp.mjs';

describe('parseMCPManifest', () => {
  let manifest;
  
  before(() => {
    const content = readFileSync('tests/fixtures/mcp-manifest.json', 'utf-8');
    manifest = JSON.parse(content);
  });

  it('returns an ApiModel with style "mcp"', () => {
    const model = parseMCPManifest(manifest);
    assert.equal(model.style, 'mcp');
  });

  it('extracts 6 operations (3 tools, 2 resources, 1 prompt)', () => {
    const model = parseMCPManifest(manifest);
    assert.equal(model.operations.length, 6);
  });

  it('creates POST operation for each tool at /tools/call', () => {
    const model = parseMCPManifest(manifest);
    
    const tools = model.operations.filter(op => op.method === 'POST' && op.path === '/tools/call');
    assert.equal(tools.length, 3, 'Should have 3 tool operations');
    
    const toolNames = tools.map(op => op['x-mcp-tool']);
    assert.ok(toolNames.includes('calculate'), 'Should have calculate tool');
    assert.ok(toolNames.includes('get_weather'), 'Should have get_weather tool');
    assert.ok(toolNames.includes('search'), 'Should have search tool');
  });

  it('preserves tool inputSchema as operation requestBody schema', () => {
    const model = parseMCPManifest(manifest);
    
    const calculateOp = model.operations.find(op => op['x-mcp-tool'] === 'calculate');
    assert.ok(calculateOp, 'calculate tool should exist');
    assert.ok(calculateOp.requestBody, 'Should have requestBody');
    assert.ok(calculateOp.requestBody.content['application/json'], 'Should have JSON content type');
    
    const schema = calculateOp.requestBody.content['application/json'].schema;
    assert.equal(schema.type, 'object', 'Schema should be an object');
    assert.ok(schema.properties.expression, 'Should have expression property');
    assert.ok(schema.required.includes('expression'), 'expression should be required');
  });

  it('creates GET operation for each resource at /resources/{uri}', () => {
    const model = parseMCPManifest(manifest);
    
    const resources = model.operations.filter(op => op.method === 'GET' && op.path.startsWith('/resources/'));
    assert.equal(resources.length, 2, 'Should have 2 resource operations');
    
    const resourceUris = resources.map(op => op['x-mcp-resource']);
    assert.ok(resourceUris.includes('weather://current'), 'Should have weather://current resource');
    assert.ok(resourceUris.includes('weather://forecast'), 'Should have weather://forecast resource');
  });

  it('creates POST operation for each prompt at /prompts/get', () => {
    const model = parseMCPManifest(manifest);
    
    const prompts = model.operations.filter(op => op.method === 'POST' && op.path === '/prompts/get');
    assert.equal(prompts.length, 1, 'Should have 1 prompt operation');
    
    const promptNames = prompts.map(op => op['x-mcp-prompt']);
    assert.ok(promptNames.includes('weather_report'), 'Should have weather_report prompt');
  });

  it('preserves prompt arguments as requestBody schema', () => {
    const model = parseMCPManifest(manifest);
    
    const weatherPrompt = model.operations.find(op => op['x-mcp-prompt'] === 'weather_report');
    assert.ok(weatherPrompt, 'weather_report prompt should exist');
    assert.ok(weatherPrompt.requestBody, 'Should have requestBody');
    
    const schema = weatherPrompt.requestBody.content['application/json'].schema;
    assert.equal(schema.type, 'object', 'Schema should be an object');
    assert.ok(schema.properties.location, 'Should have location property');
    assert.ok(schema.properties.days, 'Should have days property');
    assert.ok(schema.required.includes('location'), 'location should be required');
  });

  it('extracts protocolVersion from manifest', () => {
    const model = parseMCPManifest(manifest);
    assert.equal(model.protocolVersion, '2024-11-05');
  });

  it('extracts capabilities from manifest', () => {
    const model = parseMCPManifest(manifest);
    assert.ok(model.capabilities, 'Should have capabilities');
    assert.ok(model.capabilities.tools, 'Should have tools capability');
    assert.ok(model.capabilities.resources, 'Should have resources capability');
    assert.ok(model.capabilities.prompts, 'Should have prompts capability');
  });

  it('extracts server info from serverInfo', () => {
    const model = parseMCPManifest(manifest);
    assert.ok(model.servers, 'Should have servers');
    assert.equal(model.servers[0].url, 'example-mcp-server');
    assert.equal(model.servers[0].description, 'An example MCP server for testing');
  });

  it('handles missing optional fields with defaults', () => {
    const minimalManifest = {
      tools: [{
        name: 'minimal_tool',
        inputSchema: { type: 'object' }
      }]
    };
    
    const model = parseMCPManifest(minimalManifest);
    assert.equal(model.style, 'mcp');
    assert.equal(model.info.title, 'MCP Server');
    assert.equal(model.info.version, '1.0.0');
    assert.equal(model.info.description, '');
  });

  it('throws error when manifest has no tools, resources, or prompts', () => {
    const emptyManifest = {};
    
    assert.throws(() => {
      parseMCPManifest(emptyManifest);
    }, /must have at least tools, resources, or prompts/);
  });
});