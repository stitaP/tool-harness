// US0323: Tests for application overview generation from exploration report
// Run with: node --test tests/overview.test.mjs

import assert from 'node:assert/strict';
import { describe, test, before, after } from 'node:test';
import { tmpdir } from 'node:os';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../src/db/database.mjs';
import { createTable as createAgentsTable, updateUsage } from '../src/db/ai-agents.mjs';
import { generateOverview } from '../src/ai/overview.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_PATH = path.join(tmpdir(), `portalforge-overview-test-${Date.now()}.sqlite`);

// Fake agent adapter for testing
function createFakeAgent(responseMarkdown, tokensUsed = 100) {
  return {
    id: 'test-agent-1',
    complete: async () => ({
      choices: [{
        message: { content: responseMarkdown }
      }],
      usage: { total_tokens: tokensUsed }
    }),
    chat: async () => ({
      content: responseMarkdown,
      usage: { total_tokens: tokensUsed }
    })
  };
}

// Sample exploration report
function createSampleReport(visitedUrls = []) {
  return {
    visitedUrls,
    networkCalls: [
      { method: 'GET', url: 'https://example.com/api/products', status: 200 },
      { method: 'POST', url: 'https://example.com/api/cart', status: 201 }
    ],
    consoleErrors: [],
    failedRequests: []
  };
}

describe('generateOverview', () => {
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

  test('returns overview with all required sections', async () => {
    const report = createSampleReport([
      'https://example.com',
      'https://example.com/products',
      'https://example.com/cart'
    ]);

    const fakeAgent = createFakeAgent(`
## Application Type
This is an e-commerce shopping application [source: https://example.com]

## Target Audience
Online shoppers and retail businesses [source: https://example.com/products]

## Main Features
- Product catalog with search and filtering
- Shopping cart with checkout
- User account management

## Main Screens
- Home page (https://example.com)
- Product listing (https://example.com/products)
- Shopping cart (https://example.com/cart)

## Primary User Tasks
1. Browse and search products
2. Add items to shopping cart
3. Proceed to checkout
4. Manage user account
`);

    const result = await generateOverview({ report, agent: fakeAgent, db });

    assert.ok(result.overviewMarkdown, 'should return overviewMarkdown');
    assert.ok(result.citations, 'should return citations');
    assert.ok(Array.isArray(result.citations), 'citations should be an array');
    
    // Check all required sections exist
    assert.ok(result.overviewMarkdown.includes('## Application Type'), 'should have Application Type section');
    assert.ok(result.overviewMarkdown.includes('## Target Audience'), 'should have Target Audience section');
    assert.ok(result.overviewMarkdown.includes('## Main Features'), 'should have Main Features section');
    assert.ok(result.overviewMarkdown.includes('## Main Screens'), 'should have Main Screens section');
    assert.ok(result.overviewMarkdown.includes('## Primary User Tasks'), 'should have Primary User Tasks section');
  });

  test('validates citations exist in report visitedUrls', async () => {
    const report = createSampleReport([
      'https://example.com',
      'https://example.com/products'
    ]);

    const fakeAgent = createFakeAgent(`
## Application Type
E-commerce app [source: https://example.com]

## Target Audience
Shoppers [source: https://example.com/products]

## Main Features
- Product browsing

## Main Screens
- Home (https://example.com)

## Primary User Tasks
1. Browse products
`);

    const result = await generateOverview({ report, agent: fakeAgent, db });

    assert.ok(result.citations.length > 0, 'should have citations');
    for (const citation of result.citations) {
      assert.ok(report.visitedUrls.includes(citation), `citation ${citation} should be in visitedUrls`);
    }
  });

  test('throws error for invalid citation', async () => {
    const report = createSampleReport([
      'https://example.com',
      'https://example.com/products'
    ]);

    const fakeAgent = createFakeAgent(`
## Application Type
E-commerce app [source: https://example.com]

## Target Audience
Shoppers [source: https://invalid-url.com]

## Main Features
- Product browsing

## Main Screens
- Home (https://example.com)

## Primary User Tasks
1. Browse products
`);

    await assert.rejects(
      async () => await generateOverview({ report, agent: fakeAgent, db }),
      /Invalid citations found/
    );
  });

  test('validates overview length under 2000 words', async () => {
    const report = createSampleReport(['https://example.com']);

    // Create a very long markdown (over 2000 words)
    const longContent = 'word '.repeat(2100);
    const fakeAgent = createFakeAgent(`
## Application Type
${longContent}

## Target Audience
Users

## Main Features
- Feature 1

## Main Screens
- Home (https://example.com)

## Primary User Tasks
1. Task 1
`);

    await assert.rejects(
      async () => await generateOverview({ report, agent: fakeAgent, db }),
      /Overview exceeds 2000 words/
    );
  });

  test('records token usage against agent budget', async () => {
    const report = createSampleReport(['https://example.com']);
    const tokensUsed = 150;

    const fakeAgent = createFakeAgent(`
## Application Type
E-commerce app [source: https://example.com]

## Target Audience
Shoppers

## Main Features
- Product browsing

## Main Screens
- Home (https://example.com)

## Primary User Tasks
1. Browse products
`, tokensUsed);

    // Get initial usage
    const initialRow = db.prepare('SELECT usage FROM ai_agents WHERE id = ?').get('test-agent-1');
    const initialUsage = initialRow.usage;

    await generateOverview({ report, agent: fakeAgent, db });

    // Check usage was updated
    const updatedRow = db.prepare('SELECT usage FROM ai_agents WHERE id = ?').get('test-agent-1');
    const updatedUsage = updatedRow.usage;

    assert.equal(updatedUsage, initialUsage + tokensUsed, 'token usage should be incremented');
  });

  test('works with agent that has chat method', async () => {
    const report = createSampleReport(['https://example.com']);

    const fakeAgent = {
      id: 'test-agent-2',
      chat: async () => ({
        content: `
## Application Type
E-commerce app [source: https://example.com]

## Target Audience
Shoppers

## Main Features
- Product browsing

## Main Screens
- Home (https://example.com)

## Primary User Tasks
1. Browse products
`,
        usage: { total_tokens: 50 }
      })
    };

    const result = await generateOverview({ report, agent: fakeAgent, db });

    assert.ok(result.overviewMarkdown, 'should return overviewMarkdown');
  });

  test('works with local/API agent compatibility', async () => {
    const report = createSampleReport(['https://example.com']);

    // Test with OpenAI-compatible complete() method
    const openaiAgent = createFakeAgent(`
## Application Type
SaaS dashboard [source: https://example.com]

## Target Audience
Business users

## Main Features
- Analytics dashboard
- User management

## Main Screens
- Dashboard (https://example.com)

## Primary User Tasks
1. View analytics
2. Manage users
`);

    const result = await generateOverview({ report, agent: openaiAgent, db });
    assert.ok(result.overviewMarkdown.includes('SaaS dashboard'), 'should work with OpenAI-compatible agent');
  });

  test('throws error when report is missing', async () => {
    const fakeAgent = createFakeAgent('test');

    await assert.rejects(
      async () => await generateOverview({ report: null, agent: fakeAgent, db }),
      /report is required/
    );
  });

  test('throws error when agent is missing', async () => {
    const report = createSampleReport(['https://example.com']);

    await assert.rejects(
      async () => await generateOverview({ report, agent: null, db }),
      /agent is required/
    );
  });

  test('throws error when agent has no complete or chat method', async () => {
    const report = createSampleReport(['https://example.com']);
    const invalidAgent = { id: 'invalid' };

    await assert.rejects(
      async () => await generateOverview({ report, agent: invalidAgent, db }),
      /Agent must have complete\(\) or chat\(\) method/
    );
  });

  test('strips optional code fences from response', async () => {
    const report = createSampleReport(['https://example.com']);

    const fakeAgent = createFakeAgent(`
\`\`\`markdown
## Application Type
E-commerce app [source: https://example.com]

## Target Audience
Shoppers

## Main Features
- Product browsing

## Main Screens
- Home (https://example.com)

## Primary User Tasks
1. Browse products
\`\`\`
`);

    const result = await generateOverview({ report, agent: fakeAgent, db });

    assert.ok(!result.overviewMarkdown.includes('\`\`\`'), 'should not contain code fences');
  });

  test('extracts citations correctly from markdown', async () => {
    const report = createSampleReport([
      'https://example.com',
      'https://example.com/products',
      'https://example.com/cart'
    ]);

    const fakeAgent = createFakeAgent(`
## Application Type
E-commerce app [source: https://example.com]

## Target Audience
Shoppers [source: https://example.com/products]

## Main Features
- Shopping cart [source: https://example.com/cart]

## Main Screens
- Home (https://example.com)

## Primary User Tasks
1. Browse products
`);

    const result = await generateOverview({ report, agent: fakeAgent, db });

    assert.equal(result.citations.length, 3, 'should extract 3 citations');
    assert.ok(result.citations.includes('https://example.com'), 'should include first URL');
    assert.ok(result.citations.includes('https://example.com/products'), 'should include second URL');
    assert.ok(result.citations.includes('https://example.com/cart'), 'should include third URL');
  });
});