// US0314: AI agents module for NVIDIA, OpenRouter, and custom OpenAI-compatible endpoints.
// Handles agent creation, testing, and model listing.
// NO REUSE: The GridSight load-table module (US00112) is for database connections in a different context
// and does not apply to AI agent configuration with encrypted key storage.

import { randomUUID } from 'node:crypto';
import { getDb } from '../db/database.mjs';
import {
  createTable,
  insert,
  list,
  deleteAgent,
  getEncryptedKey,
  updateKey,
  updateUsage,
} from '../db/ai-agents.mjs';
import { decryptKey } from '../crypto/keys.mjs';

// Default base URLs for providers
const DEFAULT_BASE_URLS = {
  nvidia: 'https://integrate.api.nvidia.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

/**
 * Create a new AI agent.
 * @param {Object} options - Agent configuration
 * @param {string} options.name - Agent name
 * @param {string} options.type - 'nvidia', 'openrouter', or 'custom'
 * @param {string} options.model - Model name/ID
 * @param {string} [options.baseUrl] - Required for 'custom' type
 * @param {string} options.keyEncrypted - Encrypted API key
 * @param {number} [options.contextLimit] - Context window size
 * @param {number} [options.tokenBudget] - Monthly token budget
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance
 * @returns {Object} Created agent (without key)
 */
export function createAgent(options, db = getDb()) {
  // Ensure table exists
  createTable(db);

  const id = `agent-${randomUUID().slice(0, 8)}`;
  const baseUrl = options.baseUrl || DEFAULT_BASE_URLS[options.type];

  const agent = {
    id,
    name: options.name,
    type: options.type,
    baseUrl,
    model: options.model,
    contextLimit: options.contextLimit || 4096,
    tokenBudget: options.tokenBudget || 100000,
    keyEncrypted: options.keyEncrypted,
  };

  return insert(db, agent);
}

/**
 * List all agents (keys are never returned).
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {Array}
 */
export function listAgents(db = getDb()) {
  createTable(db);
  return list(db);
}

/**
 * Delete an agent by ID.
 * @param {string} id - Agent ID
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {boolean} True if deleted
 */
export function deleteAgentById(id, db = getDb()) {
  return deleteAgent(db, id);
}

/**
 * Test connection to an agent's provider.
 * Calls /models endpoint and sends a test chat message.
 * @param {string} id - Agent ID
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {Promise<{models: Array, testChat: string}>}
 */
export async function testAgent(id, db = getDb()) {
  const agent = get(db, id);
  if (!agent) {
    throw new Error('Agent not found');
  }

  const keyEncrypted = getEncryptedKey(db, id);
  if (!keyEncrypted) {
    throw new Error('Agent has no API key');
  }

  const apiKey = decryptKey(keyEncrypted);
  const baseUrl = agent.baseUrl;

  // Fetch models from provider
  const models = await fetchModels(baseUrl, apiKey);

  // Send test chat message
  const testChat = await sendTestChat(baseUrl, apiKey, agent.model);

  return { models, testChat };
}

/**
 * Fetch models from a provider's /models endpoint.
 * Supports NVIDIA, OpenRouter, and OpenAI-compatible endpoints.
 */
async function fetchModels(baseUrl, apiKey) {
  const url = new URL('/models', baseUrl);
  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch models: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();
  // Handle different response formats
  if (Array.isArray(data)) {
    return data.map(m => m.id || m.name || m);
  }
  if (data.data && Array.isArray(data.data)) {
    return data.data.map(m => m.id || m.name || m);
  }
  return [];
}

/**
 * Send a test chat message to verify the model works.
 */
async function sendTestChat(baseUrl, apiKey, model) {
  const url = new URL('/chat/completions', baseUrl);
  const response = await fetch(url.toString(), {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 5,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Test chat failed: ${response.status} ${response.statusText} - ${errText}`);
  }

  return 'ok';
}

/**
 * Get agent with usage percentage for budget display.
 * @param {string} id - Agent ID
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {Object|null}
 */
export function getAgentWithUsage(id, db = getDb()) {
  const agent = get(db, id);
  if (!agent) return null;

  const usagePercent = agent.tokenBudget > 0
    ? Math.min(100, Math.round((agent.usage / agent.tokenBudget) * 100))
    : 0;

  return {
    ...agent,
    usagePercent,
  };
}

/**
 * List agents with usage information.
 * @param {import('node:sqlite').DatabaseSync} [db]
 * @returns {Array}
 */
export function listAgentsWithUsage(db = getDb()) {
  const agents = list(db);
  return agents.map(agent => {
    const usagePercent = agent.tokenBudget > 0
      ? Math.min(100, Math.round((agent.usage / agent.tokenBudget) * 100))
      : 0;
    return { ...agent, usagePercent };
  });
}

// Helper to get agent without key (for internal use)
function get(db, id) {
  const row = db.prepare('SELECT * FROM ai_agents WHERE id = ?').get(id);
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    baseUrl: row.base_url,
    model: row.model,
    contextLimit: row.context_limit,
    tokenBudget: row.token_budget,
    usage: row.usage,
    createdAt: row.created_at,
  };
}

export default {
  createAgent,
  listAgents,
  deleteAgentById,
  testAgent,
  getAgentWithUsage,
  listAgentsWithUsage,
};