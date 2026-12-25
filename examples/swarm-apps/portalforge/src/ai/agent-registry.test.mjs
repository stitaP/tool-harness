// US0315: Tests for agent registry module

import { test, describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createTable, insert, list, updateUsage } from '../db/ai-agents.mjs';
import { createAgent, listAgentsWithUsage } from './agents.mjs';
import { getAvailableAgents } from './agent-registry.mjs';
import { LocalServerManager } from './local-server.mjs';

// Test database
let testDb;

describe('src/ai/agent-registry.mjs', () => {
  before(() => {
    // Create in-memory database for tests
    testDb = new DatabaseSync(':memory:');
    testDb.exec('PRAGMA foreign_keys = ON');
    createTable(testDb);
    
    // Create test agents
    createAgent({
      name: 'Test NVIDIA Agent',
      type: 'nvidia',
      model: 'nvidia/llama-70b',
      tokenBudget: 100000,
      contextLimit: 8192,
    }, testDb);
    
    createAgent({
      name: 'Test OpenRouter Agent',
      type: 'openrouter',
      model: 'openrouter/qwen-72b',
      tokenBudget: 50000,
      contextLimit: 4096,
    }, testDb);
    
    // Add some usage
    const agents = list(testDb);
    if (agents.length >= 1) {
      updateUsage(testDb, agents[0].id, 25000);
    }
    if (agents.length >= 2) {
      updateUsage(testDb, agents[1].id, 10000);
    }
  });

  after(() => {
    testDb.close();
  });

  describe('getAvailableAgents', () => {
    it('returns local agent only when local server is running', () => {
      // When local server is running, it should be included
      // We need to mock the LocalServerManager to simulate a running server
      const originalGetStatus = LocalServerManager.prototype.getStatus;
      
      // Mock getStatus to return running=true
      LocalServerManager.prototype.getStatus = function() {
        return {
          pid: 12345,
          port: 8080,
          uptime: 60,
          health: 'healthy',
          tokensPerSecond: 50,
          running: true,
        };
      };
      
      try {
        const agents = getAvailableAgents(testDb);
        
        // Should have local agent + 2 API agents = 3
        assert.equal(agents.length, 3, 'Should return 3 agents (1 local + 2 API)');
        
        const localAgents = agents.filter(a => a.type === 'local');
        assert.equal(localAgents.length, 1, 'Should have 1 local agent');
        assert.equal(localAgents[0].id, 'local-server');
        assert.equal(localAgents[0].name, 'Local Server');
        assert.equal(localAgents[0].endpoint, 'http://localhost:8080');
      } finally {
        // Restore original method
        LocalServerManager.prototype.getStatus = originalGetStatus;
      }
    });

    it('returns only API agents when local server is stopped', () => {
      // When local server is not running, only API agents should be returned
      const agents = getAvailableAgents(testDb);
      
      // Should have only API agents (local server is not running by default)
      const localAgents = agents.filter(a => a.type === 'local');
      assert.equal(localAgents.length, 0, 'Should have 0 local agents when stopped');
      
      const apiAgents = agents.filter(a => a.type === 'api');
      assert.equal(apiAgents.length, 2, 'Should have 2 API agents');
    });

    it('returns agents with correct structure', () => {
      const agents = getAvailableAgents(testDb);
      
      // Each agent should have the required fields
      for (const agent of agents) {
        assert.ok(typeof agent.id === 'string', 'id should be string');
        assert.ok(typeof agent.name === 'string', 'name should be string');
        assert.ok(agent.type === 'local' || agent.type === 'api', 'type should be local or api');
        assert.ok(typeof agent.model === 'string', 'model should be string');
        assert.ok(typeof agent.contextLimit === 'number', 'contextLimit should be number');
      }
    });

    it('includes usage information for API agents', () => {
      const agents = getAvailableAgents(testDb);
      const apiAgents = agents.filter(a => a.type === 'api');
      
      // API agents should have usage and tokenBudget
      for (const agent of apiAgents) {
        assert.ok(typeof agent.usage === 'number', 'API agent should have usage');
        assert.ok(typeof agent.usagePercent === 'number', 'API agent should have usagePercent');
        assert.ok(typeof agent.tokenBudget === 'number', 'API agent should have tokenBudget');
      }
    });

    it('includes endpoint information for local agent when running', () => {
      const originalGetStatus = LocalServerManager.prototype.getStatus;
      
      // Mock getStatus to return running=true
      LocalServerManager.prototype.getStatus = function() {
        return {
          pid: 12345,
          port: 9000,
          uptime: 60,
          health: 'healthy',
          tokensPerSecond: 100,
          running: true,
        };
      };
      
      try {
        const agents = getAvailableAgents(testDb);
        const localAgents = agents.filter(a => a.type === 'local');
        
        if (localAgents.length > 0) {
          assert.ok(localAgents[0].endpoint, 'Local agent should have endpoint');
          assert.ok(localAgents[0].endpoint.startsWith('http://'), 'Local endpoint should start with http://');
        }
      } finally {
        LocalServerManager.prototype.getStatus = originalGetStatus;
      }
    });
  });
});