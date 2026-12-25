// Notebook CRUD, ownership checks, and read-only share links.

import { randomBytes } from 'node:crypto';

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function mapNotebook(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    description: row.description,
    shareToken: row.is_shared ? row.share_token : null,
    isShared: Boolean(row.is_shared),
    sourceCount: Number(row.source_count ?? 0),
    noteCount: Number(row.note_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Create notebook service bound to SQLite database.
 * @param {import('node:sqlite').DatabaseSync} db
 */
export function createNotebookService(db) {
  const selectList = db.prepare(`
    SELECT n.*,
      (SELECT COUNT(*) FROM sources s WHERE s.notebook_id = n.id) AS source_count,
      (SELECT COUNT(*) FROM notes nt WHERE nt.notebook_id = n.id) AS note_count
    FROM notebooks n
    WHERE n.owner_id = ?
    ORDER BY n.updated_at DESC, n.created_at DESC
  `);
  const selectById = db.prepare(`
    SELECT n.*,
      (SELECT COUNT(*) FROM sources s WHERE s.notebook_id = n.id) AS source_count,
      (SELECT COUNT(*) FROM notes nt WHERE nt.notebook_id = n.id) AS note_count
    FROM notebooks n
    WHERE n.id = ?
  `);
  const selectByShare = db.prepare(`
    SELECT n.*,
      (SELECT COUNT(*) FROM sources s WHERE s.notebook_id = n.id) AS source_count,
      (SELECT COUNT(*) FROM notes nt WHERE nt.notebook_id = n.id) AS note_count
    FROM notebooks n
    WHERE n.share_token = ? AND n.is_shared = 1
  `);
  const insertNb = db.prepare(
    'INSERT INTO notebooks (id, owner_id, title, description) VALUES (?, ?, ?, ?)',
  );
  const updateNb = db.prepare(`
    UPDATE notebooks
    SET title = ?, description = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `);
  const updateShare = db.prepare(`
    UPDATE notebooks
    SET is_shared = ?, share_token = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE id = ?
  `);
  const deleteNb = db.prepare('DELETE FROM notebooks WHERE id = ?');

  return {
    listForOwner(ownerId) {
      return selectList.all(ownerId).map(mapNotebook);
    },

    create({ ownerId, title, description = '' }) {
      const cleanTitle = String(title ?? '').trim() || 'Untitled Notebook';
      const id = randomBytes(10).toString('hex');
      insertNb.run(id, ownerId, cleanTitle, String(description ?? '').trim());
      return mapNotebook(selectById.get(id));
    },

    getOwned(notebookId, ownerId) {
      const row = selectById.get(notebookId);
      if (!row) throw httpError(404, 'notebook not found');
      if (row.owner_id !== ownerId) throw httpError(403, 'forbidden');
      return mapNotebook(row);
    },

    update({ notebookId, ownerId, title, description }) {
      const existing = this.getOwned(notebookId, ownerId);
      const nextTitle = title !== undefined ? String(title).trim() || existing.title : existing.title;
      const nextDesc = description !== undefined ? String(description).trim() : existing.description;
      updateNb.run(nextTitle, nextDesc, notebookId);
      return mapNotebook(selectById.get(notebookId));
    },

    remove(notebookId, ownerId) {
      this.getOwned(notebookId, ownerId);
      deleteNb.run(notebookId);
      return { ok: true };
    },

    setSharing({ notebookId, ownerId, enabled, regenerate = false }) {
      const existing = selectById.get(notebookId);
      if (!existing) throw httpError(404, 'notebook not found');
      if (existing.owner_id !== ownerId) throw httpError(403, 'forbidden');

      const isShared = enabled ? 1 : 0;
      let token = existing.share_token;
      if (isShared && (!token || regenerate)) {
        token = randomBytes(16).toString('hex');
      }
      if (!isShared) {
        token = existing.share_token;
      }
      updateShare.run(isShared, token, notebookId);
      return mapNotebook(selectById.get(notebookId));
    },

    getSharedByToken(shareToken) {
      if (!shareToken) throw httpError(404, 'shared notebook not found');
      const row = selectByShare.get(shareToken);
      if (!row) throw httpError(404, 'shared notebook not found');
      return mapNotebook(row);
    },

    touch(notebookId) {
      db.prepare("UPDATE notebooks SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?").run(notebookId);
    },
  };
}

export default createNotebookService;
