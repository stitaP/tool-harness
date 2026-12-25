// Grounded LLM adapter with deterministic synthesis (default/tests)
// and optional OpenAI-compatible remote endpoint.

import { tokenize } from '../rag/chunker.mjs';

function splitSentences(text) {
  return String(text ?? '')
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18);
}

function buildFollowups(passages, question) {
  const qLower = String(question ?? '').toLowerCase();
  const headings = [...new Set(passages.map((p) => p.heading).filter(Boolean))];
  const suggestions = [];

  for (const h of headings) {
    if (!qLower.includes(h.toLowerCase()) && suggestions.length < 2) {
      suggestions.push(`What do the sources say about ${h}?`);
    }
  }
  const sourceTitles = [...new Set(passages.map((p) => p.sourceTitle).filter(Boolean))];
  for (const title of sourceTitles) {
    if (suggestions.length < 3) {
      suggestions.push(`Summarize the key evidence in ${title}.`);
    }
  }
  if (suggestions.length === 0) {
    suggestions.push('What are the main dates and milestones in these sources?');
  }
  return suggestions.slice(0, 3);
}

/**
 * Deterministic grounded synthesis over retrieved passages.
 * Never fabricates claims outside the passages and refuses when sources do not answer.
 */
function deterministicAnswer({ question, passages }) {
  if (!Array.isArray(passages) || passages.length === 0) {
    return {
      grounded: false,
      answer: 'The included sources in this notebook do not contain information to answer that question.',
      citations: [],
      followups: [],
    };
  }

  const qTerms = [...new Set(tokenize(question))];
  const candidates = [];

  passages.forEach((passage, idx) => {
    const sentences = splitSentences(passage.text);
    const list = sentences.length > 0 ? sentences : [passage.text.trim()];
    for (const sentence of list) {
      const sTerms = new Set(tokenize(sentence));
      const overlap = qTerms.filter((t) => sTerms.has(t)).length;
      const headingTerms = new Set(tokenize(passage.heading || ''));
      const headingOverlap = qTerms.filter((t) => headingTerms.has(t)).length;
      const coverage = qTerms.length > 0 ? (overlap + headingOverlap * 0.5) / qTerms.length : 0;
      const sentenceScore = coverage * 2 + passage.score * 0.5;
      candidates.push({
        passageIdx: idx,
        passage,
        sentence,
        overlap: overlap + headingOverlap,
        coverage,
        sentenceScore,
      });
    }
  });

  candidates.sort((a, b) => b.sentenceScore - a.sentenceScore);
  const best = candidates[0];
  const topVector = Math.max(...passages.map((p) => p.vectorScore ?? 0));

  // If no question terms appear in any passage and vector similarity is weak, decline cleanly.
  if (!best || (qTerms.length > 0 && best.overlap === 0 && topVector < 0.28)) {
    return {
      grounded: false,
      answer: 'The included sources do not answer this question.',
      citations: [],
      followups: buildFollowups(passages, question),
    };
  }

  const selected = [];
  const seenSentences = new Set();
  const usedPassageIndices = [];
  const passageToCitationNum = new Map();

  for (const item of candidates) {
    if (selected.length >= 4) break;
    if (item.overlap === 0 && selected.length >= 1) continue;
    const norm = item.sentence.toLowerCase();
    if (seenSentences.has(norm)) continue;
    seenSentences.add(norm);

    let citeNum = passageToCitationNum.get(item.passageIdx);
    if (!citeNum) {
      usedPassageIndices.push(item.passageIdx);
      citeNum = usedPassageIndices.length;
      passageToCitationNum.set(item.passageIdx, citeNum);
    }
    selected.push({ text: item.sentence, citeNum });
  }

  const answer = selected
    .map((s) => {
      const clean = s.text.replace(/\s+/g, ' ').trim();
      const withoutPeriod = clean.endsWith('.') ? clean.slice(0, -1) : clean;
      return `${withoutPeriod} [${s.citeNum}].`;
    })
    .join(' ');

  return {
    grounded: true,
    answer,
    usedPassageIndices,
    followups: buildFollowups(passages, question),
  };
}

function stripThinking(text) {
  return String(text ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

function renumberCitations(answerText, passages) {
  const usedPassageIndices = [];
  const oldToNew = new Map();
  const cleaned = answerText.replace(/\[(\d+)\]/g, (full, numStr) => {
    const oldIdx = Number(numStr) - 1;
    if (oldIdx < 0 || oldIdx >= passages.length) return full;
    if (!oldToNew.has(oldIdx)) {
      usedPassageIndices.push(oldIdx);
      oldToNew.set(oldIdx, usedPassageIndices.length);
    }
    return `[${oldToNew.get(oldIdx)}]`;
  });
  return { cleaned, usedPassageIndices };
}

/**
 * Create an LLM adapter (deterministic local synthesis or OpenAI-compatible remote API).
 * @param {{ mode?: 'deterministic'|'remote', endpoint?: string, apiKey?: string, model?: string, fetchImpl?: typeof fetch }} [options]
 */
export function createLlmAdapter(options = {}) {
  const mode = options.mode ?? process.env.SOURCEMIND_LLM_MODE ?? 'deterministic';
  const endpoint = options.endpoint ?? process.env.SOURCEMIND_LLM_ENDPOINT ?? 'http://127.0.0.1:8081/v1/chat/completions';
  const apiKey = options.apiKey ?? process.env.SOURCEMIND_LLM_API_KEY ?? '';
  const model = options.model ?? process.env.SOURCEMIND_LLM_MODEL ?? 'sourcemind-qwen3.5-4b';
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function answerGrounded({ question, passages, history = [] }) {
    if (mode === 'remote' && endpoint && typeof fetchImpl === 'function') {
      if (!Array.isArray(passages) || passages.length === 0) {
        return {
          grounded: false,
          answer: 'The included sources in this notebook do not contain information to answer that question.',
          usedPassageIndices: [],
          followups: [],
        };
      }

      const contextBlock = passages
        .map((p, i) => `[${i + 1}] Source: ${p.sourceTitle}${p.heading ? ` | Section: ${p.heading}` : ''}\n${p.text}`)
        .join('\n\n---\n\n');

      const messages = [
        {
          role: 'system',
          content: [
            'You are SourceMind, a highly accurate company knowledge & engineering assistant grounded strictly in the provided source passages.',
            'Rules:',
            '1. Answer ONLY using facts, parameters, schemas, XQL tags, and REST API endpoints present in the numbered passages [1]..[N].',
            '2. Cite every factual statement inline using [1], [2], etc. matching the passage number.',
            '3. When the user asks for an XQL query or API request, output a complete, runnable XQL XML (<Query type="XQL">...</Query>) or HTTP/JSON API request inside fenced code blocks using exact tag names, attributes, endpoints, and parameter names from the passages.',
            '4. If the passages do not contain enough information to answer, clearly state: "The included sources do not contain enough information to answer this question."',
          ].join('\n'),
        },
        ...history.slice(-4).map((m) => ({ role: m.role, content: m.content })),
        {
          role: 'user',
          content: `Source Passages:\n\n${contextBlock}\n\nQuestion: ${question}`,
        },
      ];

      const headers = { 'content-type': 'application/json' };
      if (apiKey) headers.authorization = `Bearer ${apiKey}`;

      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.1,
          max_tokens: 1400,
          chat_template_kwargs: { enable_thinking: false },
        }),
      });
      if (!res.ok) {
        throw new Error(`Remote LLM failed with HTTP ${res.status}`);
      }
      const payload = await res.json();
      const raw = stripThinking(payload.choices?.[0]?.message?.content ?? '');

      const declined = /\b(do not contain|not mentioned in the|cannot answer from the|sources do not answer)\b/i.test(raw);
      const { cleaned, usedPassageIndices } = renumberCitations(raw, passages);

      return {
        grounded: !declined && (usedPassageIndices.length > 0 || raw.length > 0),
        answer: cleaned,
        usedPassageIndices: declined ? [] : usedPassageIndices,
        followups: buildFollowups(passages, question),
        engagement: payload.rie_engagement ?? null,
      };
    }

    return deterministicAnswer({ question, passages });
  }

  return {
    mode,
    answerGrounded,
  };
}

export default { createLlmAdapter };
