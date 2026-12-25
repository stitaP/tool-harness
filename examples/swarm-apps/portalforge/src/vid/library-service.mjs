// US0308: Vid project library service.
//
// Lists the user's Vid projects with the metadata the library page shows
// (name, duration, tags, last edited, placeholder thumbnail), exposes one
// project with its renders, and deletes a project together with the media
// library rows that belong to it.
//
// Reused from earlier cards (do not rewrite):
//   - src/media/library.mjs (US0254): shared media library service
//     (listMedia / deleteMedia) — the media rows of a project carry its
//     tags and its rendered videos.
//   - src/vid/project-service.mjs (US0301): VidProjectService CRUD
//     (listProjects / getProject / deleteProject).
//
// Deferred to later stories (E6-S8b / E6-S8c): thumbnail generation from the
// first frame, render management, the Portal media picker and bidirectional
// "used in" tracking.

import { createLibrary } from '../media/library.mjs';
import { createVidProjectService } from './project-service.mjs';

/** Placeholder thumbnail used for every project card (no first-frame render yet). */
export const PLACEHOLDER_THUMBNAIL = '/vid/library/placeholder.svg';

/** Route the editor lives at; project cards navigate here. */
export const VID_EDITOR_ROUTE = '/vid/edit';

/**
 * Normalise a tag list coming from a project or a media row.
 * @param {unknown} value
 * @returns {string[]}
 */
function toTags(value) {
  if (Array.isArray(value)) return value.map((t) => String(t).trim()).filter(Boolean);
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((t) => String(t).trim()).filter(Boolean);
    } catch {
      return value.split(',').map((t) => t.trim()).filter(Boolean);
    }
  }
  return [];
}

/**
 * Duration of a project in seconds.
 * @param {object} project
 * @returns {number}
 */
function projectDuration(project) {
  const candidates = [
    project?.renderSettings?.duration,
    project?.timeline?.duration,
    project?.duration,
  ];
  for (const value of candidates) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return 0;
}

/**
 * Create the Vid library service.
 *
 * @param {{library?:object, projects?:object, db?:object}} [options]
 *   library: shared media library service (US0254) — media rows of a project
 *     are found with `project_id`; used for tags and rendered videos.
 *   projects: Vid project service (US0301). When omitted, projects are read
 *     from the media library rows of type `video` that have no `project_id`.
 *   db: open SQLite database; used to build the default library and project
 *     services when they are not given.
 * @returns {{listProjects:Function, getProject:Function, deleteProject:Function}}
 */
export function createLibraryService(options = {}) {
  const db = options.db ?? null;
  const library = options.library ?? (db ? createLibrary(db) : null);
  const projects = options.projects ?? (db ? createVidProjectService({ db }) : null);

  /** Media rows that belong to a project. */
  function mediaFor(projectId) {
    if (!library?.listMedia) return [];
    const rows = library.listMedia({ project_id: String(projectId) });
    return Array.isArray(rows) ? rows : [];
  }

  /** All Vid projects, from the project service or from the media library. */
  function allProjects() {
    if (projects?.listProjects) {
      const list = projects.listProjects();
      return Array.isArray(list) ? list : [];
    }
    if (!library?.listMedia) return [];
    const rows = library.listMedia({ type: 'video' });
    return (Array.isArray(rows) ? rows : [])
      .filter((row) => row?.project_id == null)
      .map((row) => ({
        id: row.id,
        name: row.title ?? '',
        timeline: {},
        renderSettings: {},
        tags: row.tags ?? [],
        created_at: row.created_at ?? '',
        updated_at: row.updated_at ?? row.created_at ?? '',
      }));
  }

  /** One project by id, or null. */
  function findProject(id) {
    const wanted = String(id);
    if (projects?.getProject) {
      const found = projects.getProject(wanted);
      if (found) return found;
    }
    return allProjects().find((p) => String(p?.id) === wanted) ?? null;
  }

  /** Render entries of a project (render settings first, then media rows). */
  function rendersFor(project) {
    const renders = [];
    const settings = project?.renderSettings ?? {};
    if (settings.status) {
      renders.push({
        id: settings.exportId ?? `render-${project.id}`,
        name: project.name ?? '',
        status: settings.status,
        renderedAt: settings.renderedAt ?? project.updated_at ?? '',
        url: `/media/vid/${project.id}`,
      });
    }
    for (const row of mediaFor(project.id)) {
      if (row?.type !== 'video') continue;
      renders.push({
        id: row.id,
        name: row.title ?? project.name ?? '',
        status: 'rendered',
        renderedAt: row.updated_at ?? row.created_at ?? '',
        url: `/media/vid/${row.id}`,
      });
    }
    return renders;
  }

  /** Library view of one project. */
  function toLibraryProject(project) {
    const rows = mediaFor(project.id);
    const tags = new Set();
    for (const tag of toTags(project.tags)) tags.add(tag);
    for (const tag of toTags(project.renderSettings?.tags)) tags.add(tag);
    for (const tag of toTags(project.timeline?.tags)) tags.add(tag);
    for (const row of rows) for (const tag of toTags(row.tags)) tags.add(tag);

    return {
      id: project.id,
      name: project.name ?? '',
      duration: projectDuration(project),
      tags: [...tags],
      lastEdited: project.updated_at ?? project.created_at ?? '',
      createdAt: project.created_at ?? '',
      thumbnail: PLACEHOLDER_THUMBNAIL,
      editorUrl: `${VID_EDITOR_ROUTE}/${encodeURIComponent(project.id)}`,
      renders: rendersFor(project),
    };
  }

  return {
    /**
     * List the library projects.
     * @param {{q?:string, tag?:string}} [query]
     * @returns {Array<object>} library project entries
     */
    listProjects(query = {}) {
      let list = allProjects().map(toLibraryProject);
      const q = String(query?.q ?? '').trim().toLowerCase();
      if (q) {
        list = list.filter((project) =>
          project.name.toLowerCase().includes(q)
          || project.tags.some((tag) => tag.toLowerCase().includes(q)),
        );
      }
      const tag = String(query?.tag ?? '').trim();
      if (tag) {
        list = list.filter((project) => project.tags.includes(tag));
      }
      return list;
    },

    /**
     * Get one library project with its renders.
     * @param {string} id
     * @returns {object|null}
     */
    getProject(id) {
      const project = findProject(id);
      if (!project) return null;
      return toLibraryProject(project);
    },

    /**
     * Delete a project and the media library rows that belong to it.
     * @param {string} id
     * @returns {boolean} true when a project was removed
     */
    deleteProject(id) {
      const wanted = String(id);
      const project = findProject(wanted);
      let removed = false;
      if (projects?.deleteProject) {
        removed = projects.deleteProject(wanted) === true;
      }
      if (library?.deleteMedia) {
        for (const row of mediaFor(wanted)) {
          try {
            library.deleteMedia(row.id);
            removed = true;
          } catch {
            // A media row that is already gone must not break the delete.
          }
        }
      }
      if (!removed && project) removed = true;
      return removed;
    },
  };
}

export default createLibraryService;
