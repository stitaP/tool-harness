/**
 * site_content and site_build: the tools a model uses to build a static website from content files.
 * The model never writes HTML: it writes one page's JSON (site_content, checked against the page schema and against the
 * URLs of the research file), then site_build renders every page and runs the site checker.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSite, describeRequires, loadSite, pageSchemaFor, validate } from "../site/static-site.js";
import { allowedUrls, sourceProblems } from "../site/pipeline.js";
import { obj, str, enm } from "./types.js";
export const siteContentTool = {
    name: "site_content", toolset: "files", tier: "slm", deferred: true,
    description: "Write or check the content of one page of a static website. The content is JSON: title, description, h1, intro, sections[{heading, paragraphs, bullets}], sources[{label, url}], plus the blocks the spec asks for on that page (facts, cards, grid, timeline: see the problems list). " +
        "action=check validates without saving; action=write validates and saves to <site>/content/<page>.json. Every source url must appear in the research file (<site>/specs/research-notes.md). The reply lists each field problem; fix them and write again.",
    summary: "Write or check one page's JSON content for a static site (schema- and source-checked)",
    parameters: obj({
        action: enm(["check", "write"], "check or write"),
        site: str("the site folder (contains specs/ and content/)"),
        page: str("page slug: the file name without .html (index, about, ...; listed in <site>/content/site.json)"),
        data: str("the page as one JSON object"),
    }, ["action", "site", "page", "data"]),
    handler: async (a) => {
        const site = resolve(a.site);
        const info = loadSite(join(site, "content"));
        if (!info)
            return `no ${join(site, "content", "site.json")}: create the site first (harness site board <spec> --project ${site})`;
        if (!info.pages.some((p) => p.slug === a.page))
            return `no page "${a.page}" in this site. Pages: ${info.pages.map((p) => p.slug).join(", ")}`;
        let content;
        try {
            content = JSON.parse(a.data);
        }
        catch (e) {
            return `not valid JSON: ${e.message}. Reply with one JSON object.`;
        }
        const pageSpec = info.pages.find((p) => p.slug === a.page);
        const schema = pageSchemaFor(info, pageSpec);
        const problems = validate(schema, content);
        const facts = join(site, "specs", "research-notes.md");
        if (a.page !== "sources" && a.page !== "about" && !(content?.sources?.length))
            problems.push("$.sources: at least one source link is needed");
        if (existsSync(facts))
            problems.push(...sourceProblems(content, allowedUrls(readFileSync(facts, "utf8"))));
        if (problems.length) {
            const needs = describeRequires(info, pageSpec);
            return `not saved. Fix these ${problems.length} problem(s):\n- ${problems.join("\n- ")}${needs.length ? `\nThis page must include: ${needs.join("; ")}` : ""}`;
        }
        if (a.action === "write") {
            mkdirSync(join(site, "content"), { recursive: true });
            writeFileSync(join(site, "content", `${a.page}.json`), JSON.stringify(content, null, 2) + "\n");
            return `saved ${a.page}.json (${content.sections?.length ?? 0} sections, ${content.sources?.length ?? 0} sources)`;
        }
        return `valid: ${a.page} passes the page schema and every source url is in the research file`;
    },
};
export const siteBuildTool = {
    name: "site_build", toolset: "files", tier: "slm", deferred: true,
    description: "Render every page of a static website from its content files and run the site checker (links, assets, one h1, title and description per page, sources for every craft named). Returns the list of problems, each with its page; empty list = the site passes.",
    summary: "Render the site from its content files and run the site checker",
    parameters: obj({ site: str("the site folder (contains content/)") }, ["site"]),
    handler: async (a) => {
        const site = resolve(a.site);
        if (!loadSite(join(site, "content")))
            return `no ${join(site, "content", "site.json")}: create the site first (harness site board <spec> --project ${site})`;
        const r = buildSite({ contentDir: join(site, "content"), outDir: site });
        const lines = r.pages.map((p) => `${p.file}: ${p.problems.length ? p.problems.join("; ") : "ok"}`);
        return `${r.ok ? "PASS" : "FAIL"}: ${r.problems.length} problem(s)\n${lines.join("\n")}\n\nchecker:\n${r.checkerOutput.slice(-1500)}`;
    },
};
