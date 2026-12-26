/** Stand-in for the Firebase REST calls the site uses. For tests only. Run it alone to try the site by hand:
 *  node website/test/fake-firebase.mjs   builds the site, loads every guide and prints the address. */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
export async function startFake({ port = 0, root, docs = new Map() } = {}) {
  const users = new Map(), tokens = new Map(); let n = 0;
  const fail = (s, m) => ({ s, b: { error: { message: m } } });
  const issue = (email) => { const idToken = `id-${++n}`, refreshToken = `rt-${n}`; tokens.set(idToken, email); tokens.set(refreshToken, email); return { email, idToken, refreshToken, expiresIn: "3600" }; };
  const server = createServer(async (q, r) => {
    let raw = ""; for await (const c of q) raw += c; const u = new URL(q.url, "http://x"), path = decodeURIComponent(u.pathname);
    const body = () => { try { return JSON.parse(raw); } catch { return {}; } };
    const out = (() => {
      if (q.method === "OPTIONS") return { s: 204, b: "" };
      if (path === "/token") return { s: 200, b: { access_token: "service" } };
      if (path === "/v1/token") { const e = tokens.get(new URLSearchParams(raw).get("refresh_token")); if (!users.has(e)) return fail(400, "INVALID_REFRESH_TOKEN"); const t = issue(e); return { s: 200, b: { id_token: t.idToken, refresh_token: t.refreshToken, expires_in: "3600" } }; }
      const a = path.match(/^\/v1\/accounts:(\w+)$/)?.[1], b = body();
      if (a === "signUp") { if (!b.email?.includes("@")) return fail(400, "INVALID_EMAIL"); if (users.has(b.email)) return fail(400, "EMAIL_EXISTS"); if (!(b.password?.length >= 6)) return fail(400, "WEAK_PASSWORD : Password should be at least 6 characters"); users.set(b.email, b.password); return { s: 200, b: issue(b.email) }; }
      if (a === "signInWithPassword") return users.get(b.email) === b.password && b.password ? { s: 200, b: issue(b.email) } : fail(400, "INVALID_LOGIN_CREDENTIALS");
      if (a === "signInWithIdp") { if (!["google.com", "github.com"].includes(b.providerId)) return fail(400, "OPERATION_NOT_ALLOWED"); const e = `reader@${b.providerId}`; users.set(e, null); return { s: 200, b: issue(e) }; }
      if (a === "sendOobCode") return { s: 200, b: {} };
      if (a === "delete") { const e = tokens.get(b.idToken); return users.delete(e) ? { s: 200, b: {} } : fail(400, "USER_NOT_FOUND"); }
      const g = path.match(/\/documents\/guides\/([\w-]+)$/)?.[1];
      if (g) {
        const t = q.headers.authorization?.slice(7), service = t === "service";
        if (!t) return fail(403, "Missing or insufficient permissions."); if (!service && !users.has(tokens.get(t))) return fail(401, "Request had invalid authentication credentials.");
        if (q.method === "PATCH") { if (!service) return fail(403, "Missing or insufficient permissions."); docs.set(g, b.fields); }
        return docs.has(g) ? { s: 200, b: { fields: docs.get(g) } } : fail(404, "not found");
      }
      if (root) { let f = join(root, normalize(path)); if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html"); if (existsSync(f)) return { s: 200, f }; }
      return fail(404, "not found");
    })();
    const type = out.f ? { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" }[extname(out.f)] ?? "text/plain" : "application/json";
    r.writeHead(out.s, { "content-type": `${type}; charset=utf-8`, "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }); r.end(out.f ? readFileSync(out.f) : JSON.stringify(out.b));
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${server.address().port}`, docs, close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }) };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { spawnSync } = await import("node:child_process"), { mkdtempSync } = await import("node:fs"), { tmpdir } = await import("node:os");
  const { prepare } = await import("../publish-guides.mjs"), { guideIds } = await import("../guides.mjs");
  const root = join(mkdtempSync(join(tmpdir(), "stitap-try-")), "site"), port = Number(process.env.PORT ?? 4871), docs = new Map();
  spawnSync(process.execPath, [fileURLToPath(new URL("../build.mjs", import.meta.url)), "--test", `http://127.0.0.1:${port}`], { env: { ...process.env, SITE_OUT: root }, stdio: "inherit" });
  for (const id of guideIds) { try { const { html, toc } = prepare(id); docs.set(id, { html: { stringValue: html }, toc: { stringValue: toc } }); } catch (e) { console.warn(e.message); } }
  console.log(`try it: ${(await startFake({ port, root, docs })).url}/`);
}
