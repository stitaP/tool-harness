// Config-parameter chatbot platform: `node chatbot/server.mjs [--config chatbot/config.json]`
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, makeClient } from './lib/llm.mjs';
import { loadRegistry } from './lib/registry.mjs';
import { createRouter } from './lib/router.mjs';
import { createReviewer } from './lib/review.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

export function createChatbot(cfg, { chat, reg } = {}) {
  const base = cfg.__dir ?? HERE;
  reg ??= loadRegistry(resolve(base, cfg.registry));
  chat ??= makeClient(loadEnv(cfg.envFile));
  const router = createRouter({ reg, chat, small: cfg.small, big: cfg.big });
  const reviewer = createReviewer({ reg, chat, reviewers: cfg.reviewers, outDir: resolve(base, cfg.outDir), autoAccept: cfg.autoAccept });
  async function ask(question, mode = 'auto') {
    question = String(question ?? '').trim(); if (!question) throw Object.assign(new Error('empty question'), { status: 400 });
    if (mode === 'direct') return router.direct(question);
    if (mode === 'validated') return router.validated(question);
    if (mode === 'review') { const first = await router.validated(question); const review = await reviewer.review(question, first); return { ...first, route: 'review', review, answer: review.fixedAnswer && review.status === 'verified' ? review.fixedAnswer : first.answer }; }
    return router.auto(question);
  }
  return { ask, router, reviewer, reg };
}

export function createHttpServer(bot, publicRoot = join(HERE, 'public')) {
  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  return createServer(async (req, res) => {
    try {
      if (req.method === 'POST' && req.url === '/api/chat') {
        let b = ''; for await (const c of req) b += c;
        const { question, mode } = JSON.parse(b || '{}');
        const r = await bot.ask(question, mode);
        const { rows, ...rest } = r; return json(res, 200, { ...rest, rows: (rows ?? []).map((p) => ({ name: p.name, default: p.default, needsRestart: p.needsRestart, category: p.category })) });
      }
      if (req.url === '/api/status') return json(res, 200, { parameters: bot.reg.size, files: bot.reviewer.files });
      const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
      const file = join(publicRoot, path);
      if (!file.startsWith(publicRoot) || !existsSync(file)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file));
    } catch (e) { json(res, e.status ?? 500, { error: String(e.message) }); }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--config'); const cfgPath = resolve(i > 0 ? process.argv[i + 1] : join(HERE, 'config.json'));
  const cfg = { ...JSON.parse(readFileSync(cfgPath, 'utf8')), __dir: dirname(cfgPath) };
  const bot = createChatbot(cfg);
  createHttpServer(bot).listen(cfg.port, '127.0.0.1', () => console.log(`chatbot on http://127.0.0.1:${cfg.port} (${bot.reg.size} parameters)`));
}
