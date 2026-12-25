// US0326: Tests for video tutorial script generation
// Run with: node --test tests/video-script.test.mjs

import assert from 'node:assert/strict';
import { describe, test, before, after } from 'node:test';
import { tmpdir } from 'node:os';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db/database.mjs';
import { createTable as createAgentsTable, updateUsage } from '../src/db/ai-agents.mjs';
import { generateScript } from '../src/ai/video-script.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_PATH = path.join(tmpdir(), `portalforge-video-script-test-${Date.now()}.sqlite`);

// Fake agent adapter for testing
function createFakeAgent(tokensUsed = 100) {
  return {
    id: 'test-agent-1',
    complete: async () => ({
      choices: [{
        message: { content: 'test response' }
      }],
      usage: { total_tokens: tokensUsed }
    }),
    chat: async () => ({
      content: 'test response',
      usage: { total_tokens: tokensUsed }
    })
  };
}

describe('generateScript', () => {
  let db;

  before(async () => {
    // Create test database
    db = openDatabase(TEST_DB_PATH);
    createAgentsTable(db);

    // Insert a test agent with budget
    db.prepare(`
      INSERT INTO ai_agents (id, name, type, base_url, model, context_limit, token_budget, usage)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('test-agent-1', 'Test Agent', 'custom', 'http://localhost:8080', 'test-model', 4096, 10000, 0);
  });

  after(async () => {
    if (db) {
      db.close();
    }
    await rm(TEST_DB_PATH, { force: true });
  });

  test('Script generation for Login task produces 4 steps with narration', async () => {
    const task = 'Login';
    const steps = [
      { description: 'Navigate to the login page', targetSelector: '.login-link', waitMs: 1000 },
      { description: 'Enter your credentials', targetSelector: '#email', waitMs: 500 },
      { description: 'Click the submit button', targetSelector: '#submit-btn', waitMs: 1500 },
      { description: 'Verify login success', targetSelector: '.dashboard', waitMs: 800 }
    ];

    const fakeAgent = createFakeAgent(50);
    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    // Check 4 steps produced
    assert.equal(result.steps.length, 4, 'should have 4 steps');

    // Check each step has narration
    for (const step of result.steps) {
      assert.ok(step.narrationText, 'each step should have narrationText');
    }
  });

  test('Script includes correct targetSelectors from guide steps', async () => {
    const task = 'Login';
    const steps = [
      { description: 'Navigate to login', targetSelector: '.login-link' },
      { description: 'Enter email', targetSelector: '#email' },
      { description: 'Enter password', targetSelector: '#password' },
      { description: 'Submit form', targetSelector: '#submit-btn' }
    ];

    const fakeAgent = createFakeAgent(30);
    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    // Check targetSelectors are preserved
    assert.equal(result.steps[0].targetSelector, '.login-link', 'first step should have correct selector');
    assert.equal(result.steps[1].targetSelector, '#email', 'second step should have correct selector');
    assert.equal(result.steps[2].targetSelector, '#password', 'third step should have correct selector');
    assert.equal(result.steps[3].targetSelector, '#submit-btn', 'fourth step should have correct selector');
  });

  test('Each script step has action, targetSelector, narrationText, waitMs, captionText', async () => {
    const task = 'Login';
    const steps = [
      { description: 'Navigate to login', targetSelector: '.login-link', waitMs: 1000 }
    ];

    const fakeAgent = createFakeAgent(20);
    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    const step = result.steps[0];
    assert.ok(step.action, 'step should have action');
    assert.ok(step.targetSelector, 'step should have targetSelector');
    assert.ok(step.narrationText, 'step should have narrationText');
    assert.ok(typeof step.waitMs === 'number', 'step should have waitMs as number');
    assert.ok(step.captionText, 'step should have captionText');
  });

  test('Tokens used recorded against agent budget', async () => {
    const task = 'Login';
    const steps = [
      { description: 'Login step', targetSelector: '.login-link' }
    ];

    const tokensUsed = 75;
    const fakeAgent = createFakeAgent(tokensUsed);

    // Get initial usage
    const initialRow = db.prepare('SELECT usage FROM ai_agents WHERE id = ?').get('test-agent-1');
    const initialUsage = initialRow.usage;

    await generateScript({ task, steps, agent: fakeAgent, db });

    // Check usage was updated
    const updatedRow = db.prepare('SELECT usage FROM ai_agents WHERE id = ?').get('test-agent-1');
    const updatedUsage = updatedRow.usage;

    assert.equal(updatedUsage, initialUsage + tokensUsed, 'token usage should be incremented');
  });

  test('throws error when task is missing', async () => {
    const steps = [{ description: 'Login step', targetSelector: '.login-link' }];
    const fakeAgent = createFakeAgent();

    await assert.rejects(
      async () => await generateScript({ task: null, steps, agent: fakeAgent, db }),
      /task is required/
    );
  });

  test('throws error when steps is missing', async () => {
    const fakeAgent = createFakeAgent();

    await assert.rejects(
      async () => await generateScript({ task: 'Login', steps: null, agent: fakeAgent, db }),
      /steps is required/
    );
  });

  test('throws error when agent is missing', async () => {
    const steps = [{ description: 'Login step', targetSelector: '.login-link' }];

    await assert.rejects(
      async () => await generateScript({ task: 'Login', steps, agent: null, db }),
      /agent is required/
    );
  });

  test('throws error when agent has no complete or chat method', async () => {
    const steps = [{ description: 'Login step', targetSelector: '.login-link' }];
    const invalidAgent = { id: 'invalid' };

    await assert.rejects(
      async () => await generateScript({ task: 'Login', steps, agent: invalidAgent, db }),
      /Agent must have complete\(\) or chat\(\) method/
    );
  });

  test('handles steps with say property for narration', async () => {
    const task = 'Getting Started';
    const steps = [
      { say: 'Welcome to the tutorial', cap: 'Welcome', targetSelector: '.welcome' }
    ];

    const fakeAgent = createFakeAgent(10);
    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    assert.equal(result.steps[0].narrationText, 'Welcome to the tutorial', 'should use say property for narration');
    assert.equal(result.steps[0].captionText, 'Welcome', 'should use cap property for caption');
  });

  test('handles steps with waitMs property', async () => {
    const task = 'Login';
    const steps = [
      { description: 'Wait for page load', waitMs: 2000 }
    ];

    const fakeAgent = createFakeAgent(10);
    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    assert.equal(result.steps[0].waitMs, 2000, 'should preserve waitMs from step');
  });

  test('generates script for getting-started task', async () => {
    const task = 'Getting Started';
    const steps = [
      { description: 'Navigate to home page', targetSelector: '.home-link', waitMs: 1000 },
      { description: 'Click Portal tool', targetSelector: '.tool-card:has(h2:text-is("Portal"))', waitMs: 1500 },
      { description: 'Click Vid tool', targetSelector: '.tool-card:has(h2:text-is("Vid"))', waitMs: 1500 },
      { description: 'Click Img tool', targetSelector: '.tool-card:has(h2:text-is("Img"))', waitMs: 1500 }
    ];

    const fakeAgent = createFakeAgent(60);
    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    assert.equal(result.steps.length, 4, 'getting-started should have 4 steps');
    assert.equal(result.tokensUsed, 60, 'tokens used should be tracked');
  });

  test('works with agent that has chat method', async () => {
    const task = 'Login';
    const steps = [
      { description: 'Login step', targetSelector: '.login-link' }
    ];

    const fakeAgent = {
      id: 'test-agent-2',
      chat: async () => ({
        content: 'test response',
        usage: { total_tokens: 25 }
      })
    };

    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    assert.ok(result.steps.length > 0, 'should generate steps');
  });

  test('handles empty steps array', async () => {
    const task = 'Empty Task';
    const steps = [];

    const fakeAgent = createFakeAgent(10);
    const result = await generateScript({ task, steps, agent: fakeAgent, db });

    assert.equal(result.steps.length, 0, 'should have 0 steps for empty input');
  });
});