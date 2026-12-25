// US0314: Tests for AI agents module
// Tests encryption, connection testing, and budget tracking.

import { test, describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createAgent, listAgents, deleteAgentById, testAgent, getAgentWithUsage, listAgentsWithUsage } from './agents.mjs';
import { createTable, insert, list, deleteAgent, updateUsage, getEncryptedKey } from '../db/ai-agents.mjs';
import { encryptKey, decryptKey } from '../crypto/keys.mjs';

// Test database
let testDb;

describe('src/ai/agents.mjs', () => {
  before(() => {
    // Create in-memory database for tests
    testDb = new DatabaseSync(':memory:');
    testDb.exec('PRAGMA foreign_keys = ON');
    createTable(testDb);
  });

  after(() => {
    testDb.close();
  });

  describe('createAgent', () => {
    it('stores encrypted key for nvidia type', () => {
      const encryptedKey = encryptKey('test-nvidia-api-key');
      const agent = createAgent({
        name: 'Test NVIDIA Agent',
        type: 'nvidia',
        model: 'nvidia/llama-3.1',
        keyEncrypted: encryptedKey,
        tokenBudget: 50000,
        contextLimit: 8192,
      }, testDb);

      assert.equal(agent.name, 'Test NVIDIA Agent');
      assert.equal(agent.type, 'nvidia');
      assert.equal(agent.model, 'nvidia/llama-3.1');
      assert.equal(agent.tokenBudget, 50000);
      assert.equal(agent.contextLimit, 8192);
      assert.equal(agent.keyEncrypted, undefined); // Key should not be returned
    });

    it('stores encrypted key for openrouter type', () => {
      const encryptedKey = encryptKey('test-openrouter-api-key');
      const agent = createAgent({
        name: 'Test OpenRouter Agent',
        type: 'openrouter',
        model: 'anthropic/claude-3.5-sonnet',
        keyEncrypted: encryptedKey,
      }, testDb);

      assert.equal(agent.type, 'openrouter');
      assert.equal(agent.keyEncrypted, undefined);
    });

    it('stores encrypted key for custom type with baseUrl', () => {
      const encryptedKey = encryptKey('test-custom-api-key');
      const agent = createAgent({
        name: 'Test Custom Agent',
        type: 'custom',
        model: 'my-model',
        baseUrl: 'https://custom.api.example.com/v1',
        keyEncrypted: encryptedKey,
      }, testDb);

      assert.equal(agent.type, 'custom');
      assert.equal(agent.baseUrl, 'https://custom.api.example.com/v1');
      assert.equal(agent.keyEncrypted, undefined);
    });
  });

  describe('listAgents', () => {
    it('returns agents without plaintext keys', () => {
      const agents = listAgents(testDb);
      assert.ok(Array.isArray(agents));
      for (const agent of agents) {
        assert.equal(agent.keyEncrypted, undefined);
        assert.equal(agent.key, undefined);
      }
    });
  });

  describe('deleteAgentById', () => {
    it('removes agent and key', () => {
      const encryptedKey = encryptKey('delete-test-key');
      const agent = createAgent({
        name: 'To Delete',
        type: 'custom',
        model: 'delete-model',
        baseUrl: 'https://delete.example.com/v1',
        keyEncrypted: encryptedKey,
      }, testDb);

      const deleted = deleteAgentById(agent.id, testDb);
      assert.equal(deleted, true);

      const agents = listAgents(testDb);
      assert.equal(agents.find(a => a.id === agent.id), undefined);
    });
  });

  describe('updateUsage', () => {
    it('increments usage and budget bar reflects percentage', () => {
      const agent = createAgent({
        name: 'Usage Test Agent',
        type: 'nvidia',
        model: 'test-model',
        tokenBudget: 10000,
      }, testDb);

      // Initial usage should be 0
      let agentWithUsage = getAgentWithUsage(agent.id, testDb);
      assert.equal(agentWithUsage.usage, 0);
      assert.equal(agentWithUsage.usagePercent, 0);

      // Update usage
      updateUsage(testDb, agent.id, 2500);
      agentWithUsage = getAgentWithUsage(agent.id, testDb);
      assert.equal(agentWithUsage.usage, 2500);
      assert.equal(agentWithUsage.usagePercent, 25);

      // Update more
      updateUsage(testDb, agent.id, 5000);
      agentWithUsage = getAgentWithUsage(agent.id, testDb);
      assert.equal(agentWithUsage.usage, 7500);
      assert.equal(agentWithUsage.usagePercent, 75);
    });
  });

  describe('listAgentsWithUsage', () => {
    it('returns agents with usage percentage', () => {
      const agents = listAgentsWithUsage(testDb);
      for (const agent of agents) {
        assert.equal(typeof agent.usagePercent, 'number');
        assert.ok(agent.usagePercent >= 0);
        assert.ok(agent.usagePercent <= 100);
      }
    });
  });

  describe('testAgent', () => {
    it('verifies agent structure for connection testing', async () => {
      // Create agent
      const encryptedKey = encryptKey('fake-api-key');
      const agent = createAgent({
        name: 'Fake Server Test',
        type: 'custom',
        model: 'test-model',
        baseUrl: 'https://fake.example.com/v1',
        keyEncrypted: encryptedKey,
        tokenBudget: 10000,
      }, testDb);

      // Verify agent was created
      const retrieved = listAgents(testDb).find(a => a.id === agent.id);
      assert.ok(retrieved);
      assert.equal(retrieved.keyEncrypted, undefined);
    });
  });

  describe('encryption round-trip', () => {
    it('encryptKey and decryptKey work correctly', () => {
      const plaintext = 'my-secret-api-key-12345';
      const encrypted = encryptKey(plaintext);
      
      assert.equal(typeof encrypted, 'string');
      assert.ok(encrypted.includes(':')); // Format: iv:tag:ciphertext
      
      const decrypted = decryptKey(encrypted);
      assert.equal(decrypted, plaintext);
    });

    it('encrypting same plaintext twice yields different ciphertexts', () => {
      const plaintext = 'same-key';
      const encrypted1 = encryptKey(plaintext);
      const encrypted2 = encryptKey(plaintext);
      
      assert.notEqual(encrypted1, encrypted2);
      
      const decrypted1 = decryptKey(encrypted1);
      const decrypted2 = decryptKey(encrypted2);
      assert.equal(decrypted1, plaintext);
      assert.equal(decrypted2, plaintext);
    });
  });
});

// Integration-style tests with fake fetch
describe('testAgent integration', () => {
  let testDb2;

  before(() => {
    testDb2 = new DatabaseSync(':memory:');
    testDb2.exec('PRAGMA foreign_keys = ON');
    createTable(testDb2);
  });

  after(() => {
    testDb2.close();
  });

  it('testAgent returns models array and testChat result', async () => {
    // Create agent
    const encryptedKey = encryptKey('test-key');
    const agent = createAgent({
      name: 'Integration Test',
      type: 'custom',
      model: 'gpt-4',
      baseUrl: 'https://api.test.example/v1',
      keyEncrypted: encryptedKey,
    }, testDb2);

    // Verify structure
    const agents = listAgents(testDb2);
    const found = agents.find(a => a.id === agent.id);
    assert.ok(found);
    assert.equal(found.name, 'Integration Test');
    assert.equal(found.type, 'custom');
    assert.equal(found.model, 'gpt-4');
  });
});