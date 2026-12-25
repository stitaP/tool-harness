// US0301: Vid project service with CRUD operations and template instantiation.
// Provides create, get, list, update, delete for Vid projects.
// Template instantiation creates projects with pre-populated defaultTracks.

import { randomUUID } from 'node:crypto';
import { getDb } from '../db/database.mjs';
import { initVidTables, getTemplate, listTemplates, seedTemplates } from './project-model.mjs';

/**
 * VidProjectService class with CRUD operations for Vid projects.
 */
export class VidProjectService {
  /**
   * @param {object} [options]
   * @param {object} [options.db] - SQLite database (defaults to shared PortalForge DB)
   */
  constructor(options = {}) {
    this.db = options.db ?? getDb();
    this._initialized = false;
  }

  /**
   * Initialize the Vid tables and seed templates.
   * @returns {this}
   */
  init() {
    if (this._initialized) return this;
    initVidTables(this.db);
    seedTemplates(this.db);
    this._initialized = true;
    return this;
  }

  /**
   * Create a new Vid project.
   * @param {object} options
   * @param {string} options.name - Project name
   * @param {string} [options.template] - Template ID to use (tutorial, product_demo, bug_report, release_notes)
   * @param {object} [options.timeline] - Initial timeline data
   * @param {object} [options.renderSettings] - Initial render settings
   * @returns {object} The created project
   */
  createProject({ name, template, timeline = {}, renderSettings = {} }) {
    if (!this._initialized) this.init();

    const id = randomUUID();
    const now = new Date().toISOString();

    // Get default tracks from template if specified
    let defaultTracks = [];
    if (template) {
      const tmpl = getTemplate(template);
      if (tmpl) {
        defaultTracks = tmpl.defaultTracks;
      }
    }

    const stmt = this.db.prepare(`
      INSERT INTO vid_projects (id, name, template, timeline_json, render_settings_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(id, name, template || null, JSON.stringify(timeline), JSON.stringify(renderSettings), now, now);

    return {
      id,
      name,
      template: template || null,
      timeline,
      renderSettings,
      defaultTracks,
      created_at: now,
      updated_at: now,
    };
  }

  /**
   * Get a project by ID.
   * @param {string} id - Project ID
   * @returns {object|null} The project or null if not found
   */
  getProject(id) {
    if (!this._initialized) this.init();

    const stmt = this.db.prepare(`
      SELECT id, name, template, timeline_json, render_settings_json, created_at, updated_at
      FROM vid_projects WHERE id = ?
    `);
    const row = stmt.get(id);
    if (!row) return null;

    let timeline = {};
    let renderSettings = {};
    try {
      timeline = JSON.parse(row.timeline_json);
    } catch {
      timeline = {};
    }
    try {
      renderSettings = JSON.parse(row.render_settings_json);
    } catch {
      renderSettings = {};
    }

    // Get default tracks from template
    let defaultTracks = [];
    if (row.template) {
      const tmpl = getTemplate(row.template);
      if (tmpl) {
        defaultTracks = tmpl.defaultTracks;
      }
    }

    return {
      id: row.id,
      name: row.name,
      template: row.template,
      timeline,
      renderSettings,
      defaultTracks,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  /**
   * List all Vid projects.
   * @returns {object[]} Array of projects
   */
  listProjects() {
    if (!this._initialized) this.init();

    const stmt = this.db.prepare(`
      SELECT id, name, template, timeline_json, render_settings_json, created_at, updated_at
      FROM vid_projects ORDER BY updated_at DESC
    `);
    const rows = stmt.all();

    return rows.map(row => {
      let timeline = {};
      let renderSettings = {};
      try {
        timeline = JSON.parse(row.timeline_json);
      } catch {
        timeline = {};
      }
      try {
        renderSettings = JSON.parse(row.render_settings_json);
      } catch {
        renderSettings = {};
      }

      // Get default tracks from template
      let defaultTracks = [];
      if (row.template) {
        const tmpl = getTemplate(row.template);
        if (tmpl) {
          defaultTracks = tmpl.defaultTracks;
        }
      }

      return {
        id: row.id,
        name: row.name,
        template: row.template,
        timeline,
        renderSettings,
        defaultTracks,
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    });
  }

  /**
   * Update a project.
   * @param {string} id - Project ID
   * @param {object} options - Update options
   * @param {string} [options.name] - New name
   * @param {string} [options.template] - New template
   * @param {object} [options.timeline] - New timeline data (replaces)
   * @param {object} [options.renderSettings] - New render settings (replaces)
   * @returns {object} The updated project
   */
  updateProject(id, { name, template, timeline, renderSettings }) {
    if (!this._initialized) this.init();

    const existing = this.getProject(id);
    if (!existing) {
      const error = new Error('Project not found');
      error.status = 404;
      throw error;
    }

    const now = new Date().toISOString();
    const newName = name ?? existing.name;
    const newTemplate = template ?? existing.template;
    const newTimeline = timeline ?? existing.timeline;
    const newRenderSettings = renderSettings ?? existing.renderSettings;

    const stmt = this.db.prepare(`
      UPDATE vid_projects
      SET name = ?, template = ?, timeline_json = ?, render_settings_json = ?, updated_at = ?
      WHERE id = ?
    `);
    stmt.run(newName, newTemplate, JSON.stringify(newTimeline), JSON.stringify(newRenderSettings), now, id);

    // Get default tracks from template
    let defaultTracks = [];
    if (newTemplate) {
      const tmpl = getTemplate(newTemplate);
      if (tmpl) {
        defaultTracks = tmpl.defaultTracks;
      }
    }

    return {
      id,
      name: newName,
      template: newTemplate,
      timeline: newTimeline,
      renderSettings: newRenderSettings,
      defaultTracks,
      created_at: existing.created_at,
      updated_at: now,
    };
  }

  /**
   * Delete a project.
   * @param {string} id - Project ID
   * @returns {boolean} True if deleted
   */
  deleteProject(id) {
    if (!this._initialized) this.init();

    const stmt = this.db.prepare('DELETE FROM vid_projects WHERE id = ?');
    const result = stmt.run(id);
    return result.changes > 0;
  }

  /**
   * Get all available templates.
   * @returns {object[]} Array of templates
   */
  getTemplates() {
    if (!this._initialized) this.init();
    return listTemplates();
  }
}

/**
 * Create a VidProjectService instance.
 * @param {object} [options]
 * @returns {VidProjectService}
 */
export function createVidProjectService(options = {}) {
  return new VidProjectService(options).init();
}

export default VidProjectService;