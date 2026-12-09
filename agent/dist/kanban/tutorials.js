/**
 * How-to videos for a finished app. When the swarm finishes a board of a major app (kanban.tutorials, on by default), it
 * adds an epic "How-to videos" with one card per main user-facing feature, and keeps going until they are recorded. The
 * cards use the bundled app-tutorial-video skill: the real app is driven in a browser with genuine clicks and narrated,
 * and each card's check records its video again and checks the MP4 (size, sound, length, not blank).
 * Added 2026-12-07 after the owner asked for the harness to make tutorial videos after building a major app.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
export const TUTORIAL_SECTION = "tutorials";
/** Features with no screen of their own: a video of them would show nothing a user does. */
const BACKSTAGE = /\b(api|backend|server|storage|database|db|schema|data ?model|persistence|infra\w*|ci|pipeline|tests?|testing|security|auth\w* backend|performance|refactor\w*|docs?|documentation|deploy\w*|logging|monitoring|migrations?|seed\w*|config\w*|build|tooling)\b/i;
const FRONT = /\b(ui|screen|page|dashboard|app|view|editor|grid|chart|form|portal|console|shop|checkout|onboarding|sign[- ]?in|search)\b/i;
/** Does the project have pages a user opens in a browser? (an index.html outside node_modules, up to 4 folders deep) */
export function hasWebUi(dir, depth = 0) {
    if (depth > 4 || !existsSync(dir))
        return false;
    let ents = [];
    try {
        ents = readdirSync(dir, { withFileTypes: true });
    }
    catch {
        return false;
    }
    for (const e of ents)
        if (e.isFile() && /^index\.html?$/i.test(e.name))
            return true;
    for (const e of ents)
        if (e.isDirectory() && !/^(node_modules|\.git|\.stitap.*|dist-test|coverage|out|media)$/.test(e.name) && hasWebUi(join(dir, e.name), depth + 1))
            return true;
    return false;
}
/** The app's name: the title of its design doc (design/*.md, "# GridSight: …" → GridSight), else the folder name. */
export function appNameOf(project) {
    try {
        const doc = readdirSync(join(project, "design")).filter((f) => /\.md$/i.test(f)).sort()[0];
        const t = doc && readFileSync(join(project, "design", doc), "utf8").match(/^#\s+(.+)$/m)?.[1];
        if (t)
            return t.split(":")[0].trim();
    }
    catch { /* no design folder */ }
    return basename(project);
}
export const slugOf = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32).replace(/-+$/, "") || "feature";
/**
 * The tutorial cards for a finished board, or [] when it needs none: already has them, too small to be a major app
 * (fewer than `minDone` done stories), or no web UI. Pure: the caller creates the cards.
 */
export function planTutorials(cards, project, app, o = {}) {
    if (cards.some((c) => c.section === TUTORIAL_SECTION))
        return null;
    const stories = cards.filter((c) => c.type !== "epic");
    if (stories.filter((c) => c.status === "done").length < (o.minDone ?? 12))
        return null;
    if (!hasWebUi(project))
        return null;
    const doneUnder = (k) => stories.filter((c) => c.parent === k && c.status === "done").length;
    const features = cards.filter((c) => c.type === "epic" && doneUnder(c.key) >= 2)
        .filter((e) => FRONT.test(e.title) || !BACKSTAGE.test(e.title))
        .sort((a, b) => doneUnder(b.key) - doneUnder(a.key) || (a.priority ?? 0) - (b.priority ?? 0))
        .slice(0, Math.max(0, (o.maxVideos ?? 6) - 1));
    const total = features.length + 1;
    const run = (id) => `node media/tutorials/run.mjs ${id} && node media/tutorials/check-video.mjs media/tutorials/out/${id}.mp4`;
    const common = [
        `Use the app-tutorial-video skill: run skill_view app-tutorial-video first and follow it (copy lib.mjs, run.mjs and check-video.mjs from the skill folder; do not write your own recorder).`,
        `The video must show the REAL ${app} working: genuine clicks and typing on the running demo copy, narration in plain words, a title card "${app} · Tutorial n of ${total}" (titleCard(n, name, subtitle, items, "${app}", ${total})). No placeholder, still image or copied video; no secrets on screen.`,
        `Recording takes minutes: run it with background=true and wait for it with process_manage, as the terminal tool says.`,
        `If the app is broken on a screen you need (an error, an empty page, a missing button), fix the app first, keep its tests passing, then record.`,
    ];
    const first = "t01-getting-started";
    const out = [{
            title: `How-to video 1: getting started with ${app}`,
            body: [
                `Set up tutorial recording for ${app} and record the first how-to video: what ${app} is for, signing in, and a tour of the main screen.`,
                `Make media/tutorials/seed.mjs (demo data and demo accounts in a separate data folder) and media/tutorials/common.mjs (BASE, starts the demo server itself when DEMO_BASE is not set, demoSignIn through the app's login API). Add media/tutorials/out/ to .gitignore.`,
                `Tutorial file: media/tutorials/${first}.mjs with id "${first}". Then write media/tutorials/README.md listing the videos.`,
                ...common,
            ].join("\n\n"),
            files: ["media/tutorials/lib.mjs", "media/tutorials/run.mjs", "media/tutorials/check-video.mjs", "media/tutorials/common.mjs", `media/tutorials/${first}.mjs`],
            acceptance: [`node media/tutorials/run.mjs ${first} records out/${first}.mp4 with nothing else running`, "check-video.mjs passes on it", "the video shows the app signed in and working, never an error page"],
            test_cmd: run(first), test_timeout_s: 900, writes_tests: true, section: TUTORIAL_SECTION, priority: 4000,
        }];
    features.forEach((f, i) => {
        const n = i + 2, id = `t${String(n).padStart(2, "0")}-${slugOf(f.title)}`;
        const did = stories.filter((c) => c.parent === f.key && c.status === "done").map((c) => `- ${c.key} ${c.title}`).slice(0, 12).join("\n");
        out.push({
            title: `How-to video ${n}: ${f.title}`,
            body: [
                `Record how-to video ${n} of ${total} for ${app}: how a user does the main tasks of the feature ${f.key} "${f.title}". Show the tasks a new user needs, start to finish, on demo data.`,
                `What this feature does (its finished stories):\n${did}`,
                `If this feature has no screen of its own, show the screen where its result appears.`,
                `Tutorial file: media/tutorials/${id}.mjs with id "${id}" (reuse common.mjs and seed.mjs from video 1; add demo data there if this video needs it). Add the video to media/tutorials/README.md.`,
                ...common,
            ].join("\n\n"),
            files: [`media/tutorials/${id}.mjs`],
            acceptance: [`node media/tutorials/run.mjs ${id} records out/${id}.mp4`, "check-video.mjs passes on it", `the video shows ${f.title} being used, never an error page`],
            test_cmd: run(id), test_timeout_s: 900, writes_tests: true, section: TUTORIAL_SECTION, priority: 4000 + n,
            depends_on: ["__FIRST__"],
        });
    });
    return {
        epic: { title: `How-to videos for ${app}`, type: "epic", section: TUTORIAL_SECTION, priority: 4000,
            body: `Narrated how-to videos of the finished ${app}, recorded from the real app with the app-tutorial-video skill. Added by the harness when the board finished (kanban.tutorials).` },
        stories: out,
    };
}
/** Create the tutorial cards on the active board. Returns the new story keys ([] when none were needed). */
export function addTutorialCards(K, project, app, o = {}) {
    const plan = planTutorials(K.list(), project, app, o);
    if (!plan)
        return [];
    const epic = K.create({ ...plan.epic, status: "ready" });
    const keys = [];
    let first;
    for (const s of plan.stories) {
        const c = K.create({ ...s, parent: epic.key, status: "ready", depends_on: (s.depends_on ?? []).map((d) => d === "__FIRST__" ? first.id : d) });
        first ??= c;
        keys.push(c.key);
    }
    return keys;
}
