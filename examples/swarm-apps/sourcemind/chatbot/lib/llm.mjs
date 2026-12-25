// Minimal OpenAI-compatible chat client plus an env loader that keeps keys in memory only.
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';

export function loadEnv(path) {
  const p = (path ?? '').replace(/^~/, homedir());
  const env = { ...process.env };
  if (p && existsSync(p)) {
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] ??= m[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

export const stripThink = (s) => String(s ?? '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s\S]*<\/think>/, '').trim();

export function parseJsonLoose(text) {
  const s = stripThink(text);
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

export function makeClient(env = process.env, fetchImpl = fetch) {
  return async function chat(ep, messages, { temperature = 0, maxTokens = ep.maxTokens ?? 400, timeoutMs = 120000 } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (ep.keyEnv) { const k = env[ep.keyEnv]; if (!k) throw new Error(`missing key variable ${ep.keyEnv}`); headers.authorization = `Bearer ${k}`; }
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(`${ep.baseUrl}/chat/completions`, { method: 'POST', headers, signal: ctl.signal, body: JSON.stringify({ model: ep.model, messages, temperature, max_tokens: maxTokens, stream: false }) });
      if (!r.ok) throw new Error(`${ep.name ?? ep.model}: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
      const j = await r.json();
      return stripThink(j.choices?.[0]?.message?.content);
    } finally { clearTimeout(t); }
  };
}
