import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** An app page with the shared look: tokens.css and theme.css after the page's own styles, and the growing tree (tree.js). */
export function uiPage(file: string): string {
  const read = (n: string) => { const p = join(dirname(file), n); return existsSync(p) ? readFileSync(p, "utf8") : ""; };
  const head = `<style>${read("tokens.css")}${read("theme.css")}</style>\n<script data-shared>${read("tree.js")}</script>\n</head>`;
  return readFileSync(file, "utf8").replace("</head>", () => head);   // a function: "$" in the script must not be read as a pattern
}
