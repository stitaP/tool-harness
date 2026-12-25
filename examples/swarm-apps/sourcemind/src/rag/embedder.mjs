// Embedding adapter with deterministic hashing embedder (default/tests)
// and optional remote OpenAI/Ollama-compatible HTTP adapter.

import { tokenize } from './chunker.mjs';

export const DEFAULT_DIMS = 128;

function fnv1a(str, seed = 2166136261) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function addFeature(vec, feature, weight) {
  const dims = vec.length;
  const h1 = fnv1a(feature, 2166136261);
  const h2 = fnv1a(feature, 374761393);
  const idx = h1 % dims;
  const sign = (h2 & 1) === 0 ? 1 : -1;
  vec[idx] += sign * weight;
}

/**
 * Deterministic L2-normalized feature-hashing vector over word unigrams,
 * bigrams, and 4-char subword n-grams.
 * @param {string} text
 * @param {number} [dims]
 * @returns {Float32Array}
 */
export function hashEmbed(text, dims = DEFAULT_DIMS) {
  const vec = new Float32Array(dims);
  const tokens = tokenize(text);
  const fallbackTokens = tokens.length > 0 ? tokens : String(text ?? '').toLowerCase().split(/\s+/).filter(Boolean);

  for (let i = 0; i < fallbackTokens.length; i += 1) {
    const tok = fallbackTokens[i];
    addFeature(vec, `w:${tok}`, 1.6);
    if (i + 1 < fallbackTokens.length) {
      addFeature(vec, `bg:${tok}_${fallbackTokens[i + 1]}`, 1.2);
    }
    if (tok.length >= 4) {
      for (let j = 0; j <= tok.length - 4; j += 1) {
        addFeature(vec, `c4:${tok.slice(j, j + 4)}`, 0.45);
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < dims; i += 1) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < dims; i += 1) vec[i] /= norm;
  }
  return vec;
}

export function encodeEmbedding(vec) {
  const f32 = vec instanceof Float32Array ? vec : new Float32Array(vec);
  return Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
}

export function decodeEmbedding(blob) {
  const buf = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  const copy = Buffer.from(buf);
  return new Float32Array(copy.buffer, copy.byteOffset, Math.floor(copy.byteLength / 4));
}

export function cosineSimilarity(a, b) {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

/**
 * Create an embedding adapter.
 * @param {{ provider?: 'hashing'|'remote', dims?: number, endpoint?: string, apiKey?: string, model?: string, fetchImpl?: typeof fetch }} [options]
 */
export function createEmbedder(options = {}) {
  const provider = options.provider ?? process.env.SOURCEMIND_EMBED_PROVIDER ?? 'hashing';
  const dims = Number(options.dims ?? DEFAULT_DIMS);
  const endpoint = options.endpoint ?? process.env.SOURCEMIND_EMBED_ENDPOINT ?? '';
  const apiKey = options.apiKey ?? process.env.SOURCEMIND_EMBED_API_KEY ?? '';
  const model = options.model ?? process.env.SOURCEMIND_EMBED_MODEL ?? 'text-embedding-3-small';
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function embedBatch(texts) {
    if (!Array.isArray(texts) || texts.length === 0) return [];
    if (provider === 'remote' && endpoint && typeof fetchImpl === 'function') {
      const headers = { 'content-type': 'application/json' };
      if (apiKey) headers.authorization = `Bearer ${apiKey}`;
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, input: texts }),
      });
      if (!res.ok) {
        throw new Error(`Remote embedding failed with HTTP ${res.status}`);
      }
      const data = await res.json();
      const rows = data.data ?? data.embeddings ?? [];
      return rows.map((item) => new Float32Array(Array.isArray(item) ? item : item.embedding));
    }
    return texts.map((t) => hashEmbed(t, dims));
  }

  async function embed(text) {
    const [vec] = await embedBatch([text]);
    return vec;
  }

  return {
    provider,
    dims,
    embed,
    embedBatch,
  };
}

export default { createEmbedder, hashEmbed, encodeEmbedding, decodeEmbedding, cosineSimilarity };
