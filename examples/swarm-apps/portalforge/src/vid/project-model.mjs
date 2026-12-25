// US0301: Vid project SQLite schema and core CRUD service.
// Defines the Vid-specific tables for projects and templates.
//
// NO REUSE: gridsight sqlite-driver uses async interface incompatible with existing
// PortalForge codebase which uses synchronous DatabaseSync directly.
//
// This module creates Vid-specific tables separate from the shared projects table.
// The projects table stores timeline and render settings for Vid projects.
// The templates table stores reusable project templates with default tracks.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_DB_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../data/portalforge.sqlite',
);

/**
 * Initialize the Vid-specific tables in the database.
 * Creates projects and templates tables if they don't exist.
 * @param {DatabaseSync} db - SQLite database connection
 */
export function initVidTables(db) {
  db.exec(`
    -- Vid projects: one row per Vid project with timeline and render settings
    CREATE TABLE IF NOT EXISTS vid_projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      template TEXT,
      timeline_json TEXT NOT NULL DEFAULT '{}',
      render_settings_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    -- Vid templates: reusable project templates with default tracks
    CREATE TABLE IF NOT EXISTS vid_templates (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      default_tracks_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
}

/**
 * Template definitions for Vid projects.
 * Each template has a name and default tracks array.
 */
export const VID_TEMPLATES = {
  tutorial: {
    name: 'Tutorial',
    defaultTracks: [
      { type: 'video', title: 'Screen Recording', muted: false },
      { type: 'audio', title: 'Narration', muted: false },
      { type: 'captions', title: 'Captions', muted: false },
    ],
  },
  product_demo: {
    name: 'Product Demo',
    defaultTracks: [
      { type: 'video', title: 'Screen Recording', muted: false },
      { type: 'video', title: 'Camera Overlay', muted: false, visible: false },
      { type: 'audio', title: 'Narration', muted: false },
      { type: 'captions', title: 'Captions', muted: false },
    ],
  },
  bug_report: {
    name: 'Bug Report',
    defaultTracks: [
      { type: 'video', title: 'Screen Recording', muted: false },
      { type: 'video', title: 'Camera Overlay', muted: false, visible: false },
      { type: 'audio', title: 'Narration', muted: false },
      { type: 'captions', title: 'Captions', muted: false },
    ],
  },
  release_notes: {
    name: 'Release Notes',
    defaultTracks: [
      { type: 'video', title: 'Screen Recording', muted: false },
      { type: 'audio', title: 'Narration', muted: false },
      { type: 'captions', title: 'Captions', muted: false },
    ],
  },
};

/**
 * Get a template by ID.
 * @param {string} templateId - The template ID (tutorial, product_demo, bug_report, release_notes)
 * @returns {object|null} The template object with name and defaultTracks, or null if not found
 */
export function getTemplate(templateId) {
  const template = VID_TEMPLATES[templateId];
  if (!template) return null;
  return {
    id: templateId,
    name: template.name,
    defaultTracks: template.defaultTracks,
  };
}

/**
 * List all available templates.
 * @returns {Array<{id: string, name: string, defaultTracks: Array}>}
 */
export function listTemplates() {
  return Object.entries(VID_TEMPLATES).map(([id, template]) => ({
    id,
    name: template.name,
    defaultTracks: template.defaultTracks,
  }));
}

/**
 * Seed the templates table with default templates.
 * @param {DatabaseSync} db - SQLite database connection
 */
export function seedTemplates(db) {
  const existing = db.prepare('SELECT COUNT(*) as count FROM vid_templates').get();
  if (existing.count > 0) return;

  const insert = db.prepare(`
    INSERT INTO vid_templates (id, name, default_tracks_json)
    VALUES (?, ?, ?)
  `);

  for (const [id, template] of Object.entries(VID_TEMPLATES)) {
    insert.run(id, template.name, JSON.stringify(template.defaultTracks));
  }
}