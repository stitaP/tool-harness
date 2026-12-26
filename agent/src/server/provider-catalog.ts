/**
 * AI services a user can connect with one key (API Console → "Connect an AI service").
 * Every "free" line below was read on the service's own page on CHECKED, not on a third-party list: those were wrong about
 * Mistral, Cerebras, SambaNova, Hugging Face and GitHub Models. `node scripts/check-providers.mjs` reads the pages again.
 */
import type { Runtime } from "../runtime/runtime.js";
import { executeProviderConsole } from "./provider-console.js";

export const CHECKED = "2026-12-26";

export interface ProviderInfo {
  id: string; name: string; env: string; base_url: string; key_url: string; key_prefix?: string;
  plan: "free" | "trial" | "paid";
  /** What the free plan allows, in one line. */
  limit: string;
  note?: string;
  model: string;
  context_window: number;
  /** The base URL holds an account id the user must give. */
  needs_account?: boolean;
  /** Accepts calls from a web page, so it also works in the StackBlitz playground. */
  browser: boolean;
  /** The official page behind `limit`, and words that must still be on it. */
  source: string; proof: string;
}

export const PROVIDERS: ProviderInfo[] = [
  { id: "openrouter", name: "OpenRouter", env: "OPENROUTER_API_KEY", base_url: "https://openrouter.ai/api/v1", key_url: "https://openrouter.ai/settings/keys", key_prefix: "sk-or-", plan: "free",
    limit: "50 requests a day, 20 a minute, on models that end in :free", note: "One key for many models. Buying 10 credits once raises the limit to 1,000 a day.", model: "z-ai/glm-5.3:free", context_window: 128000, browser: true,
    source: "https://openrouter.ai/docs/faq", proof: "50 free model API requests per day" },
  { id: "gemini", name: "Google Gemini", env: "GEMINI_API_KEY", base_url: "https://generativelanguage.googleapis.com/v1beta/openai", key_url: "https://aistudio.google.com/apikey", plan: "free",
    limit: "Free on the Flash and Helium models. Your daily limit is shown in Google AI Studio", note: "On the free plan Google may read and use what you send. Don't send private work.", model: "gemini-helium", context_window: 128000, browser: true,
    source: "https://ai.google.dev/gemini-api/docs/pricing", proof: "Free of charge" },
  { id: "nvidia", name: "NVIDIA", env: "NVIDIA_API_KEY", base_url: "https://integrate.api.nvidia.com/v1", key_url: "https://build.nvidia.com/settings/api-keys", key_prefix: "nvapi-", plan: "free",
    limit: "Free for trying things out, with an NVIDIA developer account", note: "Large models. Not for a finished product that others use.", model: "nvidia/nemotron-3-ultra-550b-a55b", context_window: 128000, browser: false,
    source: "https://docs.api.nvidia.com/nim/docs/product", proof: "free access to NIM API endpoints for prototyping" },
  { id: "zai", name: "Z.ai", env: "ZAI_API_KEY", base_url: "https://api.z.ai/api/paas/v4", key_url: "https://z.ai/manage-apikey/apikey-list", plan: "free",
    limit: "GLM-4.7-Flash and GLM-4.5-Flash cost nothing", note: "Other GLM models are paid.", model: "glm-4.7-flash", context_window: 128000, browser: false,
    source: "https://docs.z.ai/guides/overview/pricing", proof: "GLM-4.7-Flash Free Free Free Free" },
  { id: "groq", name: "Groq", env: "GROQ_API_KEY", base_url: "https://api.groq.com/openai/v1", key_url: "https://console.groq.com/keys", key_prefix: "gsk_", plan: "free",
    limit: "100 requests a day and 8,000 tokens a minute for each model", note: "Fast, but good only for short chats: a big card does not fit in 8,000 tokens.", model: "openai/gpt-oss-120b", context_window: 8000, browser: true,
    source: "https://console.groq.com/docs/rate-limits", proof: "openai/gpt-oss-120b 10 100 8K 200K" },
  { id: "cohere", name: "Cohere", env: "COHERE_API_KEY", base_url: "https://api.cohere.ai/compatibility/v1", key_url: "https://dashboard.cohere.com/api-keys", plan: "free",
    limit: "1,000 requests a month with a trial key", note: "Trial keys are for trying things out.", model: "command-a-plus-05-2026", context_window: 128000, browser: true,
    source: "https://docs.cohere.com/docs/rate-limits", proof: "limited to 1,000 API calls a month" },
  { id: "cloudflare", name: "Cloudflare Workers AI", env: "CLOUDFLARE_API_TOKEN", base_url: "https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1", key_url: "https://dash.cloudflare.com/?to=/:account/ai/workers-ai", plan: "free",
    limit: "10,000 Neurons a day (Cloudflare's own unit). It resets at midnight UTC", note: "Needs your account ID as well as the key.", model: "@cf/google/gemma-4-26b-a4b-it", context_window: 32768, needs_account: true, browser: false,
    source: "https://developers.cloudflare.com/workers-ai/platform/pricing/", proof: "10,000 Neurons per day at no charge" },
  { id: "cerebras", name: "Cerebras", env: "CEREBRAS_API_KEY", base_url: "https://api.cerebras.ai/v1", key_url: "https://cloud.cerebras.ai", plan: "trial",
    limit: "$5 of credit for 30 days, after you add a payment method", model: "gpt-oss-120b", context_window: 128000, browser: true,
    source: "https://inference-docs.cerebras.ai/support/rate-limits", proof: "expire 30 days" },
  { id: "mistral", name: "Mistral", env: "MISTRAL_API_KEY", base_url: "https://api.mistral.ai/v1", key_url: "https://console.mistral.ai/api-keys", plan: "paid",
    limit: "The free plan no longer includes API use", model: "mistral-large-latest", context_window: 128000, browser: true,
    source: "https://docs.mistral.ai/deployment/ai-studio/tier", proof: "but no API usage" },
  { id: "sambanova", name: "SambaNova", env: "SAMBANOVA_API_KEY", base_url: "https://api.sambanova.ai/v1", key_url: "https://cloud.sambanova.ai/apis", plan: "paid",
    limit: "Needs a payment method and credits before the first request", model: "gpt-oss-120b", context_window: 128000, browser: false,
    source: "https://cloud.sambanova.ai/plans", proof: "Add a payment method and purchase credits" },
  { id: "huggingface", name: "Hugging Face", env: "HF_TOKEN", base_url: "https://router.huggingface.co/v1", key_url: "https://huggingface.co/settings/tokens", key_prefix: "hf_", plan: "paid",
    limit: "Free accounts must buy credits. PRO includes $2 a month", model: "Qwen/Qwen4-35B-A3B", context_window: 128000, browser: false,
    source: "https://huggingface.co/docs/inference-providers/pricing", proof: "Free Users None" },
  { id: "ollama", name: "Ollama Cloud", env: "OLLAMA_API_KEY", base_url: "https://ollama.com/v1", key_url: "https://ollama.com/settings/keys", plan: "paid",
    limit: "Pay for each token. Ollama on your own computer stays free", model: "gpt-oss:120b", context_window: 128000, browser: false,
    source: "https://ollama.com/pricing", proof: "Pay per token for every cloud model" },
  { id: "deepseek", name: "DeepSeek", env: "DEEPSEEK_API_KEY", base_url: "https://api.deepseek.com/v1", key_url: "https://platform.deepseek.com/api_keys", plan: "paid", limit: "Pay for what you use", model: "", context_window: 128000, browser: true, source: "", proof: "" },
  { id: "together", name: "Together AI", env: "TOGETHER_API_KEY", base_url: "https://api.together.xyz/v1", key_url: "https://api.together.ai/settings/api-keys", plan: "paid", limit: "Pay for what you use", model: "", context_window: 128000, browser: true, source: "", proof: "" },
  { id: "fireworks", name: "Fireworks AI", env: "FIREWORKS_API_KEY", base_url: "https://api.fireworks.ai/inference/v1", key_url: "https://app.fireworks.ai/settings/users/api-keys", plan: "paid", limit: "Pay for what you use", model: "", context_window: 128000, browser: false, source: "", proof: "" },
  { id: "openai", name: "OpenAI", env: "OPENAI_API_KEY", base_url: "https://api.openai.com/v1", key_url: "https://platform.openai.com/api-keys", plan: "paid", limit: "Pay for what you use", model: "", context_window: 128000, browser: true, source: "", proof: "" },
];

const ACCOUNT_ENV = "CLOUDFLARE_ACCOUNT_ID";
const find = (id: string) => {
  const p = PROVIDERS.find((x) => x.id === id);
  if (!p) throw new Error(`unknown service: ${id}`);
  return p;
};
const baseFor = (rt: Runtime, p: ProviderInfo, account?: string) => {
  if (!p.needs_account) return p.base_url;
  const a = String(account || rt.cfg.secret(ACCOUNT_ENV) || "").trim();
  if (!/^[a-f0-9]{32}$/i.test(a)) throw new Error(`Enter your ${p.name} account ID: 32 letters and numbers`);
  return p.base_url.replace("{account}", a);
};

export function listProviders(rt: Runtime) {
  return { checked: CHECKED, providers: PROVIDERS.map(({ source, proof, ...p }) => ({ ...p, source, has_key: !!rt.cfg.secret(p.env), has_account: p.needs_account ? !!rt.cfg.secret(ACCOUNT_ENV) : undefined })) };
}

/** The service's own list, read now, so a model that was withdrawn is not offered. Free models only, where the service marks them. */
export async function listProviderModels(rt: Runtime, id: string): Promise<{ models: string[]; live: boolean; free_only: boolean }> {
  const p = find(id), key = rt.cfg.secret(p.env);
  const fallback = { models: p.model ? [p.model] : [], live: false, free_only: false };
  try {
    const res = await fetch(`${baseFor(rt, p)}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return fallback;
    const j: any = await res.json();
    let rows: any[] = Array.isArray(j) ? j : j.data ?? [];
    if (id === "openrouter") rows = rows.filter((m) => /:free$/.test(m.id) && (m.supported_parameters ?? []).includes("tools"));
    const models = rows.map((m) => String(m.id ?? "").replace(/^models\//, ""))
      .filter((m) => m && !/embed|guard|safety|whisper|tts|rerank|clip|detector|retriever|translate|transcribe|image|veo|lyria|-live|pii|decision|decider|calibration|moderation|orpheus/i.test(m));
    if (!models.length) return fallback;
    models.sort((a, b) => Number(b === p.model) - Number(a === p.model) || a.localeCompare(b));
    return { models, live: true, free_only: id === "openrouter" };
  } catch { return fallback; }
}

/** What went wrong, in words that say what to do next. */
export function explainFailure(p: ProviderInfo, status: number, raw: string, model: string): string {
  if (status === 401 || status === 403 || /api.?key|unauthori[sz]ed|authentication/i.test(raw)) return `${p.name} did not accept this key. Copy it again from the ${p.name} website, then paste the whole key.`;
  if (status === 402 || /insufficient|payment|billing|credits/i.test(raw)) return `The key works, but ${p.name} asks for credits or a payment method for "${model}". Choose a free model or another service.`;
  if (status === 404 || /model.{0,40}(not found|does not exist)|no endpoints/i.test(raw)) return `${p.name} has no model called "${model}" for your account. Choose another one from the list.`;
  if (status === 429) return `You have reached ${p.name}'s limit for now. Wait, then try again.`;
  if (status === -1) return `${p.name} could not be reached (${raw.slice(0, 120)}). Check your internet connection.`;
  return `${p.name} answered with error ${status}: ${raw.slice(0, 160)}`;
}

/** Try the key with one short real request and save it only when the service accepts it. */
export async function connectProvider(rt: Runtime, b: { id: string; api_key?: string; account?: string; model?: string; use?: "none" | "main" | "agent"; agent_name?: string; strengths?: string[] }) {
  const p = find(String(b.id)), typed = String(b.api_key ?? "").trim(), key = typed || rt.cfg.secret(p.env) || "";
  if (!key) throw new Error(`Paste your ${p.name} key first`);
  if (/\s/.test(key)) throw new Error("The key has a space or a line break in it. Paste only the key.");
  const other = PROVIDERS.find((x) => x.id !== p.id && x.key_prefix && key.startsWith(x.key_prefix));
  if (other) throw new Error(`This looks like a key for ${other.name}, not ${p.name}. Choose ${other.name} in the list.`);
  const model = String(b.model || p.model).trim();
  if (!model) throw new Error("Choose a model first");
  const base_url = baseFor(rt, p, b.account);
  const req = { base_url, endpoint_url: `${base_url}/chat/completions`, model, api_key_env: p.env };
  const r = await executeProviderConsole(rt, { ...req, api_key: key, save_secret: false, prompt: "Reply with the word OK.", max_tokens: 256, apply_mode: "test_only" });
  const ok = !!r.probe?.ok;
  if (!ok) return { ok, saved: false, message: explainFailure(p, r.probe?.status ?? -1, r.probe?.error ?? "", model) };
  if (typed) rt.cfg.setSecret(p.env, typed);
  if (p.needs_account && b.account) rt.cfg.setSecret(ACCOUNT_ENV, String(b.account).trim());
  if (typed) rt.resetProviders();
  const use = b.use === "main" || b.use === "agent" ? b.use : "none";
  let applied: any = null;
  if (use !== "none") {
    applied = (await executeProviderConsole(rt, { ...req, skip_probe: true, apply_mode: use, agent_name: b.agent_name || p.id, strengths: b.strengths, max_parallel: 1, context_window: p.context_window })).applied;
  }
  const what = use === "main" ? " It is now the main chat model." : use === "agent" ? ` The agent "${applied?.name}" is ready for the swarm.` : "";
  return { ok, saved: true, ms: Math.round(r.probe!.ms), applied, message: `It works. ${p.name} answered in ${(r.probe!.ms / 1000).toFixed(1)} seconds and your key is saved.${what}` };
}

/** A pasted sample for Groq, Gemini … uses that service's saved key, not OPENAI_API_KEY. NVIDIA keeps its key-per-model names. */
export function keyNameForUrl(baseUrl: string): string | undefined {
  const host = (u: string) => { try { return new URL(u.replace("{account}", "x")).host; } catch { return ""; } };
  const p = PROVIDERS.find((x) => host(x.base_url) === host(baseUrl));
  return p && p.id !== "nvidia" ? p.env : undefined;
}

/** Take the user's own key out of their profile. */
export function forgetProvider(rt: Runtime, id: string) {
  const p = find(id);
  rt.cfg.setSecret(p.env, "");
  if (p.needs_account) rt.cfg.setSecret(ACCOUNT_ENV, "");
  rt.resetProviders();
  return { ok: true };
}
