// Audio overview generation & persistence service.

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAudioScript } from './script.mjs';
import { renderAudioOverview } from './tts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MEDIA_DIR = resolve(HERE, '../../data/audio');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function mapOverview(row) {
  if (!row) return null;
  return {
    id: row.id,
    notebookId: row.notebook_id,
    title: row.title,
    status: row.status,
    script: JSON.parse(row.script_json || '[]'),
    chapters: JSON.parse(row.chapters_json || '[]'),
    audioPath: row.audio_path,
    audioUrl: `/api/audio/${row.id}/file`,
    durationSec: Number(row.duration_sec || 0),
    createdAt: row.created_at,
  };
}

/**
 * Create audio overview service.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {{ mediaDir?: string, ttsProvider?: string }} [options]
 */
export function createAudioService(
  db,
  {
    mediaDir = process.env.SOURCEMIND_MEDIA_DIR ?? DEFAULT_MEDIA_DIR,
    ttsProvider = process.env.SOURCEMIND_TTS_PROVIDER ?? 'auto',
  } = {},
) {
  const selectByNotebook = db.prepare(
    'SELECT * FROM audio_overviews WHERE notebook_id = ? ORDER BY created_at DESC',
  );
  const selectById = db.prepare('SELECT * FROM audio_overviews WHERE id = ?');
  const insertOverview = db.prepare(`
    INSERT INTO audio_overviews (id, notebook_id, title, status, script_json, chapters_json, audio_path, duration_sec)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  return {
    list(notebookId) {
      return selectByNotebook.all(notebookId).map(mapOverview);
    },

    get(overviewId) {
      const row = selectById.get(overviewId);
      if (!row) throw httpError(404, 'audio overview not found');
      return mapOverview(row);
    },

    getFile(overviewId) {
      const item = this.get(overviewId);
      if (!item.audioPath || !existsSync(item.audioPath)) {
        throw httpError(404, 'audio file not found');
      }
      return item.audioPath;
    },

    async generate(notebookId, { provider = ttsProvider, onProgress = null } = {}) {
      const nb = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(notebookId);
      if (!nb) throw httpError(404, 'notebook not found');

      const sources = db
        .prepare('SELECT id, title, kind FROM sources WHERE notebook_id = ? AND included = 1 ORDER BY created_at ASC')
        .all(notebookId);
      if (sources.length === 0) {
        throw httpError(400, 'Include at least one source before generating an audio overview');
      }

      const chunks = db
        .prepare(`
          SELECT c.id AS chunkId, c.source_id AS sourceId, c.heading, c.text, s.title AS sourceTitle
          FROM chunks c
          JOIN sources s ON s.id = c.source_id
          WHERE c.notebook_id = ? AND s.included = 1
          ORDER BY s.created_at ASC, c.chunk_index ASC
        `)
        .all(notebookId);

      onProgress?.({ stage: 'scripting', message: 'Writing two-host conversation script...' });
      const { title, turns, chapters } = buildAudioScript({
        notebookTitle: nb.title,
        sources,
        chunks,
      });

      const id = randomBytes(10).toString('hex');
      const outputPath = join(mediaDir, `${id}.mp3`);

      onProgress?.({ stage: 'voicing', message: `Synthesizing ${turns.length} dialogue turns & mixing MP3...` });
      const rendered = await renderAudioOverview({
        title,
        turns,
        chapters,
        outputPath,
        provider,
      });

      insertOverview.run(
        id,
        notebookId,
        title,
        'ready',
        JSON.stringify(turns),
        JSON.stringify(rendered.chapters),
        rendered.outputPath,
        rendered.durationSec,
      );

      onProgress?.({ stage: 'done', overviewId: id, durationSec: rendered.durationSec });
      return this.get(id);
    },
  };
}

export default createAudioService;
