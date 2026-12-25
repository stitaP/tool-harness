// US0308: Vid project library service and routes.
// Run with: node --test tests/vid/library-service.test.mjs
//
// The media library (US0254) and the Vid project service (US0301) are mocked
// so the library service can be tested without a database.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createLibraryService,
  PLACEHOLDER_THUMBNAIL,
  VID_EDITOR_ROUTE,
} from '../../src/vid/library-service.mjs';
import {
  createVidLibraryRoutes,
  VID_LIBRARY_PREFIX,
} from '../../src/routes/vid-library.mjs';
import { SESSION_COOKIE } from '../../src/auth/accounts.mjs';

/**
 * A mocked shared media library (US0254): listMedia / deleteMedia.
 * @param {Array<object>} rows
 */
function mockLibrary(rows = []) {
  const state = rows.map((row) => ({ ...row }));
  return {
    state,
    listMedia(query = {}) {
      let list = state.filter((row) => !row.deleted_at);
      if (query.project_id != null && query.project_id !== '') {
        list = list.filter((row) => row.project_id === String(query.project_id));
      }
      if (query.type) list = list.filter((row) => row.type === query.type);
      return list.map((row) => ({ ...row }));
    },
    deleteMedia(id) {
      const row = state.find((item) => item.id === String(id));
      if (!row) throw new Error('media not found');
      row.deleted_at = '2026-01-01T00:00:00.000Z';
      return { ...row };
    },
  };
}

/**
 * A mocked Vid project service (US0301).
 * @param {Array<object>} projects
 */
function mockProjects(projects = []) {
  const state = projects.map((project) => ({ ...project }));
  return {
    state,
    listProjects() {
      return state.map((project) => ({ ...project }));
    },
    getProject(id) {
      const found = state.find((project) => project.id === String(id));
      return found ? { ...found } : null;
    },
    deleteProject(id) {
      const index = state.findIndex((project) => project.id === String(id));
      if (index === -1) return false;
      state.splice(index, 1);
      return true;
    },
  };
}

const THREE_PROJECTS = [
  {
    id: 'p1',
    name: 'Onboarding tutorial',
    timeline: { duration: 95, tags: ['intro'] },
    renderSettings: { status: 'rendered', renderedAt: '2026-02-01T10:00:00.000Z' },
    created_at: '2026-01-01T09:00:00.000Z',
    updated_at: '2026-02-01T10:00:00.000Z',
  },
  {
    id: 'p2',
    name: 'Release notes',
    timeline: { duration: 30 },
    renderSettings: {},
    created_at: '2026-01-05T09:00:00.000Z',
    updated_at: '2026-01-20T12:30:00.000Z',
  },
  {
    id: 'p3',
    name: 'Bug report walkthrough',
    timeline: { duration: 0 },
    renderSettings: {},
    created_at: '2026-01-10T09:00:00.000Z',
    updated_at: '2026-01-11T08:00:00.000Z',
  },
];

const MEDIA_ROWS = [
  {
    id: 'm1',
    project_id: 'p1',
    type: 'video',
    path: 'renders/onboarding.mp4',
    title: 'Onboarding tutorial',
    tags: ['intro', 'tutorial'],
    created_at: '2026-02-01T10:00:00.000Z',
  },
  {
    id: 'm2',
    project_id: 'p2',
    type: 'image',
    path: 'thumbs/release.png',
    title: 'Release notes thumb',
    tags: ['release'],
    created_at: '2026-01-20T12:30:00.000Z',
  },
];

/** Minimal response recorder. */
function mockRes() {
  return {
    statusCode: 0,
    body: '',
    headers: {},
    writeHead(status, headers = {}) {
      this.statusCode = status;
      this.headers = headers;
      return this;
    },
    end(payload = '') {
      this.body = payload;
    },
    json() {
      return JSON.parse(this.body);
    },
  };
}

describe('US0308 Vid library service', () => {
  it('lists 3 projects with correct metadata', () => {
    const library = mockLibrary(MEDIA_ROWS);
    const projects = mockProjects(THREE_PROJECTS);
    const service = createLibraryService({ library, projects });

    const list = service.listProjects();
    assert.equal(list.length, 3);

    const first = list.find((project) => project.id === 'p1');
    assert.equal(first.name, 'Onboarding tutorial');
    assert.equal(first.duration, 95);
    assert.deepEqual(first.tags.sort(), ['intro', 'tutorial']);
    assert.equal(first.lastEdited, '2026-02-01T10:00:00.000Z');
    assert.equal(first.thumbnail, PLACEHOLDER_THUMBNAIL);
    assert.equal(first.editorUrl, `${VID_EDITOR_ROUTE}/p1`);

    const second = list.find((project) => project.id === 'p2');
    assert.equal(second.duration, 30);
    assert.deepEqual(second.tags, ['release']);
    assert.equal(second.lastEdited, '2026-01-20T12:30:00.000Z');

    const third = list.find((project) => project.id === 'p3');
    assert.equal(third.duration, 0);
    assert.deepEqual(third.tags, []);
  });

  it('filters the library by name and tag', () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });

    assert.equal(service.listProjects({ q: 'release' }).length, 1);
    assert.equal(service.listProjects({ q: 'release' })[0].id, 'p2');
    assert.equal(service.listProjects({ tag: 'tutorial' }).length, 1);
    assert.equal(service.listProjects({ tag: 'tutorial' })[0].id, 'p1');
    assert.equal(service.listProjects({ q: 'nothing-matches' }).length, 0);
  });

  it('deleting a project removes it from the library', () => {
    const library = mockLibrary(MEDIA_ROWS);
    const projects = mockProjects(THREE_PROJECTS);
    const service = createLibraryService({ library, projects });

    assert.equal(service.listProjects().length, 3);
    assert.equal(service.deleteProject('p1'), true);

    const list = service.listProjects();
    assert.equal(list.length, 2);
    assert.equal(list.some((project) => project.id === 'p1'), false);
    assert.equal(service.getProject('p1'), null);
    // The media rows of the deleted project are removed too.
    assert.equal(library.state.find((row) => row.id === 'm1').deleted_at != null, true);
  });

  it('deleting an unknown project reports false', () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });
    assert.equal(service.deleteProject('nope'), false);
  });

  it('getProject returns the project with its renders', () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });

    const project = service.getProject('p1');
    assert.ok(project);
    assert.equal(project.id, 'p1');
    assert.ok(Array.isArray(project.renders));
    assert.ok(project.renders.length >= 1);
    assert.ok(project.renders.some((render) => render.id === 'm1'));
  });
});

describe('US0308 Vid library routes', () => {
  const store = {
    getSession: (token) => (token === 'good' ? { id: 'a1', role: 'owner' } : null),
  };
  const authCookie = `${SESSION_COOKIE}=good`;

  function makeHandler(service) {
    return createVidLibraryRoutes({ service, store });
  }

  it('GET /vid/library returns the project list', async () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });
    const handler = makeHandler(service);
    const res = mockRes();

    await handler({
      method: 'GET',
      url: `${VID_LIBRARY_PREFIX}`,
      headers: { host: 'localhost', cookie: authCookie },
    }, res);

    assert.equal(res.statusCode, 200);
    const payload = res.json();
    assert.equal(payload.total, 3);
    assert.equal(payload.projects.length, 3);
    assert.equal(payload.projects[0].thumbnail, PLACEHOLDER_THUMBNAIL);
  });

  it('GET /vid/library/:id returns the project with renders', async () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });
    const handler = makeHandler(service);
    const res = mockRes();

    await handler({
      method: 'GET',
      url: `${VID_LIBRARY_PREFIX}/p1`,
      headers: { host: 'localhost', cookie: authCookie },
    }, res);

    assert.equal(res.statusCode, 200);
    const payload = res.json();
    assert.equal(payload.project.id, 'p1');
    assert.equal(payload.project.name, 'Onboarding tutorial');
    assert.ok(Array.isArray(payload.project.renders));
    assert.ok(payload.project.renders.length >= 1);
  });

  it('GET /vid/library/:id returns 404 for an unknown project', async () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });
    const handler = makeHandler(service);
    const res = mockRes();

    await handler({
      method: 'GET',
      url: `${VID_LIBRARY_PREFIX}/missing`,
      headers: { host: 'localhost', cookie: authCookie },
    }, res);

    assert.equal(res.statusCode, 404);
  });

  it('DELETE /vid/library/:id removes the project', async () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });
    const handler = makeHandler(service);
    const res = mockRes();

    await handler({
      method: 'DELETE',
      url: `${VID_LIBRARY_PREFIX}/p2`,
      headers: { host: 'localhost', cookie: authCookie },
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.json().deleted, true);
    assert.equal(service.listProjects().length, 2);
  });

  it('requires a session', async () => {
    const service = createLibraryService({
      library: mockLibrary(MEDIA_ROWS),
      projects: mockProjects(THREE_PROJECTS),
    });
    const handler = makeHandler(service);
    const res = mockRes();

    await handler({
      method: 'GET',
      url: `${VID_LIBRARY_PREFIX}`,
      headers: { host: 'localhost' },
    }, res);

    assert.equal(res.statusCode, 401);
  });
});
