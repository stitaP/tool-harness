import type { ChatRequest, ChatResponse } from "../providers/types.js";
import { type TemplateEntry } from "../tools/sitetemplate.js";
export type SiteKind = "content" | "blog" | "docs" | "store" | "portal";
export declare const SITE_KINDS: SiteKind[];
/** The content-pack part of a catalog entry (templates/catalog.json "content"). */
export interface ContentInfo {
    role: "frontend" | "cms";
    /** site kinds the pack suits */
    fits: SiteKind[];
    /** front-ends: the CMS packs whose API the adapter reads */
    reads?: string[];
    /** memory to install and build (front-end) or to run (CMS), MB */
    memory_mb: number;
    /** one line on how it looks / what it offers, shown to the model */
    looks: string;
    /** folder under templates/packs/ with the adapter (front-end) or content model (CMS) */
    adapter: string;
}
export interface ContentPack extends ContentInfo {
    id: string;
    title: string;
    license: string;
    framework: string;
}
export interface StackChoice {
    kind: SiteKind;
    frontend: string;
    cms: string;
    reason: string;
    /** "model": the model's pick passed the checks; "fallback": the harness picked (the model's reply is in note) */
    by: "model" | "fallback";
    note?: string;
    candidates: {
        frontends: string[];
        cms: string[];
    };
}
/** Catalog entries that can take pushed content: they declare "content" and their adapter folder exists. */
export declare function contentPacks(catalog?: TemplateEntry[], packsDir?: string): ContentPack[];
/** What kind of site the spec describes (word evidence; "content" when nothing else stands out). */
export declare function siteKind(spec: string): SiteKind;
/** Front-ends and CMSs that suit the kind and fit the memory budget (front-end build + CMS run together). */
export declare function shortlist(packs: ContentPack[], kind: SiteKind, budgetMb: number): {
    frontends: ContentPack[];
    cms: ContentPack[];
    pairs: [ContentPack, ContentPack][];
};
export interface StackOptions {
    spec: string;
    /** memory available for the CMS and the front-end build together, MB (default 4096) */
    budgetMb?: number;
    catalog?: TemplateEntry[];
    packsDir?: string;
    /** the look the owner wants (from `site look <url>`): the choice favours the pack that can carry it */
    look?: string;
    signal?: AbortSignal;
}
export declare function chooseStack(o: StackOptions, deps: {
    chat(req: ChatRequest): Promise<ChatResponse>;
    progress?(stage: string, m: string): void;
}): Promise<StackChoice>;
export declare function saveStack(contentDir: string, s: StackChoice): void;
export declare function loadStack(contentDir: string): StackChoice | undefined;
