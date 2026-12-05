/**
 * Per-model API telemetry: tracks outbound calls (outcalls), inbound requests & responses (incalls),
 * token consumption rate, agent generation rate, cache hits, rate limits (429), and errors.
 * Persisted in StateDB under kind "api_telemetry" so counts survive restarts.
 */
import type { Runtime } from "./runtime.js";

export type ProviderKind = "nvidia" | "openrouter" | "local" | "anthropic" | "openai";

export interface ApiTelemetryEntry {
  key: string;
  model: string;
  base_url: string;
  provider_kind: ProviderKind;
  outcalls: number;
  outcalls_ok: number;
  rate_limited: number;
  errors: number;
  incalls_inbound: number;
  incalls_responses: number;
  incalls_tool_calls: number;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  gen_ms: number;
  prompt_ms: number;
  latency_ms_sum: number;
  last_gen_tps: number | null;
  last_consume_tps: number | null;
  last_ms: number | null;
  last_status: number | null;
  last_error: string | null;
  last_at: number | null;
}

interface RateSample { at: number; input: number; output: number }

const KIND = "api_telemetry";

export function detectProviderKind(baseUrl = "", model = ""): ProviderKind {
  const b = baseUrl.toLowerCase(), m = model.toLowerCase();
  if (b.includes("integrate.api.nvidia.com") || b.includes("nvidia.com")) return "nvidia";
  if (b.includes("openrouter.ai")) return "openrouter";
  if (b.includes("anthropic.com") || m.startsWith("claude-")) return "anthropic";
  if (/^https?:\/\/(127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])(:\d+)?/i.test(b)) return "local";
  return "openai";
}

export function telemetryKey(model: string, baseUrl = ""): string {
  const m = String(model || "unknown").trim();
  const b = String(baseUrl || "").trim().replace(/\/+$/, "");
  return b ? `${m}@@${b}` : m;
}

export class ApiTelemetry {
  private entries = new Map<string, ApiTelemetryEntry>();
  private inFlight = new Map<string, number>();
  private samples = new Map<string, RateSample[]>();
  private dirty = new Set<string>();
  private flushTimer: NodeJS.Timeout | null = null;

  constructor(private rt: Runtime) {
    try {
      for (const r of rt.db.listRecords<ApiTelemetryEntry>(KIND)) {
        if (r?.key) this.entries.set(r.key, r);
      }
    } catch { /* fresh db */ }
  }

  private entry(model: string, baseUrl = ""): ApiTelemetryEntry {
    const key = telemetryKey(model, baseUrl);
    let e = this.entries.get(key);
    if (!e) {
      e = {
        key,
        model: model || "unknown",
        base_url: baseUrl.replace(/\/+$/, ""),
        provider_kind: detectProviderKind(baseUrl, model),
        outcalls: 0,
        outcalls_ok: 0,
        rate_limited: 0,
        errors: 0,
        incalls_inbound: 0,
        incalls_responses: 0,
        incalls_tool_calls: 0,
        input_tokens: 0,
        cached_tokens: 0,
        output_tokens: 0,
        gen_ms: 0,
        prompt_ms: 0,
        latency_ms_sum: 0,
        last_gen_tps: null,
        last_consume_tps: null,
        last_ms: null,
        last_status: null,
        last_error: null,
        last_at: null,
      };
      this.entries.set(key, e);
    }
    return e;
  }

  private markDirty(key: string) {
    this.dirty.add(key);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flush(), 500);
      this.flushTimer.unref?.();
    }
  }

  flush(): void {
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    for (const k of this.dirty) {
      const e = this.entries.get(k);
      if (e) try { this.rt.db.putRecord(KIND, k, e); } catch { /* closing */ }
    }
    this.dirty.clear();
  }

  /** Record start of an outbound model API call. Returns the telemetry key. */
  startOutcall(model: string, baseUrl = ""): string {
    const e = this.entry(model, baseUrl);
    e.outcalls++;
    e.last_at = Date.now();
    this.inFlight.set(e.key, (this.inFlight.get(e.key) ?? 0) + 1);
    this.markDirty(e.key);
    return e.key;
  }

  /** Record completion of an outbound model API call. */
  finishOutcall(o: {
    model: string;
    baseUrl?: string;
    ok: boolean;
    status?: number;
    error?: string;
    rateLimited?: boolean;
    ms?: number;
    inputTokens?: number;
    cachedTokens?: number;
    outputTokens?: number;
    toolCalls?: number;
    genTps?: number;
    genMs?: number;
    promptTps?: number;
    promptTokens?: number;
  }): void {
    const e = this.entry(o.model, o.baseUrl ?? "");
    const cur = this.inFlight.get(e.key) ?? 0;
    if (cur > 0) this.inFlight.set(e.key, cur - 1);
    const now = Date.now();
    const ms = Math.max(1, Math.round(o.ms ?? 0));
    e.last_at = now;
    e.last_ms = ms;
    e.last_status = o.status ?? (o.ok ? 200 : null);
    e.latency_ms_sum += ms;

    if (o.ok) {
      e.outcalls_ok++;
      e.incalls_responses++;
      e.incalls_tool_calls += o.toolCalls ?? 0;
      e.last_error = null;
      const inp = Math.max(0, o.inputTokens ?? 0);
      const out = Math.max(0, o.outputTokens ?? 0);
      const cached = Math.max(0, o.cachedTokens ?? 0);
      e.input_tokens += inp;
      e.cached_tokens += cached;
      e.output_tokens += out;

      const gMs = o.genMs && o.genMs > 0 ? o.genMs : (o.genTps && o.genTps > 0 && out > 0 ? (out / o.genTps) * 1000 : (out > 0 ? ms : 0));
      const gTps = o.genTps && o.genTps > 0 ? o.genTps : (out > 0 && gMs > 0 ? out / (gMs / 1000) : null);
      if (gMs > 0) e.gen_ms += gMs;
      if (gTps !== null && Number.isFinite(gTps)) e.last_gen_tps = Math.round(gTps * 100) / 100;

      const pTok = o.promptTokens ?? Math.max(0, inp - cached);
      const pMs = o.promptTps && o.promptTps > 0 && pTok > 0 ? (pTok / o.promptTps) * 1000 : (inp > 0 ? ms : 0);
      const cTps = o.promptTps && o.promptTps > 0 ? o.promptTps : (inp > 0 && pMs > 0 ? inp / (pMs / 1000) : null);
      if (pMs > 0) e.prompt_ms += pMs;
      if (cTps !== null && Number.isFinite(cTps)) e.last_consume_tps = Math.round(cTps * 100) / 100;

      const list = this.samples.get(e.key) ?? [];
      list.push({ at: now, input: inp, output: out });
      const cut = now - 60_000;
      while (list.length && list[0].at < cut) list.shift();
      this.samples.set(e.key, list);
    } else {
      if (o.rateLimited || o.status === 429) e.rate_limited++;
      else e.errors++;
      if (o.error) e.last_error = o.error.slice(0, 240);
    }
    this.markDirty(e.key);
  }

  /** Record an inbound API call to /v1/chat/completions. */
  recordInbound(model: string): void {
    const e = this.entry(model || this.rt.cfg.data.model.name, "");
    e.incalls_inbound++;
    e.last_at = Date.now();
    this.markDirty(e.key);
  }

  reset(): void {
    for (const k of this.entries.keys()) {
      try { this.rt.db.deleteRecord(KIND, k); } catch { /* ignore */ }
    }
    this.entries.clear();
    this.inFlight.clear();
    this.samples.clear();
    this.dirty.clear();
  }

  snapshot() {
    const now = Date.now();
    const cut = now - 60_000;
    const models = [...this.entries.values()].map((e) => {
      const list = (this.samples.get(e.key) ?? []).filter((s) => s.at >= cut);
      const consume_tpm = list.reduce((n, s) => n + s.input, 0);
      const gen_tpm = list.reduce((n, s) => n + s.output, 0);
      const gen_tps = e.gen_ms > 0 ? Math.round((e.output_tokens / (e.gen_ms / 1000)) * 10) / 10 : e.last_gen_tps;
      const consume_tps = e.prompt_ms > 0 ? Math.round((e.input_tokens / (e.prompt_ms / 1000)) * 10) / 10 : e.last_consume_tps;
      const avg_ms = e.outcalls > 0 ? Math.round(e.latency_ms_sum / e.outcalls) : null;
      const incalls_total = e.incalls_inbound + e.incalls_responses;
      return {
        ...e,
        in_flight: this.inFlight.get(e.key) ?? 0,
        incalls_total,
        gen_tps,
        consume_tps,
        gen_tpm,
        consume_tpm,
        avg_ms,
        cache_hit_pct: e.input_tokens > 0 ? Math.round((e.cached_tokens / e.input_tokens) * 100) : null,
      };
    }).sort((a, b) => (b.outcalls + b.incalls_total) - (a.outcalls + a.incalls_total));

    const totals = models.reduce((acc, m) => ({
      outcalls: acc.outcalls + m.outcalls,
      outcalls_ok: acc.outcalls_ok + m.outcalls_ok,
      rate_limited: acc.rate_limited + m.rate_limited,
      errors: acc.errors + m.errors,
      in_flight: acc.in_flight + m.in_flight,
      incalls_total: acc.incalls_total + m.incalls_total,
      incalls_inbound: acc.incalls_inbound + m.incalls_inbound,
      incalls_responses: acc.incalls_responses + m.incalls_responses,
      incalls_tool_calls: acc.incalls_tool_calls + m.incalls_tool_calls,
      input_tokens: acc.input_tokens + m.input_tokens,
      cached_tokens: acc.cached_tokens + m.cached_tokens,
      output_tokens: acc.output_tokens + m.output_tokens,
      gen_tpm: acc.gen_tpm + m.gen_tpm,
      consume_tpm: acc.consume_tpm + m.consume_tpm,
      gen_ms: acc.gen_ms + m.gen_ms,
      prompt_ms: acc.prompt_ms + m.prompt_ms,
    }), {
      outcalls: 0, outcalls_ok: 0, rate_limited: 0, errors: 0, in_flight: 0,
      incalls_total: 0, incalls_inbound: 0, incalls_responses: 0, incalls_tool_calls: 0,
      input_tokens: 0, cached_tokens: 0, output_tokens: 0, gen_tpm: 0, consume_tpm: 0, gen_ms: 0, prompt_ms: 0,
    });

    return {
      at: now,
      totals: {
        ...totals,
        gen_tps: totals.gen_ms > 0 ? Math.round((totals.output_tokens / (totals.gen_ms / 1000)) * 10) / 10 : null,
        consume_tps: totals.prompt_ms > 0 ? Math.round((totals.input_tokens / (totals.prompt_ms / 1000)) * 10) / 10 : null,
      },
      models,
    };
  }
}
