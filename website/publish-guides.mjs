#!/usr/bin/env node
/**
 * Put the guides in Firestore, where only signed-up readers can open them.
 *
 *   node website/publish-guides.mjs check              render every guide; no network
 *   node website/publish-guides.mjs push [id …]        upload, then read each one back and compare
 *   node website/publish-guides.mjs pull <folder>      write the stored Markdown back to files (to edit on any machine)
 *
 * Needs GOOGLE_APPLICATION_CREDENTIALS = the service-account JSON file. Keep that file outside this repository.
 */
import { createSign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { guides, guideIds } from "./guides.mjs";
import { render } from "./md.mjs";
import { site } from "./site.config.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, "..");
export const source = (id) => [join(HERE, "members", `${id}.md`), join(REPO, "docs", `${id}.md`)].find((p) => existsSync(p));
export const link = (h) => {
  if (/^(https?:|mailto:)/.test(h)) return h;
  if (h.startsWith("#")) return h;
  const [path, at] = h.split("#"), name = path.replace(/^(\.\/)?((\.\.\/)?docs\/)?/, "");
  if (/^[\w-]+\.md$/.test(name) && guideIds.has(name.slice(0, -3))) return `#${name.slice(0, -3)}${at ? `/${at}` : ""}`;
  if (path === "README.md" || path === "docs/README.md") return `${site.url}/guides/`;
  return `${site.repo}/blob/main/${path.startsWith("../") ? path.replace(/^(\.\.\/)+/, "") : `docs/${path.replace(/^\.\//, "")}`}${at ? `#${at}` : ""}`;
};
export function prepare(id) {
  const file = source(id); if (!file) throw new Error(`no source file for guide "${id}" (docs/ or website/members/)`);
  const markdown = readFileSync(file, "utf8"), { html, toc } = render(markdown, { link });
  const bytes = Buffer.byteLength(markdown) + Buffer.byteLength(html) + Buffer.byteLength(JSON.stringify(toc));
  if (bytes > 1_000_000) throw new Error(`${id} is ${bytes} bytes; one Firestore document holds 1 MB. Split the guide.`);
  return { markdown, html, toc: JSON.stringify(toc), bytes };
}

export async function client() {
  const f = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!f || !existsSync(f)) throw new Error("set GOOGLE_APPLICATION_CREDENTIALS to the service-account JSON file");
  if (resolve(f).startsWith(REPO + "/")) throw new Error("move the service-account file out of this repository first");
  const sa = JSON.parse(readFileSync(f, "utf8")), now = Math.floor(Date.now() / 1000), b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const uri = process.env.TEST_API ? `${process.env.TEST_API}/token` : "https://oauth2.googleapis.com/token";
  const head = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  const jwt = `${head}.${createSign("RSA-SHA256").update(head).sign(sa.private_key, "base64url")}`;
  const r = await fetch(uri, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }) });
  if (!r.ok) throw new Error(`Google did not accept the service account (HTTP ${r.status})`);
  const { access_token } = await r.json(), base = `${process.env.TEST_API ?? "https://firestore.googleapis.com"}/v1/projects/${sa.project_id}/databases/(default)/documents/guides`;
  return async (id, fields) => {
    const x = await fetch(`${base}/${id}`, { method: fields ? "PATCH" : "GET", headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" }, body: fields && JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) }) });
    if (!x.ok) throw new Error(`${id}: HTTP ${x.status} ${(await x.text()).slice(0, 200)}`);
    return Object.fromEntries(Object.entries((await x.json()).fields ?? {}).map(([k, v]) => [k, v.stringValue]));
  };
}

async function main([cmd = "check", ...rest]) {
  const all = guides.flatMap((g) => g.list.map((x) => x.id));
  if (cmd === "check") { for (const id of all) { const p = prepare(id); console.log(`  ✔ ${id.padEnd(30)} ${(p.bytes / 1024).toFixed(0)} KB`); } return; }
  const db = await client();
  if (cmd === "push") {
    for (const id of rest.length ? rest : all) {
      const { markdown, html, toc } = prepare(id); await db(id, { markdown, html, toc });
      const back = await db(id); if (back.markdown !== markdown || back.html !== html || back.toc !== toc) throw new Error(`${id}: the stored copy differs`);
      console.log(`  ✔ ${id} stored and read back`);
    }
  } else if (cmd === "pull") {
    if (!rest[0]) throw new Error("usage: pull <folder>");
    mkdirSync(rest[0], { recursive: true });
    for (const id of all) { const { markdown } = await db(id); writeFileSync(join(rest[0], `${id}.md`), markdown, { flag: "wx" }); console.log(`  ✔ ${id}`); }
  } else throw new Error(`unknown command "${cmd}": check | push | pull`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(`error: ${e.message}`); process.exit(1); });
