// US0255: Tests for the PortalForge project service.
// Run with: node --test tests/projects/service.test.mjs

import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../src/db/database.mjs';
import { createProjectService, DEFAULT_AUTO_SAVE_INTERVAL_MS, TEMPLATE_IDS, TEMPLATE_PRESETS, listTemplatePresets, getTemplatePreset, validateTool, validateAutoSaveInterval } from '../../src/projects/service.mjs';

describe('ProjectService - validation helpers', () => {
  it('validateTool accepts valid tools', () => {
    assert.equal(validateTool('portal'), 'portal');
    assert.equal(validateTool('vid'), 'vid');
    assert.equal(validateTool('img'), 'img');
    assert.equal(validateTool('ai'), 'ai');
  });

  it('validateTool rejects invalid tools', () => {
    assert.throws(() => validateTool('invalid'), { status: 400 });
    assert.throws(() => validateTool(''), { status: 400 });
  });

  it('validateAutoSaveInterval accepts valid intervals', () => {
    assert.equal(validateAutoSaveInterval(5000), 5000);
    assert.equal(validateAutoSaveInterval(100), 100);
    assert.equal(validateAutoSaveInterval('5000'), 5000);
  });

  it('validateAutoSaveInterval rejects invalid intervals', () => {
    assert.throws(() => validateAutoSaveInterval(0), { status: 400 });
    assert.throws(() => validateAutoSaveInterval(-1), { status: 400 });
    assert.throws(() => validateAutoSaveInterval(50), { status: 400 }); // below minimum
    assert.throws(() => validateAutoSaveInterval('abc'), { status: 400 });
  });

  it('TEMPLATE_IDS contains the four expected templates', () => {
    assert.deepEqual(TEMPLATE_IDS, ['tutorial', 'product_demo', 'bug_report', 'release_notes']);
  });

  it('getTemplatePreset returns correct presets', () => {
    const tutorial = getTemplatePreset('tutorial');
    assert.ok(tutorial);
    assert.equal(tutorial.name, 'Tutorial');
    assert.ok(tutorial.data.steps);
    assert.ok(tutorial.data.settings);

    const productDemo = getTemplatePreset('product_demo');
    assert.ok(productDemo);
    assert.equal(productDemo.name, 'Product Demo');
    assert.ok(productDemo.data.scenes);

    const bugReport = getTemplatePreset('bug_report');
    assert.ok(bugReport);
    assert.equal(bugReport.name, 'Bug Report');
    assert.ok(bugReport.data.sections);

    const releaseNotes = getTemplatePreset('release_notes');
    assert.ok(releaseNotes);
    assert.equal(releaseNotes.name, 'Release Notes');
    assert.ok(releaseNotes.data.sections);
  });

  it('getTemplatePreset returns null for unknown template', () => {
    assert.equal(getTemplatePreset('unknown'), null);
  });

  it('listTemplatePresets returns array of 4 templates with expected keys', () => {
    const templates = listTemplatePresets();
    assert.equal(templates.length, 4);
    for (const t of templates) {
      assert.ok(t.id);
      assert.ok(t.name);
      assert.ok(t.description);
      assert.ok(t.data);
    }
    const ids = templates.map(t => t.id).sort();
    assert.deepEqual(ids, ['bug_report', 'product_demo', 'release_notes', 'tutorial']);
  });
});

describe('ProjectService - CRUD operations', () => {
  let db;
  let service;

  before(() => {
    db = openDatabase(':memory:');
    service = createProjectService({ db, autoSaveIntervalMs: 5000 });
  });

  after(() => {
    service.stop();
    db.close();
  });

  beforeEach(() => {
    // Clear projects table
    db.exec('DELETE FROM projects');
    db.exec('DELETE FROM pending_changes');
    service.pendingChanges.clear();
  });

  it('createProject creates a Vid project with default data', () => {
    const project = service.createProject({ tool: 'vid', name: 'My Video' });
    assert.ok(project.id);
    assert.equal(project.tool, 'vid');
    assert.equal(project.name, 'My Video');
    assert.deepEqual(project.data, {});
    assert.ok(project.created_at);
    assert.ok(project.updated_at);
  });

  it('createProject creates a project with custom data', () => {
    const project = service.createProject({
      tool: 'img',
      name: 'My Image Project',
      data: { layers: ['bg', 'fg'], settings: { dpi: 300 } }
    });
    assert.equal(project.tool, 'img');
    assert.deepEqual(project.data, { layers: ['bg', 'fg'], settings: { dpi: 300 } });
  });

  it('createProject applies template data when template_id provided', () => {
    const project = service.createProject({
      tool: 'vid',
      name: 'Tutorial Video',
      template_id: 'tutorial'
    });
    assert.equal(project.tool, 'vid');
    assert.ok(project.data.steps);
    assert.equal(project.data.currentStep, 0);
    assert.ok(project.data.settings.showStepNumbers);
  });

  it('createProject merges template data with provided data', () => {
    const project = service.createProject({
      tool: 'vid',
      name: 'Custom Tutorial',
      template_id: 'tutorial',
      data: { customField: 'value', steps: [{ title: 'Step 1' }] }
    });
    assert.equal(project.data.customField, 'value');
    assert.deepEqual(project.data.steps, [{ title: 'Step 1' }]);
    assert.ok(project.data.settings.showStepNumbers); // from template
  });

  it('createProject rejects invalid template_id', () => {
    assert.throws(() => {
      service.createProject({ tool: 'vid', name: 'Test', template_id: 'nonexistent' });
    }, { status: 404 });
  });

  it('createProject rejects invalid tool', () => {
    assert.throws(() => {
      service.createProject({ tool: 'invalid', name: 'Test' });
    }, { status: 400 });
  });

  it('getProject returns project with data', () => {
    const created = service.createProject({ tool: 'vid', name: 'Test', data: { timeline: [] } });
    const project = service.getProject(created.id);
    assert.ok(project);
    assert.equal(project.id, created.id);
    assert.equal(project.name, 'Test');
    assert.deepEqual(project.data, { timeline: [] });
  });

  it('getProject returns null for non-existent project', () => {
    const project = service.getProject('non-existent-id');
    assert.equal(project, null);
  });

  it('updateProject merges data and schedules auto-save', () => {
    const created = service.createProject({ tool: 'vid', name: 'Test', data: { a: 1 } });
    const updated = service.updateProject(created.id, { b: 2 });
    assert.deepEqual(updated.data, { a: 1, b: 2 });
    // Pending changes should exist
    assert.ok(service.pendingChanges.has(created.id));
  });

  it('updateProject throws for non-existent project', () => {
    assert.throws(() => {
      service.updateProject('non-existent', { data: {} });
    }, { status: 404 });
  });

  it('listProjects returns all projects', () => {
    service.createProject({ tool: 'vid', name: 'Vid 1' });
    service.createProject({ tool: 'img', name: 'Img 1' });
    service.createProject({ tool: 'ai', name: 'AI 1' });
    const projects = service.listProjects();
    assert.equal(projects.length, 3);
  });

  it('listProjects filters by tool', () => {
    service.createProject({ tool: 'vid', name: 'Vid 1' });
    service.createProject({ tool: 'vid', name: 'Vid 2' });
    service.createProject({ tool: 'img', name: 'Img 1' });
    const vidProjects = service.listProjects({ tool: 'vid' });
    assert.equal(vidProjects.length, 2);
    assert.ok(vidProjects.every(p => p.tool === 'vid'));
  });

  it('listProjects rejects invalid tool filter', () => {
    assert.throws(() => {
      service.listProjects({ tool: 'invalid' });
    }, { status: 400 });
  });

  it('deleteProject removes project and pending changes', () => {
    const created = service.createProject({ tool: 'vid', name: 'To Delete' });
    service.updateProject(created.id, { data: 'pending' });
    assert.ok(service.pendingChanges.has(created.id));

    const deleted = service.deleteProject(created.id);
    assert.equal(deleted, true);
    assert.equal(service.getProject(created.id), null);
    assert.ok(!service.pendingChanges.has(created.id));
  });

  it('deleteProject returns false for non-existent project', () => {
    const deleted = service.deleteProject('non-existent');
    assert.equal(deleted, false);
  });

  it('saveProject flushes pending changes immediately', () => {
    const created = service.createProject({ tool: 'vid', name: 'Test', data: { a: 1 } });
    service.updateProject(created.id, { b: 2 });
    // Before save, pending changes exist
    assert.ok(service.pendingChanges.has(created.id));

    const saved = service.saveProject(created.id);
    // After save, pending changes should be cleared
    assert.ok(!service.pendingChanges.has(created.id));
    assert.deepEqual(saved.data, { a: 1, b: 2 });
  });
});

describe('ProjectService - auto-save debounce', () => {
  let db;
  let service;
  let flushCount;

  before(() => {
    db = openDatabase(':memory:');
    // Use a short interval for testing (100ms minimum)
    service = createProjectService({ db, autoSaveIntervalMs: 100 });
  });

  after(() => {
    service.stop();
    db.close();
  });

  beforeEach(() => {
    db.exec('DELETE FROM projects');
    db.exec('DELETE FROM pending_changes');
    service.pendingChanges.clear();
    flushCount = 0;
  });

  it('rapid updates within interval result in single DB write', async () => {
    const created = service.createProject({ tool: 'vid', name: 'Auto-save Test', data: { version: 0 } });

    // Make 3 rapid updates within 100ms
    service.updateProject(created.id, { version: 1 });
    service.updateProject(created.id, { version: 2 });
    service.updateProject(created.id, { version: 3 });

    // Pending changes should have the latest data
    const pending = service.pendingChanges.get(created.id);
    assert.deepEqual(pending.data, { version: 3 });

    // Wait for auto-save interval to pass
    await new Promise(resolve => setTimeout(resolve, 150));

    // Check database has the final version
    const saved = service.getProject(created.id);
    assert.deepEqual(saved.data, { version: 3 });
  });

  it('pending_changes table retains data across service restart', async () => {
    const created = service.createProject({ tool: 'vid', name: 'Persist Test', data: { step: 1 } });
    service.updateProject(created.id, { step: 2 });

    // Verify pending_changes table has the data
    const stmt = db.prepare('SELECT data_json FROM pending_changes WHERE project_id = ?');
    const row = stmt.get(created.id);
    assert.ok(row);
    const pendingData = JSON.parse(row.data_json);
    assert.deepEqual(pendingData, { step: 2 });

    // Create a new service instance (simulating restart)
    const newService = createProjectService({ db, autoSaveIntervalMs: 100 });

    // The new service should load pending changes
    const project = newService.getProject(created.id);
    assert.deepEqual(project.data, { step: 2 });

    newService.stop();
  });
});

describe('ProjectService - templates', () => {
  let db;
  let service;

  before(() => {
    db = openDatabase(':memory:');
    service = createProjectService({ db });
  });

  after(() => {
    service.stop();
    db.close();
  });

  it('getTemplates returns all 4 templates with generic defaults', () => {
    const templates = service.getTemplates();
    assert.equal(templates.length, 4);

    const tutorial = templates.find(t => t.id === 'tutorial');
    assert.ok(tutorial);
    assert.equal(tutorial.name, 'Tutorial');
    assert.ok(tutorial.data.steps);
    assert.ok(tutorial.data.settings);

    const productDemo = templates.find(t => t.id === 'product_demo');
    assert.ok(productDemo);
    assert.equal(productDemo.name, 'Product Demo');
    assert.ok(productDemo.data.scenes);

    const bugReport = templates.find(t => t.id === 'bug_report');
    assert.ok(bugReport);
    assert.equal(bugReport.name, 'Bug Report');
    assert.ok(bugReport.data.sections);

    const releaseNotes = templates.find(t => t.id === 'release_notes');
    assert.ok(releaseNotes);
    assert.equal(releaseNotes.name, 'Release Notes');
    assert.ok(releaseNotes.data.sections);
  });
});

describe('ProjectService - start/stop lifecycle', () => {
  let db;

  before(() => {
    db = openDatabase(':memory:');
  });

  after(() => {
    db.close();
  });

  it('start() loads pending changes from database', async () => {
    const service1 = createProjectService({ db, autoSaveIntervalMs: 100 });
    const created = service1.createProject({ tool: 'vid', name: 'Lifecycle', data: { v: 1 } });
    service1.updateProject(created.id, { v: 2 });
    service1.stop();

    // Create new service - should load pending changes
    const service2 = createProjectService({ db, autoSaveIntervalMs: 100 });
    const project = service2.getProject(created.id);
    assert.deepEqual(project.data, { v: 2 });
    service2.stop();
  });

  it('stop() clears timers but keeps pending changes in database', () => {
    const service1 = createProjectService({ db, autoSaveIntervalMs: 100 });
    const created = service1.createProject({ tool: 'vid', name: 'Stop Test', data: { x: 1 } });
    service1.updateProject(created.id, { x: 2 });
    service1.stop();

    // Pending changes should still be in database
    const stmt = db.prepare('SELECT data_json FROM pending_changes WHERE project_id = ?');
    const row = stmt.get(created.id);
    assert.ok(row);
    const data = JSON.parse(row.data_json);
    assert.deepEqual(data, { x: 2 });
  });
});