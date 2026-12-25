// US0301: Tests for Vid project service.
// Run with: node --test tests/vid/project-service.test.mjs

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../src/db/database.mjs';
import { createVidProjectService, VidProjectService } from '../../src/vid/project-service.mjs';
import { getTemplate, listTemplates, initVidTables, seedTemplates } from '../../src/vid/project-model.mjs';

describe('VidProjectModel - templates', () => {
  it('getTemplate returns correct template for tutorial', () => {
    const template = getTemplate('tutorial');
    assert.ok(template);
    assert.equal(template.id, 'tutorial');
    assert.equal(template.name, 'Tutorial');
    assert.ok(Array.isArray(template.defaultTracks));
    assert.equal(template.defaultTracks.length, 3);
  });

  it('getTemplate returns correct template for product_demo', () => {
    const template = getTemplate('product_demo');
    assert.ok(template);
    assert.equal(template.id, 'product_demo');
    assert.equal(template.name, 'Product Demo');
    assert.ok(Array.isArray(template.defaultTracks));
  });

  it('getTemplate returns correct template for bug_report', () => {
    const template = getTemplate('bug_report');
    assert.ok(template);
    assert.equal(template.id, 'bug_report');
    assert.equal(template.name, 'Bug Report');
    assert.ok(Array.isArray(template.defaultTracks));
  });

  it('getTemplate returns correct template for release_notes', () => {
    const template = getTemplate('release_notes');
    assert.ok(template);
    assert.equal(template.id, 'release_notes');
    assert.equal(template.name, 'Release Notes');
    assert.ok(Array.isArray(template.defaultTracks));
  });

  it('getTemplate returns null for unknown template', () => {
    const template = getTemplate('unknown');
    assert.equal(template, null);
  });

  it('listTemplates returns all 4 templates', () => {
    const templates = listTemplates();
    assert.equal(templates.length, 4);
    const ids = templates.map(t => t.id).sort();
    assert.deepEqual(ids, ['bug_report', 'product_demo', 'release_notes', 'tutorial']);
  });
});

describe('VidProjectService - CRUD operations', () => {
  let db;
  let service;

  before(() => {
    db = openDatabase(':memory:');
    service = createVidProjectService({ db });
  });

  after(() => {
    db.close();
  });

  beforeEach(() => {
    // Clear tables
    db.exec('DELETE FROM vid_projects');
    db.exec('DELETE FROM vid_templates');
    // Re-seed templates
    seedTemplates(db);
  });

  it('createProject creates a project with default data', () => {
    const project = service.createProject({ name: 'My Video' });
    assert.ok(project.id);
    assert.equal(project.name, 'My Video');
    assert.equal(project.template, null);
    assert.deepEqual(project.timeline, {});
    assert.deepEqual(project.renderSettings, {});
    assert.deepEqual(project.defaultTracks, []);
    assert.ok(project.created_at);
    assert.ok(project.updated_at);
  });

  it('createProject from tutorial template yields project with defaultTracks', () => {
    const project = service.createProject({ name: 'Tutorial Video', template: 'tutorial' });
    assert.equal(project.name, 'Tutorial Video');
    assert.equal(project.template, 'tutorial');
    assert.ok(Array.isArray(project.defaultTracks));
    assert.equal(project.defaultTracks.length, 3);
    assert.equal(project.defaultTracks[0].type, 'video');
    assert.equal(project.defaultTracks[1].type, 'audio');
    assert.equal(project.defaultTracks[2].type, 'captions');
  });

  it('createProject from product_demo template yields project with defaultTracks', () => {
    const project = service.createProject({ name: 'Product Demo', template: 'product_demo' });
    assert.equal(project.template, 'product_demo');
    assert.ok(Array.isArray(project.defaultTracks));
    assert.equal(project.defaultTracks.length, 4);
  });

  it('createProject from bug_report template yields project with defaultTracks', () => {
    const project = service.createProject({ name: 'Bug Report', template: 'bug_report' });
    assert.equal(project.template, 'bug_report');
    assert.ok(Array.isArray(project.defaultTracks));
  });

  it('createProject from release_notes template yields project with defaultTracks', () => {
    const project = service.createProject({ name: 'Release Notes', template: 'release_notes' });
    assert.equal(project.template, 'release_notes');
    assert.ok(Array.isArray(project.defaultTracks));
  });

  it('createProject accepts custom timeline and renderSettings', () => {
    const project = service.createProject({
      name: 'Custom Project',
      timeline: { tracks: [{ id: 't1', type: 'video' }] },
      renderSettings: { format: 'mp4', quality: 'high' },
    });
    assert.deepEqual(project.timeline, { tracks: [{ id: 't1', type: 'video' }] });
    assert.deepEqual(project.renderSettings, { format: 'mp4', quality: 'high' });
  });

  it('getProject returns project with correct fields', () => {
    const created = service.createProject({
      name: 'Test Project',
      template: 'tutorial',
      timeline: { tracks: [] },
      renderSettings: { format: 'mp4' },
    });
    const project = service.getProject(created.id);
    assert.ok(project);
    assert.equal(project.id, created.id);
    assert.equal(project.name, 'Test Project');
    assert.equal(project.template, 'tutorial');
    assert.deepEqual(project.timeline, { tracks: [] });
    assert.deepEqual(project.renderSettings, { format: 'mp4' });
    assert.deepEqual(project.defaultTracks, created.defaultTracks);
  });

  it('getProject returns null for non-existent project', () => {
    const project = service.getProject('non-existent-id');
    assert.equal(project, null);
  });

  it('listProjects returns all projects with correct fields', () => {
    const p1 = service.createProject({ name: 'Project 1' });
    const p2 = service.createProject({ name: 'Project 2', template: 'tutorial' });
    const projects = service.listProjects();
    assert.equal(projects.length, 2);
    const names = projects.map(p => p.name).sort();
    assert.deepEqual(names, ['Project 1', 'Project 2']);
    // Verify all required fields are present
    for (const p of projects) {
      assert.ok(p.id);
      assert.ok(p.name);
      assert.ok(p.timeline);
      assert.ok(p.renderSettings);
      assert.ok(p.defaultTracks);
      assert.ok(p.created_at);
      assert.ok(p.updated_at);
    }
  });

  it('updateProject persists timeline_json and render_settings_json', () => {
    const project = service.createProject({ name: 'Update Test' });
    const updated = service.updateProject(project.id, {
      timeline: { tracks: [{ id: 't1', type: 'video' }] },
      renderSettings: { format: 'webm', quality: 'medium' },
    });
    assert.deepEqual(updated.timeline, { tracks: [{ id: 't1', type: 'video' }] });
    assert.deepEqual(updated.renderSettings, { format: 'webm', quality: 'medium' });

    // Verify persistence by fetching again
    const fetched = service.getProject(project.id);
    assert.deepEqual(fetched.timeline, { tracks: [{ id: 't1', type: 'video' }] });
    assert.deepEqual(fetched.renderSettings, { format: 'webm', quality: 'medium' });
  });

  it('updateProject updates name and template', () => {
    const project = service.createProject({ name: 'Original Name' });
    const updated = service.updateProject(project.id, {
      name: 'New Name',
      template: 'product_demo',
    });
    assert.equal(updated.name, 'New Name');
    assert.equal(updated.template, 'product_demo');
    assert.deepEqual(updated.defaultTracks, getTemplate('product_demo').defaultTracks);
  });

  it('updateProject throws for non-existent project', () => {
    assert.throws(() => {
      service.updateProject('non-existent', { name: 'New Name' });
    }, { status: 404 });
  });

  it('deleteProject removes project', () => {
    const created = service.createProject({ name: 'To Delete' });
    const deleted = service.deleteProject(created.id);
    assert.equal(deleted, true);
    assert.equal(service.getProject(created.id), null);
  });

  it('deleteProject returns false for non-existent project', () => {
    const deleted = service.deleteProject('non-existent');
    assert.equal(deleted, false);
  });

  it('getTemplates returns all templates', () => {
    const templates = service.getTemplates();
    assert.equal(templates.length, 4);
  });
});

describe('VidProjectService - database persistence', () => {
  let db;
  let service;

  before(() => {
    db = openDatabase(':memory:');
    service = createVidProjectService({ db });
  });

  after(() => {
    db.close();
  });

  beforeEach(() => {
    db.exec('DELETE FROM vid_projects');
    db.exec('DELETE FROM vid_templates');
    seedTemplates(db);
  });

  it('projects persist in database', () => {
    const project = service.createProject({
      name: 'Persistent Project',
      template: 'tutorial',
      timeline: { tracks: [] },
      renderSettings: { format: 'mp4' },
    });

    // Create a new service instance to verify persistence
    const service2 = createVidProjectService({ db });
    const fetched = service2.getProject(project.id);

    assert.ok(fetched);
    assert.equal(fetched.name, 'Persistent Project');
    assert.equal(fetched.template, 'tutorial');
    assert.deepEqual(fetched.timeline, { tracks: [] });
    assert.deepEqual(fetched.renderSettings, { format: 'mp4' });
  });

  it('update persists to database', () => {
    const project = service.createProject({ name: 'Before Update' });
    service.updateProject(project.id, { name: 'After Update' });

    const service2 = createVidProjectService({ db });
    const fetched = service2.getProject(project.id);

    assert.equal(fetched.name, 'After Update');
  });

  it('delete removes from database', () => {
    const project = service.createProject({ name: 'To Delete' });
    service.deleteProject(project.id);

    const service2 = createVidProjectService({ db });
    const fetched = service2.getProject(project.id);

    assert.equal(fetched, null);
  });
});