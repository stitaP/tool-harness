// SourceMind API router wiring auth, notebooks, sharing, sources, chat, notes, and audio overviews.

import { SESSION_COOKIE } from '../auth/accounts.mjs';
import {
  clearSessionCookie,
  isSecureRequest,
  parseCookies,
  resolveAccount,
  sessionCookie,
} from '../auth/middleware.mjs';
import { clientKey, createRateLimiter } from '../auth/rate-limit.mjs';
import {
  appendCookie,
  readJsonBody,
  readMultipartBody,
  sendError,
  sendJson,
  serveAudioRange,
} from './http.mjs';

function inferKindFromFilename(filename = '') {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pptx')) return 'pptx';
  if (lower.endsWith('.vtt') || lower.endsWith('.srt') || lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.m4a')) {
    return 'audio';
  }
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'web';
  return 'text';
}

export function createApiHandler({
  accounts,
  notebooks,
  sources,
  chat,
  notes,
  audio,
  feedback,
  evals,
  eventHub,
  limiter = createRateLimiter(),
}) {
  function requireUser(req) {
    const account = resolveAccount(req, accounts);
    if (!account) {
      const err = new Error('not authenticated');
      err.status = 401;
      throw err;
    }
    return account;
  }

  function checkLimit(req, res, endpoint) {
    const key = `${clientKey(req)}:${endpoint}`;
    if (limiter.check(key)) return true;
    sendJson(res, 429, { error: 'too many requests, try again later' });
    return false;
  }

  return async function handleApi(req, res) {
    const url = new URL(req.url ?? '/', `http://${req.headers?.host || 'localhost'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    try {
      if (method === 'GET' && pathname === '/healthz') {
        return sendJson(res, 200, { ok: true, service: 'sourcemind' });
      }

      if (method === 'GET' && pathname === '/api/events') {
        return eventHub.handleRequest(req, res);
      }

      // --- Auth routes ---
      if (method === 'POST' && pathname === '/api/auth/signup') {
        if (!checkLimit(req, res, 'signup')) return;
        const body = await readJsonBody(req);
        const account = accounts.signup(body.email, body.password, body.displayName);
        const { token } = accounts.createSession(account.id);
        appendCookie(res, sessionCookie(token, { secure: isSecureRequest(req) }));
        return sendJson(res, 201, { account });
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        if (!checkLimit(req, res, 'login')) return;
        const body = await readJsonBody(req);
        const account = accounts.login(body.email, body.password);
        if (!account) return sendJson(res, 401, { error: 'invalid email or password' });
        const { token } = accounts.createSession(account.id);
        appendCookie(res, sessionCookie(token, { secure: isSecureRequest(req) }));
        return sendJson(res, 200, { account });
      }

      if (method === 'POST' && pathname === '/api/auth/guest') {
        const body = await readJsonBody(req);
        const account = accounts.createGuest(body.displayName || 'Researcher');
        const { token } = accounts.createSession(account.id);
        appendCookie(res, sessionCookie(token, { secure: isSecureRequest(req) }));
        return sendJson(res, 201, { account });
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        const cookies = parseCookies(req.headers?.cookie);
        accounts.logout(cookies[SESSION_COOKIE]);
        appendCookie(res, clearSessionCookie({ secure: isSecureRequest(req) }));
        return sendJson(res, 200, { ok: true });
      }

      if (method === 'GET' && pathname === '/api/auth/me') {
        const account = resolveAccount(req, accounts);
        if (!account) return sendJson(res, 401, { error: 'not authenticated' });
        return sendJson(res, 200, { account });
      }

      // --- Public read-only shared notebook routes ---
      let m = pathname.match(/^\/api\/shared\/([^/]+)$/);
      if (m && method === 'GET') {
        const token = decodeURIComponent(m[1]);
        const nb = notebooks.getSharedByToken(token);
        return sendJson(res, 200, {
          readOnly: true,
          notebook: nb,
          sources: sources.list(nb.id),
          chat: chat.listHistory(nb.id),
          notes: notes.list(nb.id),
          audioOverviews: audio.list(nb.id),
          feedback: feedback ? feedback.list(nb.id) : [],
        });
      }

      m = pathname.match(/^\/api\/shared\/([^/]+)\/feedback$/);
      if (m && method === 'POST' && feedback) {
        const token = decodeURIComponent(m[1]);
        const nb = notebooks.getSharedByToken(token);
        const body = await readJsonBody(req);
        return sendJson(res, 201, feedback.record(nb.id, body));
      }

      m = pathname.match(/^\/api\/shared\/([^/]+)\/sources\/([^/]+)$/);
      if (m && method === 'GET') {
        const token = decodeURIComponent(m[1]);
        const nb = notebooks.getSharedByToken(token);
        const src = sources.get(nb.id, m[2]);
        const chunks = sources.getChunks(nb.id, m[2]);
        return sendJson(res, 200, { source: src, chunks });
      }

      // --- Audio MP3 streaming (supports owner OR shared token) ---
      m = pathname.match(/^\/api\/audio\/([^/]+)\/file$/);
      if (m && (method === 'GET' || method === 'HEAD')) {
        const overview = audio.get(m[1]);
        const shareToken = url.searchParams.get('share');
        let authorized = false;
        if (shareToken) {
          const sharedNb = notebooks.getSharedByToken(shareToken);
          authorized = sharedNb.id === overview.notebookId;
        }
        if (!authorized) {
          const account = requireUser(req);
          notebooks.getOwned(overview.notebookId, account.id);
        }
        const filePath = audio.getFile(overview.id);
        return await serveAudioRange(req, res, filePath);
      }

      // --- Notebook CRUD ---
      if (pathname === '/api/notebooks' && method === 'GET') {
        const account = requireUser(req);
        return sendJson(res, 200, { notebooks: notebooks.listForOwner(account.id) });
      }

      if (pathname === '/api/notebooks' && method === 'POST') {
        const account = requireUser(req);
        const body = await readJsonBody(req);
        const nb = notebooks.create({
          ownerId: account.id,
          title: body.title,
          description: body.description,
        });
        return sendJson(res, 201, { notebook: nb });
      }

      m = pathname.match(/^\/api\/notebooks\/([^/]+)$/);
      if (m) {
        const account = requireUser(req);
        const nbId = m[1];
        if (method === 'GET') {
          const nb = notebooks.getOwned(nbId, account.id);
          return sendJson(res, 200, {
            notebook: nb,
            sources: sources.list(nb.id),
            chat: chat.listHistory(nb.id),
            notes: notes.list(nb.id),
            audioOverviews: audio.list(nb.id),
            feedback: feedback ? feedback.list(nb.id) : [],
          });
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const nb = notebooks.update({
            notebookId: nbId,
            ownerId: account.id,
            title: body.title,
            description: body.description,
          });
          return sendJson(res, 200, { notebook: nb });
        }
        if (method === 'DELETE') {
          return sendJson(res, 200, notebooks.remove(nbId, account.id));
        }
      }

      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/share$/);
      if (m && method === 'POST') {
        const account = requireUser(req);
        const body = await readJsonBody(req);
        const nb = notebooks.setSharing({
          notebookId: m[1],
          ownerId: account.id,
          enabled: Boolean(body.enabled),
          regenerate: Boolean(body.regenerate),
        });
        return sendJson(res, 200, { notebook: nb });
      }

      // --- Sources ---
      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/sources$/);
      if (m) {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        if (method === 'GET') {
          return sendJson(res, 200, { sources: sources.list(nb.id) });
        }
        if (method === 'POST') {
          const ctype = String(req.headers?.['content-type'] ?? '');
          let input;
          let streamId = null;

          if (ctype.includes('multipart/form-data')) {
            const { fields, files } = await readMultipartBody(req);
            streamId = fields.streamId || null;
            const file = files.file;
            const transcriptFile = files.transcriptFile;
            const kind = fields.kind || inferKindFromFilename(file?.filename || '');
            input = {
              kind,
              title: fields.title || file?.filename || '',
              filename: file?.filename || fields.filename || '',
              buffer: file?.buffer ?? null,
              content: fields.content || '',
              url: fields.url || '',
              html: fields.html || '',
              transcript: transcriptFile ? transcriptFile.buffer.toString('utf8') : (fields.transcript || ''),
            };
            if (kind === 'text' && !input.content && file?.buffer) {
              input.content = file.buffer.toString('utf8');
            }
            if (kind === 'web' && !input.html && !input.url && file?.buffer) {
              input.html = file.buffer.toString('utf8');
            }
            if (kind === 'audio' && !input.transcript && file?.buffer) {
              const name = (file.filename || '').toLowerCase();
              if (name.endsWith('.vtt') || name.endsWith('.srt') || name.endsWith('.txt') || name.endsWith('.json')) {
                input.transcript = file.buffer.toString('utf8');
              }
            }
          } else {
            const body = await readJsonBody(req);
            streamId = body.streamId || null;
            input = {
              kind: body.kind,
              title: body.title,
              content: body.content,
              buffer: body.base64 ? Buffer.from(body.base64, 'base64') : null,
              filename: body.filename,
              url: body.url,
              html: body.html,
              transcript: body.transcript,
            };
          }

          const created = await sources.add(nb.id, input, (ev) => {
            eventHub.sendTo(streamId, 'source-progress', ev);
          });
          return sendJson(res, 201, { source: created });
        }
      }

      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/sources\/([^/]+)$/);
      if (m) {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        const sourceId = m[2];
        if (method === 'GET') {
          const source = sources.get(nb.id, sourceId);
          const chunks = sources.getChunks(nb.id, sourceId);
          return sendJson(res, 200, { source, chunks });
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const updated = sources.setIncluded(nb.id, sourceId, Boolean(body.included));
          return sendJson(res, 200, { source: updated });
        }
        if (method === 'DELETE') {
          return sendJson(res, 200, sources.remove(nb.id, sourceId));
        }
      }

      // --- Grounded Chat ---
      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/chat$/);
      if (m) {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        if (method === 'GET') {
          return sendJson(res, 200, { messages: chat.listHistory(nb.id) });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const result = await chat.ask(nb.id, body.question, (ev) => {
            eventHub.sendTo(body.streamId, 'chat-progress', ev);
          });
          return sendJson(res, 201, result);
        }
        if (method === 'DELETE') {
          return sendJson(res, 200, chat.clearHistory(nb.id));
        }
      }

      // --- Notes & Mind Map ---
      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/notes$/);
      if (m && method === 'GET') {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        return sendJson(res, 200, { notes: notes.list(nb.id) });
      }

      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/notes\/generate$/);
      if (m && method === 'POST') {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        const body = await readJsonBody(req);
        const note = notes.generate(nb.id, body.kind);
        return sendJson(res, 201, { note });
      }

      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/notes\/pin$/);
      if (m && method === 'POST') {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        const body = await readJsonBody(req);
        const note = notes.pin(nb.id, body);
        return sendJson(res, 201, { note });
      }

      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/notes\/([^/]+)$/);
      if (m && method === 'DELETE') {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        return sendJson(res, 200, notes.remove(nb.id, m[2]));
      }

      // --- Training Review Feedback ---
      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/feedback$/);
      if (m && feedback) {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        if (method === 'GET') {
          return sendJson(res, 200, { feedback: feedback.list(nb.id) });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          return sendJson(res, 201, feedback.record(nb.id, body));
        }
      }

      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/feedback\/([^/]+)$/);
      if (m && method === 'DELETE' && feedback) {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        return sendJson(res, 200, feedback.remove(nb.id, m[2]));
      }

      if (pathname === '/api/feedback/export' && method === 'GET' && feedback) {
        const account = requireUser(req);
        const nbId = url.searchParams.get('notebookId');
        if (nbId) notebooks.getOwned(nbId, account.id);
        return sendJson(res, 200, feedback.exportJsonl(nbId || null));
      }

      // --- LLM Evaluation & Dataset Studio ---
      if (pathname === '/api/evals' && evals) {
        if (method === 'GET') {
          return sendJson(res, 200, evals.list({
            verdict: url.searchParams.get('verdict') || '',
            questionType: url.searchParams.get('questionType') || '',
            expertSkill: url.searchParams.get('expertSkill') || '',
            batchName: url.searchParams.get('batchName') || '',
            q: url.searchParams.get('q') || '',
          }));
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const items = Array.isArray(body.items) ? body.items : [body];
          return sendJson(res, 201, evals.recordBatch(items));
        }
      }

      if (pathname === '/api/evals/export' && method === 'GET' && evals) {
        const scope = url.searchParams.get('scope') === 'all' ? 'all' : 'needs_fix';
        return sendJson(res, 200, evals.exportDataset({ scope }));
      }

      if (pathname === '/api/evals/ask-model' && method === 'POST') {
        const body = await readJsonBody(req);
        const question = String(body.question ?? '').trim();
        if (!question) return sendJson(res, 400, { error: 'question is required' });
        const endpoint = process.env.SOURCEMIND_LLM_ENDPOINT || 'http://127.0.0.1:8081/v1/chat/completions';
        const r = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: process.env.SOURCEMIND_LLM_MODEL || 'Qwen3-4B-Q8_0',
            messages: [{ role: 'user', content: question }],
            temperature: 0.0,
            max_tokens: 400,
            chat_template_kwargs: { enable_thinking: false },
          }),
        });
        if (!r.ok) return sendJson(res, 502, { error: `Model server returned HTTP ${r.status}` });
        const data = await r.json();
        return sendJson(res, 200, {
          answer: data.choices?.[0]?.message?.content ?? '',
          engagement: data.rie_engagement ?? null,
          timings: data.timings ?? null,
        });
      }

      m = pathname.match(/^\/api\/evals\/([^/]+)$/);
      if (m && evals) {
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, evals.review(m[1], body));
        }
        if (method === 'DELETE') {
          return sendJson(res, 200, evals.remove(m[1]));
        }
      }

      // --- Audio Overview ---
      m = pathname.match(/^\/api\/notebooks\/([^/]+)\/audio$/);
      if (m) {
        const account = requireUser(req);
        const nb = notebooks.getOwned(m[1], account.id);
        if (method === 'GET') {
          return sendJson(res, 200, { audioOverviews: audio.list(nb.id) });
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const overview = await audio.generate(nb.id, {
            provider: body.provider,
            onProgress: (ev) => eventHub.sendTo(body.streamId, 'audio-progress', ev),
          });
          return sendJson(res, 201, { audioOverview: overview });
        }
      }

      return sendJson(res, 404, { error: 'Not Found' });
    } catch (err) {
      return sendError(res, err);
    }
  };
}

export default { createApiHandler };
