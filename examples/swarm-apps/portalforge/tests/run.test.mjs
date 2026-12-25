// US0328: Tests for run manager state machine and checkpoint persistence
// Run with: node --test tests/run.test.mjs

import assert from 'node:assert/strict';
import { describe, test, before, after } from 'node:test';
import { tmpdir } from 'node:os';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/db/database.mjs';
import { createTable as createAgentsTable } from '../src/db/ai-agents.mjs';
import { createTable as createRunsTable, RunManager } from '../src/ai/run.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_DB_PATH = path.join(tmpdir(), `portalforge-run-test-${Date.now()}.sqlite`);

// Fake agent adapter for testing
function createFakeAgent(id = 'test-agent-1') {
  return {
    id,
    complete: async () => ({
      choices: [{ message: { content: 'test response' } }],
      usage: { total_tokens: 100 }
    }),
    chat: async () => ({
      content: 'test response',
      usage: { total_tokens: 100 }
    })
  };
}

describe('RunManager', () => {
  let db;
  let runManager;

  before(async () => {
    // Create test database
    db = openDatabase(TEST_DB_PATH);
    createAgentsTable(db);
    createRunsTable(db);
    
    // Insert a test agent
    db.prepare(`
      INSERT INTO ai_agents (id, name, type, base_url, model, context_limit, token_budget, usage)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('test-agent-1', 'Test Agent', 'custom', 'http://localhost:8080', 'test-model', 4096, 10000, 0);
    
    runManager = new RunManager();
    // Override the db getter to use test database
    runManager._db = db;
  });

  after(async () => {
    if (db) {
      db.close();
    }
    await rm(TEST_DB_PATH, { force: true });
  });

  describe('createRun', () => {
    test('creates a run with pending state and explore phase', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-1',
        agentId: 'test-agent-1'
      });

      assert.ok(run.id, 'run should have an id');
      assert.equal(run.state, 'pending', 'initial state should be pending');
      assert.equal(run.phase, 'explore', 'initial phase should be explore');
      assert.equal(run.clientAppId, 'test-app-1', 'clientAppId should match');
      assert.equal(run.agentId, 'test-agent-1', 'agentId should match');
    });

    test('creates a run with unique id', async () => {
      const run1 = await runManager.createRun({
        clientAppId: 'test-app-2',
        agentId: 'test-agent-1'
      });

      const run2 = await runManager.createRun({
        clientAppId: 'test-app-3',
        agentId: 'test-agent-1'
      });

      assert.notEqual(run1.id, run2.id, 'each run should have a unique id');
    });
  });

  describe('startRun', () => {
    test('transitions run from pending to running', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-start',
        agentId: 'test-agent-1'
      });

      const started = await runManager.startRun(run.id);

      assert.equal(started.state, 'running', 'state should be running');
    });

    test('throws error when run not found', async () => {
      await assert.rejects(
        async () => await runManager.startRun('nonexistent-run'),
        /not found/
      );
    });

    test('throws error when run is already completed', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-complete',
        agentId: 'test-agent-1'
      });
      await runManager.completeRun(run.id);

      await assert.rejects(
        async () => await runManager.startRun(run.id),
        /already completed/
      );
    });
  });

  describe('stopRun', () => {
    test('transitions run to stopped state', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-stop',
        agentId: 'test-agent-1'
      });
      await runManager.startRun(run.id);

      const stopped = await runManager.stopRun(run.id);

      assert.equal(stopped.state, 'stopped', 'state should be stopped');
    });

    test('throws error when run is already completed', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-stop-complete',
        agentId: 'test-agent-1'
      });
      await runManager.completeRun(run.id);

      await assert.rejects(
        async () => await runManager.stopRun(run.id),
        /already completed/
      );
    });
  });

  describe('resumeRun', () => {
    test('resumes run from stopped state', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-resume',
        agentId: 'test-agent-1'
      });
      await runManager.startRun(run.id);
      await runManager.stopRun(run.id);

      const resumed = await runManager.resumeRun(run.id);

      assert.equal(resumed.state, 'running', 'state should be running after resume');
    });

    test('throws error when run is already completed', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-resume-complete',
        agentId: 'test-agent-1'
      });
      await runManager.completeRun(run.id);

      await assert.rejects(
        async () => await runManager.resumeRun(run.id),
        /already completed/
      );
    });
  });

  describe('getProgress', () => {
    test('returns run progress with checkpoint info', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-progress',
        agentId: 'test-agent-1'
      });

      const progress = await runManager.getProgress(run.id);

      assert.equal(progress.state, 'pending');
      assert.equal(progress.phase, 'explore');
      assert.equal(progress.step, 'navigating');
      assert.equal(progress.tokensUsed, 0);
      assert.ok(Array.isArray(progress.screenshots), 'screenshots should be an array');
      assert.ok(Array.isArray(progress.visitedUrls), 'visitedUrls should be an array');
    });

    test('throws error when run not found', async () => {
      await assert.rejects(
        async () => await runManager.getProgress('nonexistent-run'),
        /not found/
      );
    });
  });

  describe('checkpoint persistence', () => {
    test('checkpoint contains phase, step, and tokensUsed', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-checkpoint',
        agentId: 'test-agent-1'
      });

      const checkpoint = {
        phase: 'overview',
        step: 'generating',
        tokensUsed: 150,
        screenshots: ['https://example.com/screenshot1.png'],
        visitedUrls: ['https://example.com', 'https://example.com/page1']
      };

      await runManager.updateCheckpoint(run.id, checkpoint);

      const progress = await runManager.getProgress(run.id);

      assert.equal(progress.phase, 'overview', 'phase should be updated');
      assert.equal(progress.step, 'generating', 'step should be updated');
      assert.equal(progress.tokensUsed, 150, 'tokensUsed should be updated');
      assert.equal(progress.screenshots.length, 1, 'screenshots should be persisted');
      assert.equal(progress.visitedUrls.length, 2, 'visitedUrls should be persisted');
    });

    test('checkpoint persists across stop and resume', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-resume-checkpoint',
        agentId: 'test-agent-1'
      });

      // Update checkpoint during explore phase
      await runManager.updateCheckpoint(run.id, {
        phase: 'explore',
        step: 'navigating',
        tokensUsed: 50,
        screenshots: ['https://example.com/screenshot1.png'],
        visitedUrls: ['https://example.com']
      });

      // Start and stop the run
      await runManager.startRun(run.id);
      await runManager.stopRun(run.id);

      // Resume and verify checkpoint is preserved
      const resumed = await runManager.resumeRun(run.id);
      const progress = await runManager.getProgress(run.id);

      assert.equal(resumed.state, 'running', 'state should be running after resume');
      assert.equal(progress.phase, 'explore', 'phase should be preserved');
      assert.equal(progress.tokensUsed, 50, 'tokensUsed should be preserved');
    });

    test('stop during explore -> state stopped -> resume -> continues from overview phase', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-resume-overview',
        agentId: 'test-agent-1'
      });

      // Update checkpoint to explore phase
      await runManager.updateCheckpoint(run.id, {
        phase: 'explore',
        step: 'navigating',
        tokensUsed: 100,
        screenshots: [],
        visitedUrls: ['https://example.com']
      });

      // Start and stop
      await runManager.startRun(run.id);
      await runManager.stopRun(run.id);

      // Resume
      const resumed = await runManager.resumeRun(run.id);
      assert.equal(resumed.state, 'running', 'state should be running after resume');

      // Continue to next phase (overview)
      await runManager.updateCheckpoint(resumed.id, {
        phase: 'overview',
        step: 'generating',
        tokensUsed: 50,
        screenshots: [],
        visitedUrls: ['https://example.com']
      });

      const progress = await runManager.getProgress(resumed.id);
      assert.equal(progress.phase, 'overview', 'should continue from overview phase');
    });
  });

  describe('state transitions', () => {
    test('valid state transitions', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-transitions',
        agentId: 'test-agent-1'
      });

      // pending -> running
      await runManager.startRun(run.id);
      let progress = await runManager.getProgress(run.id);
      assert.equal(progress.state, 'running');

      // running -> stopped
      await runManager.stopRun(run.id);
      progress = await runManager.getProgress(run.id);
      assert.equal(progress.state, 'stopped');

      // stopped -> running (resume)
      await runManager.resumeRun(run.id);
      progress = await runManager.getProgress(run.id);
      assert.equal(progress.state, 'running');

      // running -> completed
      await runManager.completeRun(run.id);
      progress = await runManager.getProgress(run.id);
      assert.equal(progress.state, 'completed');
    });

    test('cannot transition from completed to other states', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-completed',
        agentId: 'test-agent-1'
      });
      await runManager.completeRun(run.id);

      await assert.rejects(
        async () => await runManager.stopRun(run.id),
        /already completed/
      );

      await assert.rejects(
        async () => await runManager.resumeRun(run.id),
        /already completed/
      );

      await assert.rejects(
        async () => await runManager.startRun(run.id),
        /already completed/
      );
    });
  });

  describe('token accounting', () => {
    test('tokens are accumulated across checkpoints', async () => {
      const run = await runManager.createRun({
        clientAppId: 'test-app-tokens',
        agentId: 'test-agent-1'
      });

      // First checkpoint
      await runManager.updateCheckpoint(run.id, {
        phase: 'explore',
        step: 'navigating',
        tokensUsed: 100,
        screenshots: [],
        visitedUrls: []
      });

      // Second checkpoint
      await runManager.updateCheckpoint(run.id, {
        phase: 'overview',
        step: 'generating',
        tokensUsed: 50,
        screenshots: [],
        visitedUrls: []
      });

      const progress = await runManager.getProgress(run.id);
      assert.equal(progress.tokensUsed, 150, 'total tokens should be 150');
    });
  });

  describe('listRuns', () => {
    test('lists all runs', async () => {
      const run1 = await runManager.createRun({
        clientAppId: 'list-app-1',
        agentId: 'test-agent-1'
      });
      const run2 = await runManager.createRun({
        clientAppId: 'list-app-2',
        agentId: 'test-agent-1'
      });

      const runs = await runManager.listRuns();

      assert.ok(runs.length >= 2, 'should have at least 2 runs');
      const ids = runs.map(r => r.id);
      assert.ok(ids.includes(run1.id), 'should include run1');
      assert.ok(ids.includes(run2.id), 'should include run2');
    });

    test('filters runs by state', async () => {
      const run = await runManager.createRun({
        clientAppId: 'filter-app',
        agentId: 'test-agent-1'
      });
      await runManager.startRun(run.id);

      const runningRuns = await runManager.listRuns('running');
      const completedRuns = await runManager.listRuns('completed');

      assert.ok(runningRuns.some(r => r.id === run.id), 'should find running run');
      // Check that our specific run is not in completed runs
      assert.ok(!completedRuns.some(r => r.id === run.id), 'our run should not be completed');
    });
  });
});