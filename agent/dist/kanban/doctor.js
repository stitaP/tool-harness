/**
 * Card doctor: problems in a card that no amount of retrying fixes, found by the harness itself (no model call) before
 * the worker starts, and shown in the card and in a block comment. Seen on the cookie board: a card asking for a React
 * .tsx file in a project without React (the file broke the project's type check), a check whose test folder did not
 * exist, a check calling a command that was not installed.
 *
 * Also: the failure signature the board compares between attempts (the same failure twice means retrying will not help),
 * and the progress signature the stall watchdog compares while a worker runs.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
const UI = ["react", "preact", "next", "vue", "svelte", "solid-js", "@angular/core"];
/** Files a model cannot author: downloaded datasets and maps, archives, model weights, databases, binary media. */
export function isDownloadedData(f) {
    return /\.(osm\.pbf|pbf|osm|osrm|mbtiles|zip|gz|tgz|tar|bz2|xz|7z|rar|bin|gguf|safetensors|onnx|pt|pth|ckpt|sqlite3?|db|parquet|feather|npy|npz|h5|png|jpe?g|gif|webp|ico|pdf|mp4|mov|mp3|wav|ogg|woff2?|ttf|otf|xlsx|docx|pptx|jar|whl|exe|dmg|apk)$/i.test(f);
}
/** Card problems with the fix each needs (empty when none are found). */
export function cardDoctor(cwd, c, o = {}) {
    const out = [];
    let pkg = {};
    try {
        pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
    }
    catch { /* none */ }
    const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const ui = UI.filter((d) => d in deps);
    const jsx = (c.files ?? []).filter((f) => /\.(tsx|jsx)$/.test(f));
    if (jsx.length && !ui.length) {
        out.push(`The card asks for ${jsx.join(", ")}, but the project has no UI framework (no React in package.json). Write ${jsx.length === 1 ? "it" : "them"} as plain TypeScript — exported functions, no JSX and no \`import React\` — so the project's \`tsc --noEmit\` keeps passing. Node's test runner cannot load .tsx files: put the logic in a .ts file (for example src/lib/<name>.ts), test that, and have the .tsx file re-export it.`);
    }
    // data a model cannot write: map extracts, archives, model weights, databases, media. A card that lists one as a file to
    // build can never pass (US0183 listed data/maps/ap-telangana.osm.pbf, a large OpenStreetMap download, and looped on it).
    const data = (c.files ?? []).filter(isDownloadedData);
    if (data.length) {
        out.push(`${data.join(", ")} ${data.length === 1 ? "is a binary data file" : "are binary data files"} that you cannot write: ${data.length === 1 ? "it is" : "they are"} downloaded or produced by a tool. ` +
            "Do not create an empty or fake copy. Write the setup script that fetches it instead (a pinned URL, the expected size or checksum, where it goes), make the check test that script and the config that points to the file, and comment on this card that the download needs the owner's approval. A person should remove the file from this card's files.");
    }
    if (c.test_cmd && o.hasCommand) {
        for (const part of c.test_cmd.split(/&&|\|\||;|\|/)) {
            const w = part.trim().split(/\s+/).filter(Boolean);
            let i = 0;
            while (w[i] === "npx" || w[i] === "--no-install")
                i++;
            const cmd = w[i];
            if (!cmd || /^(test|true|false|cd|echo|\[|exit)$/.test(cmd) || cmd.includes("/"))
                continue;
            if (!o.hasCommand(cmd))
                out.push(`The check runs \`${cmd}\`, which is not installed here. ${/^(pytest|python3?|pip3?)$/.test(cmd) ? "" : `Install it into the project first (\`npm install --save-dev ${cmd}\`), then run the check.`}`.trim());
        }
    }
    if (c.test_cmd && c.writes_tests && o.missingPaths) {
        const miss = o.missingPaths(cwd, c.test_cmd);
        if (miss.length)
            out.push(`The check runs ${miss.map((p) => `\`${p}\``).join(", ")}, which do${miss.length === 1 ? "es" : ""} not exist yet: the card's tests must be created there.`);
    }
    // `npm test` / `npm run x` need that script in package.json — without it the check fails whatever the card writes
    if (c.test_cmd) {
        for (const m of c.test_cmd.matchAll(/\bnpm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test|start)\b)/g)) {
            const script = m[1] ?? m[2];
            const body = String(pkg.scripts?.[script] ?? "");
            if (!body || /no test specified|exit 1\s*$/.test(body)) { // npm init's placeholder always fails
                const runner = ["vitest", "jest", "mocha"].find((r) => r in deps);
                out.push(`The check runs \`npm ${m[1] ? "run " : ""}${script}\`, but package.json has ${body ? `only npm init's placeholder "${script}" script, which always fails` : `no "${script}" script`}. Set it first — ` +
                    (runner ? `for example "${script}": "${runner}${runner === "vitest" ? " run" : ""}"` + (c.test_cmd.includes(" -- ") ? `; the words after \`--\` are passed to it` : "")
                        : c.test_cmd.includes(" -- ")
                            ? `for example "${script}": "node --test --test-name-pattern" (Node's built-in runner, nothing to install): the words after \`--\` become the name filter, so put the tests in *.test.mjs files and include that word in each test's name`
                            : `for example "${script}": "node --test" (Node's built-in runner, nothing to install), with the tests in *.test.mjs files`) + ".");
            }
        }
    }
    for (const f of c.files ?? [])
        if (/^(\/|\.\.)/.test(f))
            out.push(`The card lists ${f}, which is outside the project: it cannot be built here.`);
    return out;
}
/** A failure reduced to what stays the same between attempts (no timings, ids or counts of seconds). */
/**
 * The line of a failing check's output that says what failed: the first error line after node's "failing tests:" (or the
 * last error-looking line), never a stack frame. The last line was "at async Test.processPendingSubtests (...)" for every
 * node:test failure, so two different failures looked the same and DineFlow US0463 was blocked as "the same failure twice"
 * (2026-12-06: a broken server, then a missing #dishes row).
 */
export function failureLine(output) {
    const lines = output.split("\n").map((l) => l.trim()).filter(Boolean);
    const noise = (l) => /^at\s|^ℹ\s|^\^+$|^[{}\[\]],?$|^(generatedMessage|code|actual|expected|operator|errno|syscall):/.test(l);
    const isErr = (l) => /Error\b|!==|!=|not ok|did not start|ECONNREFUSED|Cannot find|is not (a function|defined)|expected|timed? ?out/i.test(l);
    const start = lines.findIndex((l) => /failing tests:/.test(l));
    const after = start >= 0 ? lines.slice(start + 1) : lines;
    const err = after.find((l) => !noise(l) && isErr(l) && !/^test at /.test(l)) ?? [...lines].reverse().find((l) => !noise(l) && isErr(l));
    return err ?? [...lines].reverse().find((l) => !noise(l)) ?? "";
}
export function failureSignature(detail) {
    return (detail.split("\n").find((l) => l.trim()) ?? "").trim()
        .replace(/\bin [\d.]+s\b/g, "").replace(/\d+(\.\d+)?\s*(ms|s|seconds|minutes)\b/g, "")
        .replace(/[0-9a-f]{7,40}/g, "#").replace(/\s+/g, " ").slice(0, 200);
}
/** The card's state as the stall watchdog sees it: changes whenever the check result or the missing files change. */
export function progressSignature(reason) {
    return reason.replace(/\bin [\d.]+s\b/g, "").replace(/\(\d+(\.\d+)?\s*m?s\)/g, "").replace(/\d{2}:\d{2}:\d{2}/g, "")
        .replace(/\s+/g, " ").trim().slice(0, 600);
}
/** The project's own command, or one on PATH. */
export function commandExists(cwd, name, path = process.env.PATH ?? "") {
    if (existsSync(join(cwd, "node_modules", ".bin", name)))
        return true;
    return path.split(":").some((d) => d && existsSync(join(d, name)));
}
/**
 * What an npm-script check really runs: `npm test -- cookieNames` with "test": "node --test --test-name-pattern cookieNames"
 * becomes `node --test --test-name-pattern cookieNames cookieNames`. Shown next to a failing check so the model sees the
 * doubled argument instead of re-running the same command. Undefined when the command runs no npm script.
 */
export function expandNpmCheck(cwd, testCmd) {
    let pkg = {};
    try {
        pkg = JSON.parse(readFileSync(join(cwd, "package.json"), "utf8"));
    }
    catch {
        return undefined;
    }
    const parts = [];
    for (const m of testCmd.matchAll(/\bnpm\s+(?:run(?:-script)?\s+([\w:.-]+)|(test|start))\b(?:\s+--\s+([^&|;]*))?/g)) {
        const script = m[1] ?? m[2];
        const body = pkg.scripts?.[script];
        parts.push(body === undefined ? `npm ${script}: no such script in package.json` : `${body}${m[3] ? ` ${m[3].trim()}` : ""}`);
    }
    return parts.length ? parts.join(" && ") : undefined;
}
/**
 * A failing check that names absolute paths outside the project, where the same file exists inside it: the test builds
 * its paths from the wrong folder (one `.parent` / `..` too many or too few). Models stare at the assertion instead of the
 * path, so the hint names both and the fix. Undefined when no such path is in the output.
 */
export function outsidePathHint(cwd, output) {
    const root = resolve(cwd);
    const seen = new Set();
    const hits = [];
    for (const m of output.matchAll(/(\/(?:[\w.@+-]+\/)+[\w.@+-]+)/g)) {
        const p = m[1].replace(/[.,:;)'"]+$/, "");
        if (seen.has(p) || p === root || p.startsWith(root + "/"))
            continue;
        seen.add(p);
        const parts = p.split("/").filter(Boolean);
        for (let i = 1; i < parts.length; i++) {
            const rel = parts.slice(i).join("/");
            if (rel.includes("/") && existsSync(join(root, rel))) {
                hits.push(`\`${p}\` → the project's file is \`${join(root, rel)}\``);
                break;
            }
        }
        if (hits.length >= 3)
            break;
    }
    return hits.length ? `WRONG FOLDER — the check looks outside the project for files that exist inside it:\n${hits.map((h) => `- ${h}`).join("\n")}\n` +
        `The test builds its paths from the wrong base folder (count the .parent / .. steps from the test file to the project root \`${root}\`). Fix the base path in the test; do not move the files.` : undefined;
}
