// US0325: Tests for user guide markdown assembly from steps
// Run with: node --test tests/guide.test.mjs

import assert from 'node:assert/strict';
import { describe, test, before, after } from 'node:test';
import { tmpdir } from 'node:os';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db/database.mjs';
import { createTable as createAgentsTable, updateUsage } from '../src/db/ai-agents.mjs';
import { buildGuide } from '../src/ai/guide.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_PATH = path.join(tmpdir(), `portalforge-guide-test-${Date.now()}.sqlite`);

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

describe('buildGuide', () => {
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

  test('Task Login with 3 steps produces markdown with 3 numbered steps and image refs', async () => {
    const tasks = ['Login'];
    const stepsByTask = {
      Login: [
        {
          description: 'Navigate to the login page',
          screenshotUrl: 'media:img:abc123',
          expectedOutcome: 'The login form is displayed'
        },
        {
          description: 'Enter your credentials',
          screenshotUrl: 'media:img:def456',
          expectedOutcome: 'Credentials are accepted'
        },
        {
          description: 'Click the submit button',
          screenshotUrl: 'media:img:ghi789',
          expectedOutcome: 'User is logged in and redirected to dashboard'
        }
      ]
    };

    const fakeAgent = createFakeAgent(50);
    const result = await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    // Check markdown contains 3 steps
    const stepCount = (result.markdown.match(/## Step \d+/g) || []).length;
    assert.equal(stepCount, 3, 'should have 3 numbered steps');

    // Check image references are present
    assert.ok(result.markdown.includes('media:img:abc123'), 'should include first screenshot');
    assert.ok(result.markdown.includes('media:img:def456'), 'should include second screenshot');
    assert.ok(result.markdown.includes('media:img:ghi789'), 'should include third screenshot');
  });

  test('Output markdown matches E4-S4 format: ## Step N with image ref', async () => {
    const tasks = ['Login'];
    const stepsByTask = {
      Login: [
        {
          description: 'Navigate to the login page',
          screenshotUrl: 'media:img:login-form',
          expectedOutcome: 'The login form is displayed'
        }
      ]
    };

    const fakeAgent = createFakeAgent(30);
    const result = await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    // Check E4-S4 format: # TaskName, then ## Step 1, description, image
    const lines = result.markdown.split('\n');
    assert.ok(lines[0].includes('# Login'), 'first line should be # Login');
    assert.ok(lines.some(l => l.includes('## Step 1')), 'should have ## Step 1');
    assert.ok(lines.some(l => l.includes('![Navigate to the login page](media:img:login-form)')), 
      'should have image in E4-S4 format');
  });

  test('Guide pages tagged with ai-generated and guide', async () => {
    const tasks = ['Login', 'Logout'];
    const stepsByTask = {
      Login: [{ description: 'Login step', screenshotUrl: 'media:img:login' }],
      Logout: [{ description: 'Logout step', screenshotUrl: 'media:img:logout' }]
    };

    const fakeAgent = createFakeAgent(40);
    const result = await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    assert.ok(Array.isArray(result.tags), 'tags should be an array');
    assert.ok(result.tags.includes('ai-generated'), 'tags should include ai-generated');
    assert.ok(result.tags.includes('guide'), 'tags should include guide');
  });

  test('Tokens used recorded against agent budget', async () => {
    const tasks = ['Login'];
    const stepsByTask = {
      Login: [{ description: 'Login step', screenshotUrl: 'media:img:login' }]
    };

    const tokensUsed = 75;
    const fakeAgent = createFakeAgent(tokensUsed);

    // Get initial usage
    const initialRow = db.prepare('SELECT usage FROM ai_agents WHERE id = ?').get('test-agent-1');
    const initialUsage = initialRow.usage;

    await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    // Check usage was updated
    const updatedRow = db.prepare('SELECT usage FROM ai_agents WHERE id = ?').get('test-agent-1');
    const updatedUsage = updatedRow.usage;

    assert.equal(updatedUsage, initialUsage + tokensUsed, 'token usage should be incremented');
  });

  test('throws error when tasks is missing', async () => {
    const stepsByTask = { Login: [] };
    const fakeAgent = createFakeAgent();

    await assert.rejects(
      async () => await buildGuide({ tasks: null, stepsByTask, agent: fakeAgent, db }),
      /tasks is required/
    );
  });

  test('throws error when stepsByTask is missing', async () => {
    const tasks = ['Login'];
    const fakeAgent = createFakeAgent();

    await assert.rejects(
      async () => await buildGuide({ tasks, stepsByTask: null, agent: fakeAgent, db }),
      /stepsByTask is required/
    );
  });

  test('throws error when agent is missing', async () => {
    const tasks = ['Login'];
    const stepsByTask = { Login: [] };

    await assert.rejects(
      async () => await buildGuide({ tasks, stepsByTask, agent: null, db }),
      /agent is required/
    );
  });

  test('throws error when agent has no complete or chat method', async () => {
    const tasks = ['Login'];
    const stepsByTask = { Login: [] };
    const invalidAgent = { id: 'invalid' };

    await assert.rejects(
      async () => await buildGuide({ tasks, stepsByTask, agent: invalidAgent, db }),
      /Agent must have complete\(\) or chat\(\) method/
    );
  });

  test('handles task with no steps', async () => {
    const tasks = ['EmptyTask'];
    const stepsByTask = { EmptyTask: [] };

    const fakeAgent = createFakeAgent(10);
    const result = await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    assert.ok(result.markdown.includes('# EmptyTask'), 'should include task title');
    assert.equal(result.markdown.split('## Step').length, 1, 'should have no steps');
  });

  test('handles task not in stepsByTask', async () => {
    const tasks = ['MissingTask'];
    const stepsByTask = { OtherTask: [{ description: 'Other step' }] };

    const fakeAgent = createFakeAgent(10);
    const result = await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    assert.ok(result.markdown.includes('# MissingTask'), 'should include task title');
    assert.equal(result.markdown.split('## Step').length, 1, 'should have no steps for missing task');
  });

  test('works with agent that has chat method', async () => {
    const tasks = ['Login'];
    const stepsByTask = {
      Login: [{ description: 'Login step', screenshotUrl: 'media:img:login' }]
    };

    const fakeAgent = {
      id: 'test-agent-2',
      chat: async () => ({
        content: 'test response',
        usage: { total_tokens: 25 }
      })
    };

    const result = await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    assert.ok(result.markdown.includes('# Login'), 'should include task title');
  });

  test('handles multiple tasks', async () => {
    const tasks = ['Login', 'Search', 'Checkout'];
    const stepsByTask = {
      Login: [{ description: 'Login step', screenshotUrl: 'media:img:login' }],
      Search: [{ description: 'Search step', screenshotUrl: 'media:img:search' }],
      Checkout: [{ description: 'Checkout step', screenshotUrl: 'media:img:checkout' }]
    };

    const fakeAgent = createFakeAgent(100);
    const result = await buildGuide({ tasks, stepsByTask, agent: fakeAgent, db });

    assert.ok(result.markdown.includes('# Login'), 'should include Login task');
    assert.ok(result.markdown.includes('# Search'), 'should include Search task');
    assert.ok(result.markdown.includes('# Checkout'), 'should include Checkout task');
  });
});