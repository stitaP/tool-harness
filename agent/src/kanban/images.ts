/**
 * Container images a card pins must exist. US0154 and US0183 pinned `kartoza/vroom:0.24.0` and
 * `ghcr.io/osrm/osrm-backend:5.27.0` — names a model made up — and wrote tests that asserted the same invented strings,
 * so the checks passed. The harness asks the registry instead: Docker Hub's tag API, or the OCI distribution API
 * (anonymous pull token, then a manifest HEAD) for ghcr.io, quay.io and other registries.
 *
 * Only a definite "not found" fails a card; no network, rate limits or an unknown registry give "unknown" and pass.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

export interface ImageRef { ref: string; registry: string; repo: string; tag: string }
export type ImageStatus = "found" | "missing" | "unknown";
type Fetch = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

/** Parse `name[:tag]` / `registry/ns/name[:tag]`; digests and variables (${X}) are skipped (undefined). */
export function parseImage(ref: string): ImageRef | undefined {
  const r = ref.trim().replace(/^["']|["']$/g, "");
  if (!r || r.includes("$") || r.includes("@")) return undefined;
  const slash = r.indexOf("/");
  const first = slash > 0 ? r.slice(0, slash) : "";
  const hasRegistry = /[.:]/.test(first) || first === "localhost";
  const registry = hasRegistry ? first : "docker.io";
  let rest = hasRegistry ? r.slice(slash + 1) : r;
  let tag = "latest";
  const colon = rest.lastIndexOf(":");
  if (colon > rest.lastIndexOf("/")) { tag = rest.slice(colon + 1); rest = rest.slice(0, colon); }
  if (registry === "docker.io" && !rest.includes("/")) rest = `library/${rest}`;
  if (registry === "localhost" || /^localhost:|^127\./.test(registry)) return undefined;   // a local build
  return { ref: r, registry, repo: rest.toLowerCase(), tag };
}

/** Image references in a compose file (`image:`) or a Dockerfile (`FROM`). */
export function imagesIn(text: string, file: string): string[] {
  const out = new Set<string>();
  if (/dockerfile/i.test(basename(file))) {
    for (const m of text.matchAll(/^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/gim)) if (!/^scratch$/i.test(m[1])) out.add(m[1]);
  } else {
    for (const m of text.matchAll(/^\s*image:\s*(\S+)/gm)) out.add(m[1]);
  }
  return [...out];
}

const cache = new Map<string, ImageStatus>();

export async function imageStatus(img: ImageRef, f: Fetch = fetch as any): Promise<ImageStatus> {
  const key = `${img.registry}/${img.repo}:${img.tag}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let s: ImageStatus = "unknown";
  try {
    const t = (u: string, init: any = {}) => f(u, { ...init, signal: AbortSignal.timeout(10_000) });
    if (img.registry === "docker.io") {
      const r = await t(`https://hub.docker.com/v2/repositories/${img.repo}/tags/${encodeURIComponent(img.tag)}`);
      s = r.ok ? "found" : r.status === 404 ? "missing" : "unknown";
    } else {
      const tok = await t(`https://${img.registry}/token?scope=repository:${img.repo}:pull&service=${img.registry}`);
      if (tok.status === 404 || tok.status === 401 || tok.status === 403) {
        // no such repository. ghcr.io answers 403 for a repository that does not exist (and for a private one): either way
        // it cannot be pulled without credentials, which a card's services do not have
        s = tok.status === 404 || img.registry === "ghcr.io" ? "missing" : "unknown";
      } else if (tok.ok) {
        const token = (await tok.json())?.token;
        const m = await t(`https://${img.registry}/v2/${img.repo}/manifests/${encodeURIComponent(img.tag)}`, {
          method: "HEAD",
          headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.oci.image.manifest.v1+json" },
        });
        s = m.ok ? "found" : m.status === 404 ? "missing" : "unknown";
      }
    }
  } catch { s = "unknown"; }
  if (s !== "unknown") cache.set(key, s);
  return s;
}

/** Images pinned in the given files that the registry says do not exist. */
export async function missingImages(cwd: string, files: readonly string[], f?: Fetch): Promise<{ file: string; ref: string; registry: string }[]> {
  const out: { file: string; ref: string; registry: string }[] = [];
  for (const file of files) {
    if (!/(docker-compose|compose)[^/]*\.ya?ml$|(^|\/)Dockerfile[^/]*$|\.dockerfile$/i.test(file)) continue;
    const abs = join(cwd, file);
    if (!existsSync(abs)) continue;
    let text = ""; try { text = readFileSync(abs, "utf8"); } catch { continue; }
    for (const ref of imagesIn(text, file)) {
      const img = parseImage(ref);
      if (img && await imageStatus(img, f) === "missing") out.push({ file, ref: img.ref, registry: img.registry });
    }
  }
  return out;
}

export function clearImageCache(): void { cache.clear(); }
