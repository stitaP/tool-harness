// US0315: Agent registry module for unified agent listing
// Combines local server status with API agents

import { getServerInstance } from './local-server.mjs';
import { listAgentsWithUsage } from './agents.mjs';
import { getDb } from '../db/database.mjs';

/**
 * Get all available agents (local + API).
 * @param {import('node:sqlite').DatabaseSync} [db] - Optional database instance for testing
 * @returns {Array<{id, name, type: 'local'|'api', model, contextLimit, tokenBudget, usage, endpoint}>}
 */
export function getAvailableAgents(db = getDb()) {
  const agents = [];
  
  // Check local server status
  const localStatus = getServerInstance().getStatus();
  
  if (localStatus.running && localStatus.health === 'healthy') {
    // Add local agent
    agents.push({
      id: 'local-server',
      name: 'Local Server',
      type: 'local',
      model: localStatus.modelId || 'llama.cpp',
      contextLimit: localStatus.contextSize || 4096,
      tokenBudget: null,
      usage: null,
      endpoint: `http://localhost:${localStatus.port}`,
      health: localStatus.health,
      tokensPerSecond: localStatus.tokensPerSecond,
    });
  }
  
  // Add API agents with usage
  const apiAgents = listAgentsWithUsage(db);
  for (const agent of apiAgents) {
    agents.push({
      id: agent.id,
      name: agent.name,
      type: 'api',
      model: agent.model,
      contextLimit: agent.contextLimit,
      tokenBudget: agent.tokenBudget,
      usage: agent.usage,
      endpoint: agent.baseUrl,
      usagePercent: agent.usagePercent,
    });
  }
  
  return agents;
}

export default { getAvailableAgents };