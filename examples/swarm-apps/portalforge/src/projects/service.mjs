// US0255: PortalForge project service with auto-save and templates.
// Provides CRUD for Vid/Img/AI/portal projects, debounced auto-save (5s default),
// and template presets (tutorial, product_demo, bug_report, release_notes).
//
// Adapted from GridSight's refresh-scheduler pattern (gridsight/src/services/refresh-scheduler.mjs, US00113):
// - Debounced writes with configurable interval
// - Pending changes persisted to survive server restart
// - Timer injection for testability

import { getDb } from '../db/database.mjs';
import { randomUUID } from 'node:crypto';

/** Default auto-save interval in milliseconds (5 seconds). */
export const DEFAULT_AUTO_SAVE_INTERVAL_MS = 5000;

/** Minimum auto-save interval (100ms). */
export const MIN_AUTO_SAVE_INTERVAL_MS = 100;

/** Valid tool types. */
export const VALID_TOOLS = ['portal', 'vid', 'img', 'ai'];

/** Template IDs. */
export const TEMPLATE_IDS = ['tutorial', 'product_demo', 'bug_report', 'release_notes'];

/**
 * Default template data structures.
 * These are generic defaults; tool-specific extensions can be added later.
 */
export const TEMPLATE_PRESETS = {
  tutorial: {
    name: 'Tutorial',
    description: 'Step-by-step tutorial project',
    data: {
      steps: [],
      currentStep: 0,
      settings: {
        showStepNumbers: true,
        autoAdvance: false,
      },
    },
  },
  product_demo: {
    name: 'Product Demo',
    description: 'Product demonstration project',
    data: {
      scenes: [],
      currentScene: 0,
      settings: {
        aspectRatio: '16:9',
        includeIntro: true,
        includeOutro: true,
      },
    },
  },
  bug_report: {
    name: 'Bug Report',
    description: 'Bug report documentation project',
    data: {
      sections: [
        { id: 'summary', title: 'Summary', content: '' },
        { id: 'steps', title: 'Steps to Reproduce', content: '' },
        { id: 'expected', title: 'Expected Behavior', content: '' },
        { id: 'actual', title: 'Actual Behavior', content: '' },
        { id: 'environment', title: 'Environment', content: '' },
      ],
      settings: {
        severity: 'medium',
        status: 'open',
      },
    },
  },
  release_notes: {
    name: 'Release Notes',
    description: 'Release notes project',
    data: {
      version: '',
      date: new Date().toISOString().split('T')[0],
      sections: [
        { id: 'features', title: 'New Features', items: [] },
        { id: 'fixes', title: 'Bug Fixes', items: [] },
        { id: 'changes', title: 'Changes', items: [] },
        { id: 'breaking', title: 'Breaking Changes', items: [] },
      ],
      settings: {
        published: false,
      },
    },
  },
};

/**
 * Validate a tool type.
 * @param {string} tool
 * @returns {string} the validated tool
 */
export function validateTool(tool) {
  if (!VALID_TOOLS.includes(tool)) {
    const error = new Error(`Invalid tool: ${tool}. Must be one of: ${VALID_TOOLS.join(', ')}`);
    error.status = 400;
    throw error;
  }
  return tool;
}

/**
 * Validate auto-save interval.
 * @param {number} intervalMs
 * @returns {number} the validated interval
 */
export function validateAutoSaveInterval(intervalMs) {
  const value = Number(intervalMs);
  if (!Number.isFinite(value) || value <= 0) {
    const error = new Error('autoSaveIntervalMs must be a positive number');
    error.status = 400;
    throw error;
  }
  if (value < MIN_AUTO_SAVE_INTERVAL_MS) {
    const error = new Error(`autoSaveIntervalMs must be at least ${MIN_AUTO_SAVE_INTERVAL_MS} ms`);
    error.status = 400;
    throw error;
  }
  return Math.floor(value);
}

/**
 * Get the template preset by ID.
 * @param {string} templateId
 * @returns {object|null} the template preset or null if not found
 */
export function getTemplatePreset(templateId) {
  return TEMPLATE_PRESETS[templateId] ?? null;
}

/**
 * List all template presets.
 * @returns {object[]} array of template objects with id, name, description, data
 */
export function listTemplatePresets() {
  return Object.entries(TEMPLATE_PRESETS).map(([id, preset]) => ({
    id,
    name: preset.name,
    description: preset.description,
    data: preset.data,
  }));
}

/**
 * Project service class with auto-save and template support.
 */
export class ProjectService {
  /**
   * @param {object} [options]
   * @param {object} [options.db] - SQLite database (defaults to shared PortalForge DB)
   * @param {number} [options.autoSaveIntervalMs] - auto-save debounce interval (default 5000ms)
   * @param {object} [options.timers] - { setTimeout, clearTimeout } injection for tests
   */
  constructor(options = {}) {
    this.db = options.db ?? getDb();
    this.autoSaveIntervalMs = validateAutoSaveInterval(options.autoSaveIntervalMs ?? DEFAULT_AUTO_SAVE_INTERVAL_MS);
    this.timers = options.timers ?? { setTimeout, clearTimeout };
    /** @type {Map<string, {data: object, timeout: any}>} */
    this.pendingChanges = new Map();
    this._initPendingChangesTable();
  }

  /**
   * Initialize the pending_changes table for auto-save persistence.
   * This table stores uncommitted changes so they survive server restarts.
   */
  _initPendingChangesTable() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS pending_changes (
        project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )
    `);
  }

  /**
   * Save pending changes to the pending_changes table.
   * @param {string} projectId
   * @param {object} data
   */
  _persistPendingChanges(projectId, data) {
    const stmt = this.db.prepare(`
      INSERT INTO pending_changes (project_id, data_json, updated_at)
      VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ON CONFLICT(project_id) DO UPDATE SET
        data_json = excluded.data_json,
        updated_at = excluded.updated_at
    `);
    stmt.run(projectId, JSON.stringify(data));
  }

  /**
   * Get only the data portion from a pending changes entry (excluding timer).
   * @param {object} entry
   * @returns {object}
   */
  _getPendingData(entry) {
    return entry?.data ?? {};
  }

  /**
   * Load pending changes from the pending_changes table.
   * @param {string} projectId
   * @returns {object|null}
   */
  _loadPendingChanges(projectId) {
    const stmt = this.db.prepare('SELECT data_json FROM pending_changes WHERE project_id = ?');
    const row = stmt.get(projectId);
    if (!row) return null;
    try {
      return JSON.parse(row.data_json);
    } catch {
      return null;
    }
  }

  /**
   * Clear pending changes for a project.
   * @param {string} projectId
   */
  _clearPendingChanges(projectId) {
    const stmt = this.db.prepare('DELETE FROM pending_changes WHERE project_id = ?');
    stmt.run(projectId);
  }

  /**
   * Load all pending changes on startup.
   * @returns {Map<string, object>}
   */
  _loadAllPendingChanges() {
    const stmt = this.db.prepare('SELECT project_id, data_json FROM pending_changes');
    const rows = stmt.all();
    const map = new Map();
    for (const row of rows) {
      try {
        map.set(row.project_id, JSON.parse(row.data_json));
      } catch {
        // Skip invalid entries
      }
    }
    return map;
  }

  /**
   * Flush pending changes to the main projects table.
   * @param {string} projectId
   */
  _flushPendingChanges(projectId) {
    const pending = this.pendingChanges.get(projectId);
    if (!pending) return;

    const stmt = this.db.prepare(`
      UPDATE projects SET data_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE id = ?
    `);
    stmt.run(JSON.stringify(pending.data), projectId);

    this._clearPendingChanges(projectId);
    this.timers.clearTimeout(pending.timeout);
    this.pendingChanges.delete(projectId);
  }

  /**
   * Schedule a flush of pending changes after the auto-save interval.
   * @param {string} projectId
   */
  _scheduleFlush(projectId) {
    const existing = this.pendingChanges.get(projectId);
    if (existing) {
      this.timers.clearTimeout(existing.timeout);
    }

    const timeout = this.timers.setTimeout(() => {
      this._flushPendingChanges(projectId);
    }, this.autoSaveIntervalMs);

    if (timeout && typeof timeout.unref === 'function') timeout.unref();

    this.pendingChanges.set(projectId, { data: this._getPendingData(existing), timeout });
  }

  /**
   * Create a new project.
   * @param {object} options
   * @param {string} options.tool - 'portal' | 'vid' | 'img' | 'ai'
   * @param {string} options.name - project name
   * @param {object} [options.data] - initial project data (default: {})
   * @param {string} [options.template_id] - template to use (tutorial, product_demo, bug_report, release_notes)
   * @returns {object} the created project
   */
  createProject({ tool, name, data = {}, template_id }) {
    validateTool(tool);

    let projectData = { ...data };

    // Apply template if specified
    if (template_id) {
      const template = getTemplatePreset(template_id);
      if (!template) {
        const error = new Error(`Template not found: ${template_id}`);
        error.status = 404;
        throw error;
      }
      projectData = { ...template.data, ...data };
    }

    const id = randomUUID();
    const now = new Date().toISOString();

    const stmt = this.db.prepare(`
      INSERT INTO projects (id, tool, name, data_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    stmt.run(id, tool, name, JSON.stringify(projectData), now, now);

    return {
      id,
      tool,
      name,
      data: projectData,
      created_at: now,
      updated_at: now,
    };
  }

  /**
   * Get a project by ID, merging any pending changes.
   * @param {string} id
   * @returns {object|null} the project or null if not found
   */
  getProject(id) {
    const stmt = this.db.prepare('SELECT * FROM projects WHERE id = ?');
    const row = stmt.get(id);
    if (!row) return null;

    let data = {};
    try {
      data = JSON.parse(row.data_json);
    } catch {
      data = {};
    }

    // Merge pending changes if any
    const pending = this.pendingChanges.get(id) ?? this._loadPendingChanges(id);
    if (pending) {
      data = { ...data, ...this._getPendingData(pending) };
    }

    return {
      id: row.id,
      tool: row.tool,
      name: row.name,
      data,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  /**
   * Update a project with debounced auto-save.
   * Changes are stored in pending_changes and flushed after the interval.
   * @param {string} id
   * @param {object} data - new data to merge
   * @returns {object} the updated project (with pending changes merged)
   */
  updateProject(id, data) {
    const project = this.getProject(id);
    if (!project) {
      const error = new Error('Project not found');
      error.status = 404;
      throw error;
    }

    const mergedData = { ...project.data, ...data };

    // Store in pending changes
    this._persistPendingChanges(id, mergedData);

    // Update in-memory pending changes and schedule flush
    const existing = this.pendingChanges.get(id);
    this.pendingChanges.set(id, { data: mergedData, timeout: existing?.timeout });
    this._scheduleFlush(id);

    // Return project with pending changes merged
    return {
      ...project,
      data: mergedData,
      updated_at: new Date().toISOString(),
    };
  }

  /**
   * Explicitly save (flush) pending changes immediately.
   * @param {string} id
   * @returns {object} the saved project
   */
  saveProject(id) {
    const project = this.getProject(id);
    if (!project) {
      const error = new Error('Project not found');
      error.status = 404;
      throw error;
    }

    this._flushPendingChanges(id);
    return this.getProject(id);
  }

  /**
   * List projects, optionally filtered by tool.
   * @param {object} [options]
   * @param {string} [options.tool] - filter by tool
   * @returns {object[]} array of projects
   */
  listProjects({ tool } = {}) {
    if (tool) {
      validateTool(tool);
    }

    let sql = 'SELECT * FROM projects';
    const params = [];
    if (tool) {
      sql += ' WHERE tool = ?';
      params.push(tool);
    }
    sql += ' ORDER BY updated_at DESC';

    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...params);

    return rows.map((row) => {
      let data = {};
      try {
        data = JSON.parse(row.data_json);
      } catch {
        data = {};
      }

      // Merge pending changes
      const pending = this.pendingChanges.get(row.id) ?? this._loadPendingChanges(row.id);
      if (pending) {
        data = { ...data, ...this._getPendingData(pending) };
      }

      return {
        id: row.id,
        tool: row.tool,
        name: row.name,
        data,
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    });
  }

  /**
   * Delete a project.
   * @param {string} id
   * @returns {boolean} true if deleted
   */
  deleteProject(id) {
    // Clear any pending changes
    this._clearPendingChanges(id);
    const pending = this.pendingChanges.get(id);
    if (pending) {
      this.timers.clearTimeout(pending.timeout);
      this.pendingChanges.delete(id);
    }

    const stmt = this.db.prepare('DELETE FROM projects WHERE id = ?');
    const result = stmt.run(id);
    return result.changes > 0;
  }

  /**
   * Get all template presets.
   * @returns {object[]}
   */
  getTemplates() {
    return listTemplatePresets();
  }

  /**
   * Start the service: load pending changes from database.
   * Call this after construction to restore pending changes on server restart.
   * @returns {this}
   */
  start() {
    const loaded = this._loadAllPendingChanges();
    for (const [projectId, data] of loaded) {
      this.pendingChanges.set(projectId, { data, timeout: null });
      this._scheduleFlush(projectId);
    }
    return this;
  }

  /**
   * Stop the service: clear all timers (pending changes stay in database).
   * @returns {this}
   */
  stop() {
    for (const [, { timeout }] of this.pendingChanges) {
      if (timeout) this.timers.clearTimeout(timeout);
    }
    this.pendingChanges.clear();
    return this;
  }
}

/**
 * Create a project service instance with default options.
 * @param {object} [options]
 * @returns {ProjectService}
 */
export function createProjectService(options = {}) {
  return new ProjectService(options).start();
}

export default ProjectService;