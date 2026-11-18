import { type TemplateEntry } from "../tools/sitetemplate.js";
import { type StackChoice } from "./stack.js";
import { type SiteInfo } from "./static-site.js";
/** One page as every CMS pack stores it (the stitaP content contract). */
export interface CmsDoc {
    slug: string;
    file: string;
    nav: string;
    order: number;
    title: string;
    description: string;
    h1: string;
    intro: string;
    blocks: {
        facts?: unknown;
        cards?: unknown;
        grid?: unknown;
        timeline?: unknown;
        sections?: unknown;
        sources?: unknown;
    };
}
export interface CmsSiteDoc {
    name: string;
    description: string;
    footNote?: string;
}
/** The site's checked pages as CMS documents. A page that fails its checks is left out (and said so). */
export declare function pageDocs(contentDir: string): {
    docs: CmsDoc[];
    skipped: {
        slug: string;
        why: string;
    }[];
    site: CmsSiteDoc;
    info: SiteInfo;
};
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
/** Payload 3 over REST: first admin (or login), pages upserted by slug, the site global. */
export declare function pushPayload(base: string, creds: {
    email: string;
    password: string;
}, docs: CmsDoc[], site: CmsSiteDoc, http?: Fetch): Promise<{
    created: string[];
    updated: string[];
    extra: string[];
}>;
export interface CheckResult {
    page: string;
    ok: boolean;
    problems: string[];
    console?: string[];
    errors?: string[];
    diff?: {
        at: number;
        server: string[];
        browser: string[];
    } | null;
}
export declare function decodeReactError(message: string): string | undefined;
export interface PublishDeps {
    /** create a project from the catalog (site_template create, with install); returns its folder */
    createProject(id: string, name: string, parent: string, vars: Record<string, string>): Promise<string>;
    run(cmd: string, cwd: string, env: Record<string, string>, timeoutS: number): Promise<{
        code: number;
        output: string;
    }>;
    /** start a server and wait until readyUrl answers */
    startServer(cmd: string, cwd: string, env: Record<string, string>, readyUrl: string, timeoutS: number): Promise<{
        stop(): Promise<void>;
        log(): string;
    }>;
    http?: Fetch;
    /** browser check of a built static site (routes relative to root); with diagnose: console errors and the hydration diff */
    pageCheck?(root: string, pages: string[], o?: {
        diagnose?: boolean;
    }): Promise<CheckResult[]>;
    /** the same check against a running server (the front-end's development mode) */
    urlCheck?(base: string, paths: string[], o?: {
        diagnose?: boolean;
        timeoutMs?: number;
    }): Promise<CheckResult[]>;
    progress?(stage: string, message: string): void;
}
export interface PublishOptions {
    /** the site folder whose content/ holds site.json, the page files and stack.json */
    outDir: string;
    /** where the CMS and front-end projects live (default: <outDir>-stack) */
    projectsDir?: string;
    cmsPort?: number;
    catalog?: TemplateEntry[];
    /** where the packs' overlay folders are (default: the harness's templates/packs) */
    packsDir?: string;
}
export interface PublishResult {
    ok: boolean;
    stack: StackChoice;
    cmsDir: string;
    webDir: string;
    distDir: string;
    pushed: {
        created: string[];
        updated: string[];
        extra: string[];
    };
    skipped: {
        slug: string;
        why: string;
    }[];
    pages: {
        slug: string;
        file: string;
        ok: boolean;
        problems: string[];
    }[];
    reportPath: string;
}
/** Where a front-end build puts a page: dist/index.html, dist/crafts/index.html. */
export declare function builtFile(distDir: string, file: string): string;
export declare function runPublish(o: PublishOptions, deps: PublishDeps): Promise<PublishResult>;
export {};
