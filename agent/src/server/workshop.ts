/** The Workshop page's requests: cloud sessions on GitHub, the agent's browser, and the things made in the studio. */
import type { Runtime } from "../runtime/runtime.js";

type Answer = [number, any];
export async function workshopApi(rt: Runtime, what: string, method: string, q: URLSearchParams, body: () => Promise<any>, siteKey: (dir: string) => string = () => ""): Promise<Answer> {
  const post = method === "POST", b = post ? await body() : {};
  try {
    if (what === "cloud/repos") return [200, { repos: await (await import("../cloud/github.js")).repos() }];
    if (what === "cloud") {
      const C = await import("../cloud/github.js"); if (!post) return [200, await C.cloudSessions(q.get("repo") ?? "")];
      return [200, b.number ? await C.replyCloud(b.repo, Number(b.number), String(b.text ?? "")) : await C.startCloud(b.repo, String(b.text ?? ""))];
    }
    if (what === "browser") {
      const B = await import("../tools/browser.js"), sid = String((post ? b.session : q.get("session")) || "panel");
      if (post) await B.browserAct(rt, sid, b);
      return [200, { ...(await B.browserView(sid, post ? "" : q.get("have") ?? "")), sessions: B.browserSessions().map((id) => ({ id, title: id === "panel" ? "My page" : rt.db.getSession(id)?.title || id })) }];
    }
    if (what === "studio") {
      const S = await import("../studio/studio.js"), id = String((post ? b.id : q.get("id")) ?? "");
      if (post) { if (b.action === "restore") S.restore(rt, id, Number(b.version)); else if (b.action === "film") await S.film(rt, id); else throw new Error("unknown action"); }
      if (!id) return [200, { items: S.items(rt) }];
      const dir = S.folder(rt, id), site = `api/site/${siteKey(dir)}/`, movie = S.movie(rt, id);
      return [200, { ...S.item(rt, id), site: `${site}index.html`, ...(movie ? { movie: site + movie } : {}) }];
    }
    return [404, { error: "not found" }];
  } catch (e) { return [400, { error: String((e as Error)?.message ?? e).split("\n")[0].slice(0, 400) }]; }
}
