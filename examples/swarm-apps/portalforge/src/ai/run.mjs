// US0328: Run manager - state machine and checkpoint persistence
// Manages AI exploration runs with resumable checkpoints after each major phase.

import { getDb } from '../db/database.mjs';
import { updateUsage } from '../db/ai-agents.mjs';

// Valid states for the run state machine
const STATES = ['pending', 'running', 'paused', 'completed', 'failed', 'stopped'];

// Major phases in the exploration pipeline
const PHASES = ['explore', 'overview', 'openapi', 'guide', 'video', 'assemble'];

// Default checkpoint structure
const DEFAULT_CHECKPOINT = {
  phase: 'explore',
  step: 'navigating',
  tokensUsed: 0,
  screenshots: [],
  visitedUrls: []
};

/**
 * RunManager class for managing AI exploration runs.
 * Provides state machine with checkpoint persistence for resumable runs.
 */
export class RunManager {
  /**
   * Get the database instance (supports injection for testing).
   * @returns {import('node:sqlite').DatabaseSync}
   */
  _getDb() {
    return this._db || getDb();
  }

  /**
   * Create a new run entry in the database.
   * @param {Object} options
   * @param {string} options.clientAppId - The client application ID
   * @param {string} options.agentId - The agent ID with token budget
   * @returns {Promise<Object>} The created run
   */
  async createRun({ clientAppId, agentId }) {
    const db = this._getDb();
    const now = new Date().toISOString();
    
    const stmt = db.prepare(`
      INSERT INTO ai_runs (id, client_app_id, agent_id, state, phase, checkpoint_json, tokens_used, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    
    const runId = `run_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const checkpoint = JSON.stringify(DEFAULT_CHECKPOINT);
    
    stmt.run(
      runId,
      clientAppId,
      agentId,
      'pending',
      'explore',
      checkpoint,
      0,
      now,
      now
    );
    
    return this.getRun(runId);
  }

  /**
   * Start a run, transitioning from pending to running.
   * @param {string} runId - The run ID
   * @returns {Promise<Object>} The updated run
   */
  async startRun(runId) {
    const db = this._getDb();
    const now = new Date().toISOString();
    
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    if (!row) {
      throw new Error(`Run ${runId} not found`);
    }
    
    if (row.state === 'completed') {
      throw new Error(`Run ${runId} is already completed`);
    }
    
    db.prepare(`
      UPDATE ai_runs 
      SET state = 'running', updated_at = ?
      WHERE id = ?
    `).run(now, runId);
    
    return this.getRun(runId);
  }

  /**
   * Stop a run, transitioning to stopped state.
   * @param {string} runId - The run ID
   * @returns {Promise<Object>} The updated run
   */
  async stopRun(runId) {
    const db = this._getDb();
    const now = new Date().toISOString();
    
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    if (!row) {
      throw new Error(`Run ${runId} not found`);
    }
    
    if (row.state === 'completed') {
      throw new Error(`Run ${runId} is already completed`);
    }
    
    db.prepare(`
      UPDATE ai_runs 
      SET state = 'stopped', updated_at = ?
      WHERE id = ?
    `).run(now, runId);
    
    return this.getRun(runId);
  }

  /**
   * Resume a run from the last checkpoint.
   * @param {string} runId - The run ID
   * @returns {Promise<Object>} The resumed run with checkpoint
   */
  async resumeRun(runId) {
    const db = this._getDb();
    const now = new Date().toISOString();
    
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    if (!row) {
      throw new Error(`Run ${runId} not found`);
    }
    
    if (row.state === 'completed') {
      throw new Error(`Run ${runId} is already completed`);
    }
    
    if (row.state === 'stopped') {
      // Resume from stopped state
      db.prepare(`
        UPDATE ai_runs 
        SET state = 'running', updated_at = ?
        WHERE id = ?
      `).run(now, runId);
    }
    
    return this.getRun(runId);
  }

  /**
   * Get the current progress of a run.
   * @param {string} runId - The run ID
   * @returns {Promise<Object>} The run with progress info
   */
  async getProgress(runId) {
    const db = this._getDb();
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    
    if (!row) {
      throw new Error(`Run ${runId} not found`);
    }
    
    const checkpoint = JSON.parse(row.checkpoint_json || '{}');
    
    return {
      id: row.id,
      clientAppId: row.client_app_id,
      agentId: row.agent_id,
      state: row.state,
      phase: row.phase || checkpoint.phase || 'explore',
      step: checkpoint.step || 'navigating',
      tokensUsed: row.tokens_used || 0,
      screenshots: checkpoint.screenshots || [],
      visitedUrls: checkpoint.visitedUrls || [],
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  /**
   * Get a run by ID.
   * @param {string} runId - The run ID
   * @returns {Promise<Object|null>} The run or null
   */
  async getRun(runId) {
    const db = this._getDb();
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    
    if (!row) return null;
    
    return {
      id: row.id,
      clientAppId: row.client_app_id,
      agentId: row.agent_id,
      state: row.state,
      phase: row.phase,
      checkpoint: JSON.parse(row.checkpoint_json || '{}'),
      tokensUsed: row.tokens_used,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  /**
   * Update the checkpoint for a run after a phase completes.
   * @param {string} runId - The run ID
   * @param {Object} checkpoint - The checkpoint data
   * @param {string} checkpoint.phase - Current phase
   * @param {string} checkpoint.step - Current step
   * @param {number} checkpoint.tokensUsed - Tokens used in this phase
   * @param {string[]} checkpoint.screenshots - Screenshot URLs
   * @param {string[]} checkpoint.visitedUrls - Visited URLs
   * @returns {Promise<Object>} The updated run
   */
  async updateCheckpoint(runId, checkpoint) {
    const db = this._getDb();
    const now = new Date().toISOString();
    
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    if (!row) {
      throw new Error(`Run ${runId} not found`);
    }
    
    const currentTokens = row.tokens_used || 0;
    const newTokens = (checkpoint.tokensUsed || 0);
    const totalTokens = currentTokens + newTokens;
    
    // Update agent's token usage
    if (row.agent_id && newTokens > 0) {
      updateUsage(db, row.agent_id, newTokens);
    }
    
    const checkpointJson = JSON.stringify({
      phase: checkpoint.phase || row.phase,
      step: checkpoint.step || 'navigating',
      tokensUsed: totalTokens,
      screenshots: checkpoint.screenshots || [],
      visitedUrls: checkpoint.visitedUrls || []
    });
    
    const newPhase = checkpoint.phase || row.phase;
    
    db.prepare(`
      UPDATE ai_runs 
      SET phase = ?, checkpoint_json = ?, tokens_used = ?, updated_at = ?
      WHERE id = ?
    `).run(newPhase, checkpointJson, totalTokens, now, runId);
    
    return this.getRun(runId);
  }

  /**
   * Mark a run as completed.
   * @param {string} runId - The run ID
   * @returns {Promise<Object>} The updated run
   */
  async completeRun(runId) {
    const db = this._getDb();
    const now = new Date().toISOString();
    
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    if (!row) {
      throw new Error(`Run ${runId} not found`);
    }
    
    db.prepare(`
      UPDATE ai_runs 
      SET state = 'completed', updated_at = ?
      WHERE id = ?
    `).run(now, runId);
    
    return this.getRun(runId);
  }

  /**
   * Mark a run as failed.
   * @param {string} runId - The run ID
   * @param {string} error - Error message
   * @returns {Promise<Object>} The updated run
   */
  async failRun(runId, error) {
    const db = this._getDb();
    const now = new Date().toISOString();
    
    const row = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
    if (!row) {
      throw new Error(`Run ${runId} not found`);
    }
    
    // Update checkpoint with error info
    const checkpoint = JSON.parse(row.checkpoint_json || '{}');
    checkpoint.error = error;
    
    db.prepare(`
      UPDATE ai_runs 
      SET state = 'failed', checkpoint_json = ?, updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(checkpoint), now, runId);
    
    return this.getRun(runId);
  }

  /**
   * List all runs with optional state filter.
   * @param {string} [state] - Optional state filter
   * @returns {Promise<Object[]>} Array of runs
   */
  async listRuns(state) {
    const db = this._getDb();
    
    if (state) {
      const rows = db.prepare('SELECT * FROM ai_runs WHERE state = ? ORDER BY created_at DESC').all(state);
      return rows.map(this._rowToRun);
    }
    
    const rows = db.prepare('SELECT * FROM ai_runs ORDER BY created_at DESC').all();
    return rows.map(this._rowToRun);
  }

  /**
   * Convert a database row to a run object.
   * @param {Object} row - Database row
   * @returns {Object} Run object
   */
  _rowToRun(row) {
    return {
      id: row.id,
      clientAppId: row.client_app_id,
      agentId: row.agent_id,
      state: row.state,
      phase: row.phase,
      checkpoint: JSON.parse(row.checkpoint_json || '{}'),
      tokensUsed: row.tokens_used,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
}

/**
 * Create the ai_runs table if it doesn't exist.
 * @param {import('node:sqlite').DatabaseSync} [db] - Database instance (defaults to shared)
 */
export function createTable(db = getDb()) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_runs (
      id TEXT PRIMARY KEY,
      client_app_id TEXT NOT NULL,
      agent_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('pending', 'running', 'paused', 'completed', 'failed', 'stopped')),
      phase TEXT NOT NULL DEFAULT 'explore',
      checkpoint_json TEXT,
      tokens_used INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_runs_state ON ai_runs(state)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_runs_agent ON ai_runs(agent_id)`);
}

// Export a singleton instance for convenience
const runManager = new RunManager();

export default runManager;