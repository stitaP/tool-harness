import { detectProviderKind } from "../runtime/api-telemetry.js";
import { newId } from "../util/misc.js";
const PLACEHOLDER_RE = /^\$|\{|<|YOUR_|REPLACE_|API_KEY_REQUIRED/i;
function safeJsonLoose(raw) {
    try {
        return JSON.parse(raw);
    }
    catch { /* try python-ish conversion */ }
    try {
        const norm = raw
            .replace(/\bTrue\b/g, "true")
            .replace(/\bFalse\b/g, "false")
            .replace(/\bNone\b/g, "null")
            .replace(/,\s*([}\]])/g, "$1")
            .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_m, s) => `"${s.replace(/"/g, '\\"')}"`);
        return JSON.parse(norm);
    }
    catch {
        return null;
    }
}
function balancedBlock(src, startIdx, openChar, closeChar) {
    let depth = 0, inStr = null, esc = false;
    for (let i = startIdx; i < src.length; i++) {
        const ch = src[i];
        if (esc) {
            esc = false;
            continue;
        }
        if (ch === "\\" && inStr) {
            esc = true;
            continue;
        }
        if (inStr) {
            if (ch === inStr)
                inStr = null;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
            inStr = ch;
            continue;
        }
        if (ch === openChar)
            depth++;
        else if (ch === closeChar) {
            depth--;
            if (depth === 0)
                return src.slice(startIdx, i + 1);
        }
    }
    return null;
}
function suggestEnvName(kind, model) {
    if (kind === "openrouter")
        return "OPENROUTER_API_KEY";
    if (kind === "nvidia") {
        const slug = model.split("/").pop()?.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase().slice(0, 18);
        return slug ? `NV_KEY_${slug}` : "NVIDIA_API_KEY";
    }
    return "OPENAI_API_KEY";
}
export function parseProviderSnippet(raw) {
    const s = String(raw ?? "").trim();
    const format = /^\{[\s\S]*\}$/.test(s) ? "json"
        : /\bcurl\b/i.test(s) ? "curl"
            : /\bfrom\s+openai\s+import\b|OpenAI\s*\(|client\.chat\.completions\.create/i.test(s) ? "python"
                : /\bfetch\s*\(|new\s+OpenAI\s*\(|JSON\.stringify/i.test(s) ? "javascript"
                    : "unknown";
    let baseUrl = "";
    let endpointUrl = "";
    let model = "";
    let apiKey = "";
    let temperature;
    let maxTokens;
    let extraBody;
    let headers;
    let prompt;
    let rawPayload;
    // 1. Try extracting embedded JSON payloads (curl -d / --data / JSON.stringify / raw JSON)
    const jsonBlocks = [];
    for (const m of s.matchAll(/(?:-d|--data(?:-raw|-binary)?)\s+(['"])([\s\S]*?)\1|JSON\.stringify\s*\(\s*(\{[\s\S]*?\})\s*\)/g)) {
        const cand = m[2] ?? m[3];
        const obj = cand ? safeJsonLoose(cand) : null;
        if (obj && typeof obj === "object")
            jsonBlocks.push(obj);
    }
    if (format === "json") {
        const obj = safeJsonLoose(s);
        if (obj && typeof obj === "object")
            jsonBlocks.push(obj);
    }
    for (const obj of jsonBlocks) {
        if (typeof obj.model === "string" && !model)
            model = obj.model;
        if (typeof obj.base_url === "string" && !baseUrl)
            baseUrl = obj.base_url;
        if (typeof obj.baseURL === "string" && !baseUrl)
            baseUrl = obj.baseURL;
        if (typeof obj.temperature === "number")
            temperature = obj.temperature;
        if (typeof obj.max_tokens === "number")
            maxTokens = obj.max_tokens;
        if (obj.extra_body && typeof obj.extra_body === "object")
            extraBody = obj.extra_body;
        if (Array.isArray(obj.messages)) {
            const u = [...obj.messages].reverse().find((m) => m?.role === "user" && typeof m?.content === "string");
            if (u?.content)
                prompt = u.content;
        }
        else if (typeof obj.state === "string" && !prompt) {
            prompt = obj.state;
            rawPayload = obj;
        }
        else if (!rawPayload && Object.keys(obj).length > 0) {
            rawPayload = obj;
        }
    }
    // 2. URL extraction (base_url, baseURL, or full endpoint URL including OpenRouter /api/alpha/* and /v1/*)
    const baseMatch = /(?:base_url|baseURL)\s*[:=]\s*["'`](https?:\/\/[^"'`\s]+)["'`]/i.exec(s);
    const urlMatches = [...s.matchAll(/["'`]?(https?:\/\/[^\s"'`\\]+)["'`]?/gi)].map((m) => m[1]);
    const apiCandidate = urlMatches.find((u) => !/^(https?:\/\/127\.0\.0\.1:7440|https?:\/\/localhost)/.test(u) || /\/v1|\/api\//i.test(u)) ?? urlMatches[0] ?? "";
    if (baseMatch && !baseUrl) {
        baseUrl = baseMatch[1].replace(/\/chat\/completions\/?$/i, "").replace(/\/+$/, "");
    }
    if (apiCandidate) {
        if (/\/chat\/completions\/?$/i.test(apiCandidate)) {
            endpointUrl = apiCandidate.replace(/\/+$/, "");
            if (!baseUrl)
                baseUrl = endpointUrl.replace(/\/chat\/completions\/?$/i, "");
        }
        else if (/\/api\/alpha\/|\/api\/v1\/responses/i.test(apiCandidate)) {
            endpointUrl = apiCandidate.replace(/\/+$/, "");
            if (!baseUrl && /openrouter\.ai/i.test(apiCandidate))
                baseUrl = "https://openrouter.ai/api/v1";
        }
        else if (/\/v1\/?$/i.test(apiCandidate)) {
            if (!baseUrl)
                baseUrl = apiCandidate.replace(/\/+$/, "");
            if (!endpointUrl)
                endpointUrl = `${baseUrl}/chat/completions`;
        }
        else if (!endpointUrl && /openrouter\.ai|nvidia\.com/i.test(apiCandidate)) {
            endpointUrl = apiCandidate.replace(/\/+$/, "");
        }
    }
    // 3. API Key extraction (Authorization: Bearer ..., api_key=..., apiKey: ..., nvapi-..., sk-or-v1-...)
    const authMatch = /["'`]?authorization["'`]?\s*[:=]\s*["'`]?Bearer\s+([^"'`\s\\]+)/i.exec(s) ??
        /(?:-H|--header)\s+["']Authorization:\s*Bearer\s+([^"'\s\\]+)["']/i.exec(s) ??
        /(?:api_key|apiKey)\s*[:=]\s*["'`]([^"'`\n]+)["'`]/i.exec(s) ??
        /(nvapi-[A-Za-z0-9_-]{12,}|sk-or-v1-[A-Za-z0-9]{12,})/.exec(s);
    if (authMatch)
        apiKey = authMatch[1].trim();
    // 4. Headers (e.g. OpenRouter HTTP-Referer / X-Title)
    for (const hm of s.matchAll(/(?:-H|--header)\s+["']([^:"']+):\s*([^"']+)["']|["'](HTTP-Referer|X-Title)["']\s*:\s*["']([^"']+)["']/gi)) {
        const k = (hm[1] ?? hm[3] ?? "").trim();
        const v = (hm[2] ?? hm[4] ?? "").trim();
        if (!k || /^authorization|content-type$/i.test(k))
            continue;
        headers ??= {};
        headers[k] = v;
    }
    // 5. Python / JS keyword extraction
    if (!model) {
        const mm = /\bmodel\s*[:=]\s*["'`]([^"'`\n]+)["'`]/.exec(s);
        if (mm)
            model = mm[1].trim();
    }
    if (temperature === undefined) {
        const tm = /\btemperature\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/.exec(s);
        if (tm)
            temperature = Number(tm[1]);
    }
    if (maxTokens === undefined) {
        const xm = /\bmax_tokens\s*[:=]\s*(\d+)/.exec(s);
        if (xm)
            maxTokens = Number(xm[1]);
    }
    if (!extraBody) {
        const eb = /\bextra_body\s*[:=]\s*\{/.exec(s);
        if (eb) {
            const blk = balancedBlock(s, eb.index + eb[0].length - 1, "{", "}");
            const parsed = blk ? safeJsonLoose(blk) : null;
            if (parsed && typeof parsed === "object")
                extraBody = parsed;
        }
    }
    if (!prompt) {
        const pm = /\bmessages\s*[:=]\s*\[/.exec(s);
        if (pm) {
            const blk = balancedBlock(s, pm.index + pm[0].length - 1, "[", "]");
            const parsed = blk ? safeJsonLoose(blk) : null;
            if (Array.isArray(parsed)) {
                const u = [...parsed].reverse().find((m) => m?.role === "user" && typeof m?.content === "string");
                if (u?.content)
                    prompt = u.content;
            }
        }
    }
    // Infer base_url from provider hints if omitted
    const kind = /openrouter\.ai|^sk-or-/i.test(baseUrl + " " + apiKey + " " + s) ? "openrouter"
        : /integrate\.api\.nvidia\.com|^nvapi-/i.test(baseUrl + " " + apiKey + " " + s) ? "nvidia"
            : detectProviderKind(baseUrl, model);
    if (!baseUrl) {
        if (kind === "nvidia")
            baseUrl = "https://integrate.api.nvidia.com/v1";
        else if (kind === "openrouter")
            baseUrl = "https://openrouter.ai/api/v1";
    }
    const placeholder = !apiKey || PLACEHOLDER_RE.test(apiKey);
    const resolvedEndpoint = endpointUrl || (baseUrl ? `${baseUrl}/chat/completions` : "");
    return {
        provider_kind: kind,
        base_url: baseUrl,
        ...(resolvedEndpoint ? { endpoint_url: resolvedEndpoint } : {}),
        model,
        ...(!placeholder ? { api_key: apiKey } : {}),
        api_key_placeholder: placeholder,
        api_key_env_suggested: suggestEnvName(kind, model),
        ...(temperature !== undefined ? { temperature } : {}),
        ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
        ...(extraBody ? { extra_body: extraBody } : {}),
        ...(headers ? { headers } : {}),
        ...(prompt ? { prompt } : {}),
        ...(rawPayload ? { raw_payload: rawPayload } : {}),
        format,
    };
}
export function listProviderKeys(rt) {
    const names = new Set(["OPENROUTER_API_KEY", "NVIDIA_API_KEY", "OPENAI_API_KEY"]);
    if (rt.cfg.data.model.api_key_env)
        names.add(rt.cfg.data.model.api_key_env);
    for (const ag of Object.values(rt.cfg.data.agents ?? {})) {
        if (ag?.model?.api_key_env)
            names.add(String(ag.model.api_key_env));
    }
    return [...names].map((env_name) => {
        const val = rt.cfg.secret(env_name) ?? "";
        const preview = val.length >= 10 ? `${val.slice(0, 6)}••••${val.slice(-4)}` : val ? "••••" : "";
        return { env_name, has_key: Boolean(val), preview };
    });
}
export function saveProviderKeys(rt, keys) {
    const saved = [];
    for (const [k, v] of Object.entries(keys)) {
        const name = String(k).trim().toUpperCase().replace(/[^A-Z0-9_]/g, "");
        const val = String(v ?? "").trim();
        if (!name || !val)
            continue;
        rt.cfg.setSecret(name, val);
        saved.push(name);
    }
    if (saved.length)
        rt.resetProviders();
    return { saved, keys: listProviderKeys(rt) };
}
export function providerPresets() {
    return [
        {
            id: "nvidia-nemotron",
            provider_kind: "nvidia",
            label: "NVIDIA · Nemotron-3 Ultra 550B",
            base_url: "https://integrate.api.nvidia.com/v1",
            endpoint_url: "https://integrate.api.nvidia.com/v1/chat/completions",
            model: "nvidia/nemotron-3-ultra-550b-a55b",
            api_key_env: "NV_KEY_NEMOTRON",
            extra_body: { reasoning_effort: "medium" },
            snippet: `from openai import OpenAI\n\nclient = OpenAI(\n  base_url = "https://integrate.api.nvidia.com/v1",\n  api_key = "$NV_KEY_NEMOTRON"\n)\n\ncompletion = client.chat.completions.create(\n  model="nvidia/nemotron-3-ultra-550b-a55b",\n  messages=[{"role":"user","content":"Reply OK."}],\n  temperature=0.6,\n  max_tokens=1024,\n  extra_body={"reasoning_effort": "medium"}\n)`,
        },
        {
            id: "nvidia-qwen3-coder",
            provider_kind: "nvidia",
            label: "NVIDIA · Qwen3 Coder 480B",
            base_url: "https://integrate.api.nvidia.com/v1",
            endpoint_url: "https://integrate.api.nvidia.com/v1/chat/completions",
            model: "qwen/qwen3-coder-480b-a35b-instruct",
            api_key_env: "NVIDIA_API_KEY",
            snippet: `from openai import OpenAI\n\nclient = OpenAI(\n  base_url = "https://integrate.api.nvidia.com/v1",\n  api_key = "$NVIDIA_API_KEY"\n)\n\ncompletion = client.chat.completions.create(\n  model="qwen/qwen3-coder-480b-a35b-instruct",\n  messages=[{"role":"user","content":"Reply OK."}],\n  temperature=0.3,\n  max_tokens=1024\n)`,
        },
        {
            id: "openrouter-qwen3-coder",
            provider_kind: "openrouter",
            label: "OpenRouter · Qwen3 Coder",
            base_url: "https://openrouter.ai/api/v1",
            endpoint_url: "https://openrouter.ai/api/v1/chat/completions",
            model: "qwen/qwen3-coder",
            api_key_env: "OPENROUTER_API_KEY",
            snippet: `fetch("https://openrouter.ai/api/v1/chat/completions", {\n  method: "POST",\n  headers: {\n    "Authorization": "Bearer $OPENROUTER_API_KEY",\n    "HTTP-Referer": "http://127.0.0.1:7440",\n    "X-Title": "stitaP Agent",\n    "Content-Type": "application/json"\n  },\n  body: JSON.stringify({\n    model: "qwen/qwen3-coder",\n    messages: [{ role: "user", content: "Reply OK." }]\n  })\n});`,
        },
        {
            id: "openrouter-decisions",
            provider_kind: "openrouter",
            label: "OpenRouter · Alpha Decisions",
            base_url: "https://openrouter.ai/api/v1",
            endpoint_url: "https://openrouter.ai/api/alpha/decisions",
            model: "antdigital/lingdt-decision-fast-1.0:free",
            api_key_env: "OPENROUTER_API_KEY",
            raw_payload: {
                model: "antdigital/lingdt-decision-fast-1.0:free",
                state: "Help! My payouts have been failing for 3 days.",
                questions: {
                    is_urgent: { type: "noul", instructions: "Does this message convey urgency?", criteria: { true: "Explicitly time-sensitive", false: "No urgency expressed" } },
                    department: { type: "choice", instructions: "Which team should handle this?", criteria: { billing: "Payments, invoicing, refunds", technical: "Bugs, outages, integrations", sales: "Pricing, upgrades, new accounts" } },
                    frustration: { type: "score", instructions: "How frustrated is the customer?", criteria: ["Calm", "Frustrated", "Very angry"] },
                },
            },
            snippet: `curl https://openrouter.ai/api/alpha/decisions \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer $OPENROUTER_API_KEY" \\\n  -d '{\n    "model": "antdigital/lingdt-decision-fast-1.0:free",\n    "state": "Help! My payouts have been failing for 3 days.",\n    "questions": {\n      "is_urgent": {\n        "type": "noul",\n        "instructions": "Does this message convey urgency?",\n        "criteria": {\n          "true": "Explicitly time-sensitive",\n          "false": "No urgency expressed"\n        }\n      },\n      "department": {\n        "type": "choice",\n        "instructions": "Which team should handle this?",\n        "criteria": {\n          "billing": "Payments, invoicing, refunds",\n          "technical": "Bugs, outages, integrations",\n          "sales": "Pricing, upgrades, new accounts"\n        }\n      },\n      "frustration": {\n        "type": "score",\n        "instructions": "How frustrated is the customer?",\n        "criteria": ["Calm", "Frustrated", "Very angry"]\n      }\n    }\n  }'`,
        },
        {
            id: "openrouter-deepseek-r1",
            provider_kind: "openrouter",
            label: "OpenRouter · DeepSeek R1",
            base_url: "https://openrouter.ai/api/v1",
            endpoint_url: "https://openrouter.ai/api/v1/chat/completions",
            model: "deepseek/deepseek-r1",
            api_key_env: "OPENROUTER_API_KEY",
            snippet: `curl https://openrouter.ai/api/v1/chat/completions \\\n  -H "Authorization: Bearer $OPENROUTER_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"deepseek/deepseek-r1","messages":[{"role":"user","content":"Reply OK."}]}'`,
        },
    ];
}
export async function executeProviderConsole(rt, inp) {
    const parsed = inp.snippet ? parseProviderSnippet(inp.snippet) : null;
    const endpointUrl = String(inp.endpoint_url || parsed?.endpoint_url || "").trim().replace(/\/+$/, "");
    const baseUrl = String(inp.base_url || parsed?.base_url || (endpointUrl ? endpointUrl.replace(/\/chat\/completions\/?$/i, "").replace(/\/api\/alpha\/.*$/i, "/api/v1") : "") || rt.cfg.data.model.base_url || "").trim().replace(/\/+$/, "");
    const model = String(inp.model || parsed?.model || "").trim();
    if (!baseUrl && !endpointUrl)
        throw new Error("base_url or endpoint_url is required (paste a snippet or enter an API URL)");
    if (!model)
        throw new Error("model is required (paste a snippet or enter a model id)");
    const kind = detectProviderKind(endpointUrl || baseUrl, model);
    const envName = String(inp.api_key_env || parsed?.api_key_env_suggested || suggestEnvName(kind, model)).trim();
    const rawKey = String(inp.api_key || parsed?.api_key || "").trim();
    if (rawKey && !PLACEHOLDER_RE.test(rawKey) && inp.save_secret !== false) {
        rt.cfg.setSecret(envName, rawKey);
    }
    const effectiveKey = (rawKey && !PLACEHOLDER_RE.test(rawKey) ? rawKey : rt.cfg.secret(envName)) ?? "";
    const extraBody = inp.extra_body ?? parsed?.extra_body;
    const headers = inp.headers ?? parsed?.headers;
    const rawPayload = inp.raw_payload ?? parsed?.raw_payload;
    const prompt = String(inp.prompt || parsed?.prompt || "Reply OK.").trim() || "Reply OK.";
    const temperature = inp.temperature ?? parsed?.temperature;
    const maxTokens = inp.max_tokens ?? parsed?.max_tokens ?? 128;
    const targetUrl = endpointUrl || `${baseUrl}/chat/completions`;
    // Execute live verification request (unless skip_probe=true)
    let probe = null;
    if (!inp.skip_probe) {
        const t0 = Date.now();
        rt.telemetry.startOutcall(model, baseUrl);
        try {
            const reqHeaders = {
                "content-type": "application/json",
                ...(kind === "openrouter" ? { "HTTP-Referer": "http://127.0.0.1:7440", "X-Title": "stitaP Agent" } : {}),
                ...headers,
                ...(effectiveKey ? { authorization: `Bearer ${effectiveKey}` } : {}),
            };
            const payload = rawPayload && !Array.isArray(rawPayload.messages)
                ? { ...rawPayload, model }
                : {
                    model,
                    messages: [{ role: "user", content: prompt }],
                    max_tokens: maxTokens,
                    stream: false,
                    ...(temperature !== undefined ? { temperature } : {}),
                    ...extraBody,
                };
            const res = await fetch(targetUrl, {
                method: "POST",
                headers: reqHeaders,
                signal: AbortSignal.timeout(30_000),
                body: JSON.stringify(payload),
            });
            const ms = Date.now() - t0;
            const raw = await res.text().catch(() => "");
            if (res.ok) {
                let reply = raw.trim().slice(0, 2000);
                let rawJson;
                let inputTokens = 0, outputTokens = 0, cachedTokens = 0;
                let genTps, consumeTps;
                try {
                    const j = JSON.parse(raw);
                    rawJson = j;
                    const msg = j?.choices?.[0]?.message;
                    const textReply = msg?.content ?? msg?.reasoning_content ?? j?.choices?.[0]?.text;
                    reply = textReply !== undefined ? String(textReply).trim().slice(0, 2000) : JSON.stringify(j, null, 2).slice(0, 2000);
                    inputTokens = j?.usage?.prompt_tokens ?? j?.usage?.input_tokens ?? 0;
                    outputTokens = j?.usage?.completion_tokens ?? j?.usage?.output_tokens ?? 0;
                    cachedTokens = j?.usage?.prompt_tokens_details?.cached_tokens ?? 0;
                    genTps = typeof j?.timings?.predicted_per_second === "number" ? j.timings.predicted_per_second
                        : (outputTokens > 0 && ms > 0 ? outputTokens / (ms / 1000) : undefined);
                    consumeTps = typeof j?.timings?.prompt_per_second === "number" ? j.timings.prompt_per_second
                        : (inputTokens > 0 && ms > 0 ? inputTokens / (ms / 1000) : undefined);
                }
                catch { /* plain text */ }
                rt.telemetry.finishOutcall({ model, baseUrl, ok: true, status: res.status, ms, inputTokens, cachedTokens, outputTokens, genTps, promptTps: consumeTps });
                probe = { ok: true, status: res.status, ms, endpoint_url: targetUrl, reply, ...(rawJson !== undefined ? { raw_json: rawJson } : {}), usage: { input: inputTokens, output: outputTokens, cached: cachedTokens }, gen_tps: genTps, consume_tps: consumeTps };
            }
            else {
                const err = raw.trim().slice(0, 300) || `HTTP ${res.status}`;
                rt.telemetry.finishOutcall({ model, baseUrl, ok: false, status: res.status, rateLimited: res.status === 429, error: err, ms });
                probe = { ok: false, status: res.status, ms, endpoint_url: targetUrl, error: err };
            }
        }
        catch (e) {
            const ms = Date.now() - t0;
            const err = e?.name === "TimeoutError" ? "timed out after 30s" : (e?.message ?? "request failed");
            rt.telemetry.finishOutcall({ model, baseUrl, ok: false, status: -1, error: err, ms });
            probe = { ok: false, status: -1, ms, endpoint_url: targetUrl, error: err };
        }
    }
    const mode = inp.apply_mode ?? "test_only";
    let applied = null;
    let sessionId = null;
    if (mode === "main" || mode === "main_and_start") {
        rt.cfg.set("model.provider", "openai");
        rt.cfg.set("model.base_url", baseUrl);
        rt.cfg.set("model.name", model);
        rt.cfg.set("model.api_key_env", envName);
        if (extraBody)
            rt.cfg.set("model.extra_body", extraBody);
        if (headers)
            rt.cfg.set("model.headers", headers);
        rt.resetProviders();
        applied = { target: "main", model, base_url: baseUrl, api_key_env: envName };
        if (mode === "main_and_start") {
            const s = rt.createSession({ source: "web", title: `API: ${model.split("/").pop() ?? model}` });
            sessionId = s.id;
            const runText = String(inp.start_prompt ?? "").trim();
            if (runText)
                void rt.send(s.id, runText, { source: "web" }).catch(() => undefined);
        }
    }
    else if (mode === "agent") {
        const rawName = String(inp.agent_name || model.split("/").pop() || `agent_${newId()}`).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 32);
        const name = rawName && rawName !== "default" ? rawName : `agent_${newId()}`;
        const agents = { ...(rt.cfg.data.agents ?? {}) };
        const prev = agents[name] ?? {};
        agents[name] = {
            ...prev,
            description: prev.description || `${kind.toUpperCase()} agent (${model})`,
            model: {
                provider: "openai",
                base_url: baseUrl,
                name: model,
                api_key_env: envName,
                context_window: prev.model?.context_window ?? 32768,
                max_output_tokens: prev.model?.max_output_tokens ?? 8192,
                ...(extraBody ? { extra_body: extraBody } : prev.model?.extra_body ? { extra_body: prev.model.extra_body } : {}),
            },
            swarm: {
                strengths: inp.strengths?.length ? inp.strengths : (prev.swarm?.strengths ?? ["general"]),
                max_parallel: Math.max(1, Math.min(10, Number(inp.max_parallel) || prev.swarm?.max_parallel || 1)),
                enabled: inp.swarm_enabled !== undefined ? !!inp.swarm_enabled : true,
            },
        };
        rt.cfg.set("agents", agents);
        applied = { target: "agent", name, model, base_url: baseUrl, api_key_env: envName };
        if (inp.start_prompt) {
            const s = rt.createSession({ source: "web", title: `${name}: ${model.split("/").pop()}` });
            rt.applyAgent(s.id, name);
            sessionId = s.id;
            void rt.send(s.id, String(inp.start_prompt), { source: "web" }).catch(() => undefined);
        }
    }
    return {
        ok: probe ? probe.ok : true,
        provider_kind: kind,
        base_url: baseUrl,
        model,
        api_key_env: envName,
        has_key: !!rt.cfg.secret(envName) || !!effectiveKey,
        probe,
        applied,
        session_id: sessionId,
    };
}
