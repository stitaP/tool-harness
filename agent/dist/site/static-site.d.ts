/** Structured blocks a page can be asked for. The model fills their data; the theme decides their layout. */
export type BlockKind = "facts" | "cards" | "grid" | "timeline";
export interface PageRequires {
    blocks: BlockKind[];
    filterKeys?: string[];
    factYears?: boolean;
}
export interface PageSpec {
    slug: string;
    file: string;
    nav: string; /** what the spec says about the page */
    about?: string;
    requires?: PageRequires;
}
export interface SiteInfo {
    name: string;
    pages: PageSpec[]; /** https://example.org (no trailing slash): enables canonical links and the sitemap */
    baseUrl?: string; /** when the facts were gathered (shown next to every source) */
    factsChecked?: string;
}
/** The pages of the India-toy-crafts example (kept for reference and older callers). */
export declare const EXAMPLE_SITE: SiteInfo;
/**
 * What a page's line in the spec asks for, read with plain patterns: "filterable grid (filter by material and state)",
 * "cards linking to ...", "a timeline", "facts strip" / "sector facts" / "figures" (with "year": every fact has a year).
 */
export declare function requirementsFor(line: string): PageRequires;
/** The site's name (the spec's first heading, before any dash), its pages (every .html file in its "Pages" section, in
 * order) and what each page's line asks for. */
export declare function siteFromSpec(spec: string): SiteInfo;
export declare function saveSite(contentDir: string, site: SiteInfo): void;
export declare function loadSite(contentDir: string): SiteInfo | null;
/** Content page with no required blocks (kept for callers that do not know the page). */
export declare const pageSchema: {
    type: string;
    additionalProperties: boolean;
    required: string[];
    properties: {
        sections: {
            type: string;
            minItems: number;
            maxItems: number;
            items: {
                type: string;
                additionalProperties: boolean;
                required: string[];
                properties: {
                    heading: {
                        maxLength?: number | undefined;
                        type: string;
                        minLength: number;
                    };
                    paragraphs: {
                        type: string;
                        items: {
                            maxLength?: number | undefined;
                            type: string;
                            minLength: number;
                        };
                    };
                    bullets: {
                        type: string;
                        items: {
                            maxLength?: number | undefined;
                            type: string;
                            minLength: number;
                        };
                    };
                };
            };
        };
        sources: {
            type: string;
            items: {
                type: string;
                additionalProperties: boolean;
                required: string[];
                properties: {
                    label: {
                        maxLength?: number | undefined;
                        type: string;
                        minLength: number;
                    };
                    url: {
                        type: string;
                        pattern: string;
                    };
                };
            };
        };
        title: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
        description: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
        h1: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
        intro: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
    };
};
/** Sources page: its link list is built from every other page's sources; this file holds the intro and the pending list. */
export declare const sourcesPageSchema: {
    type: string;
    additionalProperties: boolean;
    required: string[];
    properties: {
        sections: {
            type: string;
            minItems: number;
            maxItems: number;
            items: {
                type: string;
                additionalProperties: boolean;
                required: string[];
                properties: {
                    heading: {
                        maxLength?: number | undefined;
                        type: string;
                        minLength: number;
                    };
                    paragraphs: {
                        type: string;
                        items: {
                            maxLength?: number | undefined;
                            type: string;
                            minLength: number;
                        };
                    };
                    bullets: {
                        type: string;
                        items: {
                            maxLength?: number | undefined;
                            type: string;
                            minLength: number;
                        };
                    };
                };
            };
        };
        title: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
        description: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
        h1: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
        intro: {
            maxLength?: number | undefined;
            type: string;
            minLength: number;
        };
    };
};
export declare const keyName: (k: string) => string;
/** The schema for one page: the base fields plus every block the spec asks this page for (required). */
export declare function pageSchemaFor(site: SiteInfo, page: PageSpec): any;
/** The page's requirements in words, for the model's prompt and the kanban card. */
export declare function describeRequires(site: SiteInfo, page: PageSpec): string[];
export interface Block<T> {
    heading?: string;
    items: T[];
}
export interface PageContent {
    title: string;
    description: string;
    h1: string;
    intro: string;
    sections: {
        heading: string;
        paragraphs?: string[];
        bullets?: string[];
        links?: {
            label: string;
            url: string;
        }[];
    }[];
    sources?: {
        label: string;
        url: string;
    }[];
    facts?: Block<{
        label: string;
        value: string;
        year?: string;
    }>;
    cards?: Block<{
        title: string;
        text: string;
        link: string;
    }>;
    grid?: Block<{
        title: string;
        summary: string;
        [k: string]: string;
    }>;
    timeline?: Block<{
        date: string;
        text: string;
    }>;
}
/** Validation of the JSON Schema subset the pack uses: type, required, properties, additionalProperties, items, min/max items and length, pattern, enum. */
export declare function validate(schema: any, value: any, path?: string): string[];
/** Theme colours; the CSS is built from them and their contrast is measured (WCAG). */
export declare const THEME: {
    ink: string;
    paper: string;
    accent: string;
    muted: string;
    focus: string;
    line: string;
    card: string;
};
/** WCAG contrast ratio of two #rrggbb colours. */
export declare function contrast(a: string, b: string): number;
/** Text/background pairs the theme uses, with their contrast; each must reach 4.5:1 (WCAG AA, normal text). */
export declare function themeContrast(): {
    pair: string;
    ratio: number;
    ok: boolean;
}[];
export declare const PLACEHOLDER_MARK = "<meta name=\"generator\" content=\"stitap-placeholder\">";
/** "Page | Site", unless the page title already names the site (no "Toys | Toys"). */
export declare function fullTitle(site: SiteInfo, title: string): string;
export declare function renderPage(site: SiteInfo, page: PageSpec, c: PageContent, isPlaceholder?: boolean): string;
export declare const CSS: string;
export declare const JS = "// Progressive enhancement only: the site works without this file.\ndocument.documentElement.classList.add(\"js\");\n";
/** Filters the grid by the selects in .filters (native selects: keyboard and screen-reader friendly). */
export declare const FILTER_JS = "(function () {\n  var form = document.querySelector(\".filters\");\n  if (!form) return;\n  var items = Array.prototype.slice.call(document.querySelectorAll(\".grid-item\"));\n  var count = document.querySelector(\".grid-count\");\n  function apply() {\n    var selects = Array.prototype.slice.call(form.querySelectorAll(\"select[data-filter]\"));\n    var shown = 0;\n    items.forEach(function (li) {\n      var ok = selects.every(function (s) { return !s.value || li.getAttribute(\"data-\" + s.getAttribute(\"data-filter\")) === s.value; });\n      li.hidden = !ok;\n      if (ok) shown++;\n    });\n    if (count) count.textContent = shown + \" of \" + items.length + \" shown\";\n  }\n  form.addEventListener(\"change\", apply);\n  apply();\n})();\n";
/** Problems in a rendered page that browsers forgive but readers and tools do not: unbalanced tags, duplicate ids,
 * images without alt text, heading levels that skip. */
export declare function htmlProblems(html: string): string[];
export interface SiteBuildOptions {
    /** folder with <slug>.json for each page; sources.json holds the sources page's intro and sections */
    contentDir: string;
    outDir: string;
    /** checker to copy into outDir/tests (default: the pack's own check_site.py) */
    checkerPath?: string;
    /** the site's pages; default: contentDir/site.json */
    site?: SiteInfo;
}
export interface PageResult {
    slug: string;
    file: string;
    problems: string[];
}
export interface SiteBuildResult {
    ok: boolean;
    pages: PageResult[];
    checkerOutput: string;
    problems: string[];
    /** names the pages mention that no source covers (listed on the sources page) */
    unsourced: string[];
    /** contrast of the theme's colour pairs (WCAG) and other notes on the build */
    quality: string[];
}
export declare function placeholder(site: SiteInfo, p: PageSpec): PageContent;
/** Shared CSS/JS and the site checker. An existing tests/check_site.py is kept (a project may protect its own). */
export declare function scaffoldSite(outDir: string, checkerPath?: string): void;
/** The sources page's generated sections: each page's links (with when they were checked), then the pages the
 * harness's own research read (content/research.json). Shared by the static build and the CMS publish. */
export declare function sourcesSections(site: SiteInfo, contents: Map<string, PageContent>, contentDir: string): PageContent["sections"];
/** Build the site from its content files. A page without valid content is rendered as a marked placeholder; the result says why. */
export declare function buildSite(o: SiteBuildOptions): SiteBuildResult;
