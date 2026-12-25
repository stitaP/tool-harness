// US0275: MCP Manifest import parser
// Converts MCP server manifest (tools/list, resources/list, prompts/list JSON) to normalized API model

import { createApiModel, addOperation, addType } from '../api-model.mjs';

/**
 * Parse an MCP server manifest JSON into a normalized API model.
 * @param {Object} json - The MCP manifest as a parsed JSON object
 * @returns {Object} ApiModel with style 'mcp', operations, types, auth, servers, capabilities, protocolVersion
 * @throws {Error} If the manifest is invalid or missing required fields
 */
export function parseMCPManifest(json) {
  // Validate required arrays exist
  if (!json.tools && !json.resources && !json.prompts) {
    throw new Error('MCP manifest must have at least tools, resources, or prompts');
  }

  // Create base model
  const model = createApiModel('mcp', {
    title: json.serverInfo?.name || 'MCP Server',
    version: json.serverInfo?.version || '1.0.0',
    description: json.serverInfo?.description || '',
  });

  // Extract servers from serverInfo if available
  if (json.serverInfo?.name) {
    model.servers = [{
      url: json.serverInfo.name,
      description: json.serverInfo.description || '',
    }];
  }

  // Extract capabilities
  if (json.capabilities) {
    model.capabilities = json.capabilities;
  }

  // Extract protocol version
  if (json.protocolVersion) {
    model.protocolVersion = json.protocolVersion;
  }

  // Extract auth info if present
  if (json.auth) {
    model.auth = json.auth;
  }

  // Process tools -> POST /tools/call
  const tools = Array.isArray(json.tools) ? json.tools : [];
  for (const tool of tools) {
    const operation = {
      id: tool.name,
      method: 'POST',
      path: '/tools/call',
      summary: tool.description || '',
      description: tool.description || '',
      requestBody: {
        content: {
          'application/json': {
            schema: tool.inputSchema || { type: 'object' },
          },
        },
      },
      responses: [
        {
          statusCode: 200,
          description: 'Successful tool call',
        },
      ],
      'x-mcp-tool': tool.name,
    };
    model.operations = addOperation(model, operation).operations;
  }

  // Process resources -> GET /resources/{uri}
  const resources = Array.isArray(json.resources) ? json.resources : [];
  for (const resource of resources) {
    const operation = {
      id: `resource_${resource.uri.replace(/[^a-zA-Z0-9]/g, '_')}`,
      method: 'GET',
      path: `/resources/${resource.uri}`,
      summary: resource.name || '',
      description: resource.description || '',
      'x-mcp-resource': resource.uri,
    };
    model.operations = addOperation(model, operation).operations;
  }

  // Process prompts -> POST /prompts/get
  const prompts = Array.isArray(json.prompts) ? json.prompts : [];
  for (const prompt of prompts) {
    const operation = {
      id: prompt.name,
      method: 'POST',
      path: '/prompts/get',
      summary: prompt.description || '',
      description: prompt.description || '',
      requestBody: prompt.arguments ? {
        content: {
          'application/json': {
            schema: prompt.arguments,
          },
        },
      } : undefined,
      responses: [
        {
          statusCode: 200,
          description: 'Successful prompt retrieval',
        },
      ],
      'x-mcp-prompt': prompt.name,
    };
    model.operations = addOperation(model, operation).operations;
  }

  return model;
}