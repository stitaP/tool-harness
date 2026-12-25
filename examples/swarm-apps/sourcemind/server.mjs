// SourceMind HTTP server entry point: `node server.mjs --port 4707`.

import { createServer } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './src/db/database.mjs';
import { createAccounts } from './src/auth/accounts.mjs';
import { createNotebookService } from './src/notebooks/service.mjs';
import { createEmbedder } from './src/rag/embedder.mjs';
import { createLlmAdapter } from './src/llm/adapter.mjs';
import { createSourceService } from './src/sources/service.mjs';
import { createChatService } from './src/chat/service.mjs';
import { createNotesService } from './src/notes/generator.mjs';
import { createAudioService } from './src/audio/service.mjs';
import { createFeedbackService } from './src/feedback/service.mjs';
import { createEvalService } from './src/eval/service.mjs';
import { createEventHub } from './src/server/sse.mjs';
import { createStaticMiddleware } from './src/server/static.mjs';
import { createApiHandler } from './src/server/routes.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const PUBLIC_ROOT = resolve(HERE, 'public');

export function createSourceMindServer({
  dbPath,
  db: providedDb,
  publicRoot = PUBLIC_ROOT,
  mediaDir,
  ttsProvider,
  fetchImpl,
  embedder = createEmbedder({ fetchImpl }),
  llm = createLlmAdapter({ fetchImpl }),
  log = console.log,
} = {}) {
  const db = providedDb ?? openDatabase(dbPath);
  const ownsDb = !providedDb;

  const accounts = createAccounts(db);
  const notebooks = createNotebookService(db);
  const sources = createSourceService(db, { embedder, fetchImpl });
  const chat = createChatService(db, { embedder, llm });
  const notes = createNotesService(db);
  const audio = createAudioService(db, { mediaDir, ttsProvider });
  const feedback = createFeedbackService(db);
  const evals = createEvalService(db);
  const eventHub = createEventHub();

  const staticMiddleware = createStaticMiddleware({ publicRoot });
  const apiHandler = createApiHandler({
    accounts,
    notebooks,
    sources,
    chat,
    notes,
    audio,
    feedback,
    evals,
    eventHub,
  });

  const server = createServer((req, res) => {
    const started = process.hrtime.bigint();
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    let statusCode = 200;
    const origWriteHead = res.writeHead.bind(res);
    res.writeHead = (code, ...rest) => {
      statusCode = Number(code) || statusCode;
      return origWriteHead(code, ...rest);
    };
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      log(`${req.method ?? 'GET'} ${url.pathname} ${statusCode} ${ms.toFixed(1)}ms`);
    });

    staticMiddleware(req, res, () => {
      apiHandler(req, res);
    });
  });

  server.sourcemind = { db, accounts, notebooks, sources, chat, notes, audio, feedback, evals, eventHub };
  server.on('close', () => {
    if (ownsDb) {
      try {
        db.close();
      } catch {
        // already closed
      }
    }
  });

  return server;
}

function parseArgs(argv) {
  let port = Number(process.env.PORT) || 4707;
  let host = process.env.HOST || '127.0.0.1';
  for (let i = 0; i < argv.length; i += 1) {
    if ((argv[i] === '--port' || argv[i] === '-p') && argv[i + 1]) {
      port = Number(argv[i + 1]);
      i += 1;
    } else if (argv[i] === '--host' && argv[i + 1]) {
      host = argv[i + 1];
      i += 1;
    }
  }
  return { port, host };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { port, host } = parseArgs(process.argv.slice(2));
  const server = createSourceMindServer();
  server.listen(port, host, () => {
    console.log(`SourceMind listening on http://${host}:${port}`);
  });
}

export default createSourceMindServer;
