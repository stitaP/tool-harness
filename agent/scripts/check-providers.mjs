#!/usr/bin/env node
/** Are the free plans in provider-catalog.ts still true? Reads every service's own page and address again. No keys needed.
 *  node scripts/check-providers.mjs   (exit 1 when something changed) */
import { CHECKED, PROVIDERS } from "../dist/server/provider-catalog.js";
const get = (u, o = {}) => fetch(u, { ...o, headers: { "user-agent": "Mozilla/5.0", ...o.headers }, signal: AbortSignal.timeout(25_000) });
const text = (h) => h.replace(/<(script|style|svg)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
let changed = 0;
console.log(`Last checked by hand: ${CHECKED}\n`);
const lines = await Promise.all(PROVIDERS.map(async (p) => {
  const bad = [];
  try {
    const r = await get(`${p.base_url.replace("{account}", "0".repeat(32))}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer not-a-real-key" }, body: JSON.stringify({ model: p.model || "x", messages: [{ role: "user", content: "hi" }] }) });
    const body = await r.text();
    if (![400, 401, 403, ...(p.id === "fireworks" ? [404] : [])].includes(r.status)) bad.push(`its address answered ${r.status} to a wrong key: ${body.slice(0, 80)}`);
  } catch (e) { bad.push(`its address does not answer (${e.cause?.code ?? e.message})`); }
  if (p.proof) try {
    if (!text(await (await get(p.source)).text()).includes(p.proof)) bad.push(`"${p.proof}" is no longer on ${p.source}`);
  } catch (e) { bad.push(`its page does not open (${e.message})`); }
  if (["openrouter", "nvidia", "huggingface", "sambanova", "ollama"].includes(p.id)) try {
    const ids = (await (await get(`${p.base_url}/models`)).json()).data.map((m) => m.id);
    if (!ids.includes(p.model)) bad.push(`it no longer lists ${p.model}`);
  } catch (e) { bad.push(`its model list does not open (${e.message})`); }
  if (bad.length) changed++;
  return `${bad.length ? "✗" : "✔"} ${p.name} (${p.plan})${bad.map((b) => `\n    ${b}`).join("")}`;
}));
console.log(lines.join("\n"), `\n\n${changed ? `${changed} changed: correct src/server/provider-catalog.ts` : "Nothing changed."}`);
process.exitCode = changed ? 1 : 0;
