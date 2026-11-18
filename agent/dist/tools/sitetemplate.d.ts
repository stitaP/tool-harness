import { type Tool } from "./types.js";
export interface TemplateEntry {
    id: string;
    title: string;
    category: string;
    framework: string;
    status: "adapted" | "listed";
    license: string;
    upstream: string;
    source: {
        type: "git";
        repo: string;
        commit: string;
    } | {
        type: "create";
        command: string;
        creates: string;
    };
    patch?: string;
    remove?: string[];
    env?: Record<string, string>;
    backend?: string;
    /** brand settings: literal find → replacement (placeholders allowed) in the generated files */
    replace?: {
        file: string;
        find: string;
        with: string;
    }[];
    defaults?: Record<string, string>;
    install?: string;
    dev?: string;
    port?: number;
    provides?: string[];
    after_create?: string[];
    notes?: string;
    /** folder under packs/ copied over the project after the patch (new files and replaced files) */
    overlay?: string;
    /** command run in the project after the overlay (e.g. wiring the content model into the config) */
    setup?: string;
    /** exact dependency versions set before install (fixes for advisories in what the upstream ships) */
    pins?: Record<string, string>;
    /** production build command (front-ends) */
    build?: string;
    /** folder the build writes the static site to (front-ends; default dist) */
    output?: string;
    /** content pack: what the site pipeline may push into or render with (see site/stack.ts) */
    content?: {
        role: "frontend" | "cms";
        fits: string[];
        reads?: string[];
        memory_mb: number;
        looks: string;
        adapter: string;
    };
}
export declare const TEMPLATES_DIR: string;
export declare function loadCatalog(dir?: string): TemplateEntry[];
/** {name}-style placeholders; unknown ones become empty. */
export declare function fill(tpl: string, vars: Record<string, string | number | undefined>): string;
/** Set KEY=value lines in a .env text (replace existing keys, append new ones). */
export declare function mergeEnv(text: string, values: Record<string, string>): string;
export declare const siteTemplateTool: Tool;
