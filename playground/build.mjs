#!/usr/bin/env node
/** Put the playground in one small folder: node playground/build.mjs [folder]  (default playground/out)
 *  StackBlitz opens that folder from the `playground` branch, so a visitor loads under 2 MB, not the whole repository. */
import { build } from "esbuild";
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path"; import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, ".."), OUT = resolve(process.argv[2] ?? join(HERE, "out")), A = join(ROOT, "agent");
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
await build({ stdin: { contents: `export { Runtime } from "./dist/index.js"; export { startServer } from "./dist/server/http.js";`, resolveDir: A }, bundle: true, minify: true, platform: "node", format: "esm", target: "node20", outfile: join(OUT, "harness.mjs"),
  banner: { js: 'import{createRequire as __r}from"node:module";const require=__r(import.meta.url);' }, external: ["playwright", "playwright-core", "@huggingface/transformers", "tesseract.js", "@wllama/wllama", "convex", "convex/*"], logLevel: "error", legalComments: "none" });
for (const f of ["server.mjs", "practice.mjs"]) copyFileSync(join(HERE, f), join(OUT, f));
for (const d of ["ui", "skills"]) cpSync(join(A, d), join(OUT, d), { recursive: true });   // the app's own screens and skills, unchanged
cpSync(join(A, "templates", "studio"), join(OUT, "templates", "studio"), { recursive: true });   // what pages, dashboards, videos and games are made from
cpSync(join(HERE, "jobs"), join(OUT, "jobs"), { recursive: true }); copyFileSync(join(ROOT, "LICENSE"), join(OUT, "LICENSE"));
writeFileSync(join(OUT, "package.json"), JSON.stringify({ name: "buildbanyan-playground", private: true, type: "module", license: "PolyForm-Noncommercial-1.0.0", scripts: { start: "node server.mjs" }, engines: { node: ">=20.3" }, stackblitz: { installDependencies: false, startCommand: "npm start" } }, null, 2) + "\n");
writeFileSync(join(OUT, ".gitignore"), "my-project/\n");
writeFileSync(join(OUT, "README.md"), readFileSync(join(HERE, "README.md")));
console.log(`playground written to ${OUT}`);
