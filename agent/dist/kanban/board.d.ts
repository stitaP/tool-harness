import { type Capability } from "./capabilities.js";
import { type BoardMemory } from "./memory.js";
import type { Runtime } from "../runtime/runtime.js";
import { type Tool } from "../tools/types.js";
import { Boards, type CardRef } from "./boards.js";
import { Projects } from "./projects.js";
import type { Step } from "../tools/webtest.js";
export type CardStatus = "backlog" | "ready" | "running" | "review" | "blocked" | "done";
export type CardType = "epic" | "task" | "bug";
export interface CardComment {
    id?: string;
    at: number;
    by: string;
    text: string;
    reply_to?: string;
}
export interface CardCommit {
    hash: string;
    message: string;
    at: number;
}
export interface StatusChange {
    at: number;
    from: CardStatus | null;
    to: CardStatus;
    by: string;
    reason?: string;
}
export interface TestResult {
    at: number;
    cmd: string;
    code: number;
    output: string;
}
export interface Card {
    id: string;
    title: string;
    body: string;
    status: CardStatus;
    priority: number;
    depends_on: string[];
    review: boolean;
    comments: CardComment[];
    session_id?: string;
    result?: string;
    created_at: number;
    updated_at: number;
    attempts: number;
    key?: string;
    type?: CardType;
    parent?: string;
    links?: string[];
    acceptance?: string[];
    test_cmd?: string;
    test_result?: TestResult;
    spec?: string;
    cwd?: string;
    functional?: Step[];
    /** this card's check may run longer than kanban.test_timeout_s (recording a tutorial video takes minutes) */
    test_timeout_s?: number;
    /** the last failure's signature and how many attempts in a row failed the same way (same twice: retrying will not help) */
    last_failure?: string;
    same_failures?: number;
    /** the model API refused for load this many times in a row; the card is not offered again before retry_after (ms) */
    rate_limited?: number;
    retry_after?: number;
    /** kanban.worktrees: the git worktree this card's worker uses until the card is merged */
    worktree?: {
        path: string;
        branch: string;
        root: string;
        base: string;
        cwd: string;
    };
    board?: string;
    refs?: CardRef[];
    summary?: string;
    test_cases?: string[];
    /** name of a working folder of the board's project (projects.ts) the ticket is worked in */
    folder?: string;
    kind?: "tests" | "story" | "gate" | "base";
    section?: string;
    files?: string[];
    exports?: Record<string, string[]>;
    order?: number;
    /** the ticket writes the tests its test_cmd runs (tickets made from a design), so they need not exist before it starts */
    writes_tests?: boolean;
    /** problems the automatic story check could not fix: a person should look before approving */
    review_flags?: string[];
    verification?: {
        at: number;
        ok: boolean;
        report: string;
        shots: number;
    };
    /** attempts cut short by a restart or crash: not counted as attempts; a card that is interrupted this often is blocked */
    interrupts?: number;
    /** tools the worker gets for this card (a narrow set for a small model); default: the profile's tools */
    tools?: string[];
    /** ready tools the harness matched to this card (Tool Store, service packs, project modules, the capability index) */
    reuse?: {
        id: string;
        kind: string;
        summary: string;
        how?: string;
        score: number;
        hits: string[];
    }[];
    /** what the card's workers called: terminal vs ready tools (store / capability / adopt) — the board's reuse rate */
    tool_use?: {
        terminal: number;
        files: number;
        ready: number;
        other: number;
        ready_ids: string[];
    };
    branch?: string;
    checkpoint?: {
        head: string;
        stash?: string;
        at: number;
    };
    commits?: CardCommit[];
    history?: StatusChange[];
    /** hybrid mode: who works the card. "local" (or unset) = this board's workers (the local model); any other name
     *  ("claude", a person) = an external worker: the local dispatcher leaves it alone and that worker calls `kanban done` */
    assignee?: string;
}
export type NewCard = {
    title: string;
    body?: string;
    priority?: number;
    depends_on?: string[];
    status?: CardStatus;
    review?: boolean;
    type?: CardType;
    parent?: string;
    links?: string[];
    acceptance?: string[];
    test_cmd?: string;
    spec?: string;
    cwd?: string;
    functional?: Step[];
    board?: string;
    folder?: string;
    summary?: string;
    test_cases?: string[];
    kind?: Card["kind"];
    section?: string;
    files?: string[];
    exports?: Record<string, string[]>;
    order?: number;
    writes_tests?: boolean;
    review_flags?: string[];
    test_timeout_s?: number;
    tools?: string[];
    assignee?: string;
    /** an explicit key; otherwise an epic is the next main feature (MF010) and a story is numbered after it (US0101) */
    key?: string;
};
/**
 * PATH for a card's check: the project's own tools first, like `npm run` does — node_modules/.bin of the folder and
 * of each folder above it — so a check can call markdownlint, tsc, eslint … that the card installed with npm.
 */
export declare function checkPath(cwd: string, path?: string): string;
/**
 * Paths a check command needs that do not exist yet: the test folders/files of pytest, jest, vitest, mocha, node --test,
 * and the script of python/node/sh x. A card that writes its own tests must create them THERE; models put tests in their
 * usual tests/ folder instead and the check keeps saying "file or directory not found".
 */
export declare function missingCheckPaths(cwd: string, testCmd: string): string[];
/**
 * Project files reachable through relative imports from `files` (JS/TS `from "./x.ts"` / `import("../y")`, Python
 * `from .x import` stays out), so committing a card's files also commits the helpers they need. Folders are expanded to
 * their code files. Only paths inside cwd; at most 200 files.
 */
export declare function importClosure(cwd: string, files: string[]): string[];
/** The folders and files a check command runs, existing or not (pytest legal → legal; python scripts/x.py → scripts/x.py). */
/**
 * The code a card removed from its files (deleted lines of `git diff <before its first commit>..HEAD`), for a restore card:
 * with a small context window the model had no room to dig it out with git show before it was pushed to write
 * (DineFlow US0456 was blocked twice asking to read). Capped; empty when there is no history.
 */
export declare function removedCode(cwd: string, key: string, files: string[], max?: number, focus?: string[]): string;
/** What a check calls: the URL paths (/api/orders, /events) and imported names in its test files. */
export declare function focusOf(cwd: string, testCmd: string): string[];
export declare function checkPathsOf(cwd: string, testCmd: string): string[];
/**
 * `node --test tests/grid/`: since Node 21 the arguments are file globs, and a folder is loaded as a module
 * ("Cannot find module …/tests/grid"), so the check fails while every test passes (GridSight US0021, 53/53).
 * A folder argument of `node --test` becomes the glob of the test files under it.
 */
export declare function nodeTestDirs(cmd: string, cwd: string): string;
/**
 * A fingerprint of the work in the folder (tracked changes and untracked files), so the no-progress stop counts real
 * edits as progress: US0412 was stopped after 46 min of edits to orders.ts and server.mjs because its check kept
 * saying the same last file was missing.
 */
export declare function workFingerprint(cwd: string): Promise<string>;
/** Files named in a card's "REUSE FIRST" section (absolute paths; a folder counts by its code files). */
export declare function reuseFirstSources(body: string): {
    path: string;
}[];
/** Every name the test files import from the module node complained about, that the module does not export. */
export declare function missingExportsHint(cwd: string, paths: string[], out: string): string;
/**
 * A browser test whose Playwright wants a browser build that is not downloaded ("Executable doesn't exist at
 * …/ms-playwright/chromium_headless_shell-1255/…"): the project installed its own, newer playwright, and downloads need the
 * owner. The harness's playwright-core matches the browsers on this machine; say how to load it (GridSight US0241 spent
 * two attempts looking for another browser, 2026-12-07).
 */
export declare function playwrightBrowserHint(out: string, harnessPkg?: string, cache?: string): string | undefined;
/** What to tell a worker whose check was killed for running too long. */
export declare function checkTimeoutHint(cmd: string, seconds: number): string;
/** sh -n on a command: the parse error's first line, or null when the shell accepts it. */
export declare function badShell(cmd: string): string | null;
export declare class KanbanBoard {
    private rt;
    /** background work started by a finished card (capability wiki pages); shutdown waits for it */
    private pending;
    /** wiki pages of worktree cards, written once their work is merged into the main checkout */
    private afterMerge;
    private pendingAbort;
    private working;
    /** Card sessions still finishing (after their runners were interrupted at shutdown), waited for at most `ms`. */
    settleWork(ms?: number): Promise<void>;
    drain(): Promise<void>;
    /** cancel background work still running (its open model request would keep the process alive after shutdown) */
    abortPending(): void;
    private active;
    /** named boards, the active board, saving/restoring, and links between tickets on any board */
    readonly boards: Boards;
    /** projects: named groups of boards with their working folders */
    readonly projects: Projects;
    /** fetch used to ask container registries whether pinned images exist (tests replace it) */
    imageFetch?: (url: string, init?: any) => Promise<{
        ok: boolean;
        status: number;
        json(): Promise<any>;
    }>;
    /**
     * Set while a swarm Manager (swarm.ts) runs this process's board: the Manager assigns cards (health, cool-down, load), so
     * tick() must not run the board's own model allocation as well. GridSight 2026-12-08: with use_free_agents on, the two
     * took US0245 from each other 483 times in 45 minutes (Manager → mistral, allocator → the idle agent) and it never started.
     */
    swarmManaged: boolean;
    constructor(rt: Runtime);
    isActive(id: string): boolean;
    private get cfg();
    /** Tickets of one board (default: the active board), highest priority first. */
    list(status?: CardStatus, boardId?: string): Card[];
    /** Tickets of every board. */
    listAll(status?: CardStatus): Card[];
    /** Look a card up by id or by key (PT-12, case-insensitive). */
    get(ref: string): Card | null;
    private need;
    private save;
    /** the kanban section of the config (read-only use outside this class) */
    get settings(): {
        workers: number;
        worktrees: boolean;
        escalate_to: string;
        worker_web: boolean;
        enabled: boolean;
        guard_chat_writes: boolean;
        cwd: string;
        max_attempts: number;
        test_timeout_s: number;
        attempt_minutes: number;
        enforce_commit_keys: boolean;
        verify: boolean;
        worker_tier: "auto" | "fast" | "strong";
        default_board: string;
        tier_by_kind: Record<string, "fast" | "strong">;
        numbering: {
            feature_prefix: string;
            story_prefix: string;
            bug_prefix: string;
            feature_digits: number;
            story_digits: number;
        };
        import_draft: boolean;
        design: {
            max_searches: number;
            max_cited: number;
            pages_per_question: number;
            pdfs_per_question: number;
            research_rounds: number;
            max_pdf_mb: number;
            prior_art: boolean;
            max_repos: number;
            max_repo_mb: number;
            check_references: boolean;
            stories_per_epic: number;
            search_delay_ms: number;
        };
    };
    private get numbering();
    /** The next main-feature key: MF001, MF002 … numbered across every board. */
    featureKey(): string;
    /** The feature number of a main-feature key (MF010 → "010"), or null when the key is not one. */
    featureNumber(key?: string): string | null;
    /** The next child key under a main feature: MF010 → US0101, US0102 … (bugs: BG0101 …). */
    childKey(featureKey: string, type?: CardType): string;
    /** Why a story/bug cannot be created under `parent`: it needs a main feature (MF###) to belong to. */
    private needFeature;
    create(p: NewCard): Card;
    update(ref: string, patch: Partial<Card>, meta?: {
        by?: string;
        reason?: string;
    }): Card;
    comment(ref: string, text: string, by?: string, reply_to?: string): Card;
    /** Delete a card that has not been worked (used when a plan is re-imported in more detail). */
    remove(ref: string): boolean;
    /** Delete a card and clean up what pointed at it: dependencies and links on any board. */
    removeCard(id: string): boolean;
    /** An epic is running while any child runs/is ready, blocked if a child is, done when all children are done. */
    private rollup;
    cwdOf(c: Card): string;
    /** The card's project folder in the main checkout (never its worktree): where the capability index lives. */
    projectDirOf(c: Card): string;
    private gitDir;
    /** Record a commit on the card (idempotent on hash). */
    linkCommit(ref: string, commit: {
        hash: string;
        message?: string;
    }): Card;
    /** Find commits whose message starts with the card key and link them. Returns the number of new links. */
    syncCommits(ref: string): Promise<number>;
    beginGit(c: Card): Promise<void>;
    /**
     * The check passed but the worker never committed (seen: a model re-checking finished work for hours instead of running
     * git commit). Commit the card's own files — its listed files and the paths its check runs — under its key, so a
     * finished card is not failed for a missing commit. Nothing else in the working tree is touched. (cfg kanban.auto_commit)
     */
    /**
     * The test files a card that writes its own tests is checked with (the files whose test names match its check's name
     * filter). They are the card's work too: US01526's tests/maps.test.ts was never committed, because only card.files
     * were checked, so a clean checkout lost the card's tests.
     */
    private ownTestFiles;
    private autoCommit;
    /** Null when the card's work is in git under its key; otherwise what is missing. Cards outside a git repo are not checked. */
    private uncommitted;
    endGit(c: Card): Promise<void>;
    /**
     * The JavaScript tools a card's done command runs through npx/npm when the project has no package.json yet. Measured with
     * Flint 40B: the first cookie card's check was "npx tsc --noEmit && npx eslint …" in an empty folder; no card set the project
     * up, and the worker spent two hours reading the spec and searching the disk for a project that did not exist.
     */
    missingBase(c: Card): string[];
    /** The setup card that gives the project what its cards' checks run (one per board and folder, reused while it is open). */
    private baseCard;
    /**
     * Whether the card must write its own check's tests: marked so, or the check runs a test path that does not exist
     * and no other open card on the board will provide it (no tests card, no card listing a file there). Without this a
     * card like "pytest operations -q" with no operations/ folder is told "the tests are provided" and can never pass.
     */
    writesOwnTests(c: Card): boolean;
    private missingTestFiles;
    /**
     * The card's done checks without changing its state: files built (no placeholders), work committed under the key,
     * and the test command. A worker's goal loop asks this after each turn instead of a judge model; the reason carries
     * the real failure (the test output), which is what the next turn needs to fix.
     */
    /** Merge the base branch into a worktree card that conflicted with it before; the conflict as a sentence, or "". */
    private catchUpWithBase;
    quickCheck(ref: string): Promise<{
        done: boolean;
        reason: string;
    }>;
    /** The card's check run before the worker starts, as a prompt section: what already passes and what is left. */
    private stateNote;
    /**
     * A card writing its own tests whose name filter only matches OTHER cards' tests: `npm test -- fleet` passed on
     * US01524's "evFleet: …" tests while US01523 had none. The card's tests are the files its commits or its uncommitted
     * work touch. Empty when there is no filter, no git, or one matching file is the card's.
     */
    private othersTestsOnly;
    /** Fixed-answer stub routes in the files this card changed (committed under its key, or uncommitted now). */
    private stubRoutesOf;
    /** Run the card's test command. The result is stored on the card. */
    /**
     * The project's readiness check: the command in <project>/.stitap/ready-check (first line that is not a comment), else
     * kanban.ready_cmd; null when the project has none. Many workers share one checkout, so one worker's half-written file
     * can stop the app for all (DineFlow 2026-12-06: a duplicate import in routes/index.ts stopped the server and every
     * other card's tests failed for reasons that were not theirs).
     */
    readyCheck(c: Card): Promise<{
        ok: boolean;
        out: string;
        cmd: string;
        mine: boolean;
    } | null>;
    runTests(ref: string): Promise<TestResult>;
    /** Move a card to done only if its tests pass. */
    complete(ref: string, by?: string): Promise<{
        card: Card;
        passed: boolean;
        detail: string;
    }>;
    /**
     * The status after a failed attempt. The same failure as the previous attempt `kanban.same_failure_limit` times in a
     * row (default 2) blocks the card with the doctor's diagnosis instead of spending the remaining attempts on it.
     */
    private failStatus;
    /**
     * A card whose own check passes but which keeps breaking earlier cards' checks (a rewrite that dropped what they relied
     * on) gets one follow-up card per broken card: "make <its check> pass again without breaking <this card's check>". The
     * follow-ups run one after another (they edit the same files), the card waits on them (depends_on) and gets fresh
     * attempts to close. DineFlow US0451 used all five attempts on four regressions at once; one at a time is a card a
     * small model can finish.
     */
    splitRegressions(c: Card, detail: string): Card[];
    /**
     * Add the test files of a card's check to the project's .stitap-protected (file tools never write there), with a note
     * naming the card. Returns the files newly locked. Shared helpers are not locked: only files named in the check.
     */
    lockTests(c: Card): string[];
    /**
     * Strong copy-from matches (modules from example projects or other projects) that the card's files do not build on.
     * Used = a changed file imports it, or shares at least a fifth of its meaningful lines; `NO REUSE: <reason>` in a card
     * file opts out (logged on the card).
     */
    reuseMissing(c: Card, cwd: string): Promise<{
        id: string;
        summary: string;
        path: string;
    }[]>;
    /** The card doctor for this card (see doctor.ts). */
    doctor(c: Card): string[];
    /** Every capability source for a card's project: Tool Store, service packs, project modules, project and shared index. */
    capabilities(c: Card): Promise<Capability[]>;
    /** The same for any project folder (the capability tool uses it outside a card); `home` holds the project index. */
    capabilitiesAt(cwd: string, home?: string): Promise<Capability[]>;
    /** Match ready tools to the card and keep them on it (shown in its prompt, its tool list and its doctor notes). */
    matchReuse(c: Card): Promise<Card>;
    globalIndex(): string;
    /** New code files of the card whose exports an existing module already has. */
    private duplicates;
    /**
     * The memory of finished work: record the card's code modules in the project and shared capability index, count the
     * ready tools it used, and store its tool-use mix (the board's reuse rate). Never fails the card.
     */
    private harvest;
    /** Backfill the capability index from cards already done (their code modules, with their checks). */
    harvestDone(boardId?: string): {
        cards: number;
        modules: number;
    };
    /** Tool calls made in the card's worker session(s). */
    private sessionCalls;
    /** Finished cards of the same board whose check passed before and fails now. */
    private regressions;
    /** Browser verification runs at the phase gate (and for hand-made cards with a spec), not after every story of a phase. */
    private wantsVerification;
    /** Full phase verification (built, unit, navigate, screenshots, functional, regression). Evidence is stored on the card. */
    verify(ref: string): Promise<import("./verify.js").VerifyReport>;
    /** Write tests/verify/<phase>.verify.test.mjs from the card's spec. */
    genTests(ref: string): string;
    /** Re-run tests for done cards; a failure reopens the card and files a linked bug. */
    regression(ref?: string): Promise<string>;
    ready(): Card[];
    /** When the next card held back by a model API back-off may run (ms), or 0 when none is waiting. */
    nextRetry(): number;
    /** a card assigned to a swarm agent (config agents.<name>.swarm) is worked here, as that agent */
    isSwarmAgent(name?: string): boolean;
    /** Agent is eligible to run on a board: either enabled in swarm OR configured cleanly & selected on board. */
    canRunAgent(name?: string, boardId?: string): boolean;
    /** cards each agent is working now */
    activeByAgent(): Record<string, number>;
    /** Inventory of all agents & models with live busy/free status for board assignment UI and smart model-to-story routing. */
    availableAgentsForBoard(boardRef?: string): {
        name: string;
        model: string;
        base_url: string;
        strengths: string[];
        max_parallel: number;
        has_key: boolean;
        enabled: boolean;
        busy_count: number;
        queued_count: number;
        free: boolean;
        selected: boolean;
    }[];
    /**
     * Smartly match models to user stories on a board based on selected board agents,
     * free/unassigned agent preference, story kind (ui/backend/ml/tests/docs/research),
     * model strengths, telemetry health, and balanced concurrency load.
     */
    allocateModelsForBoard(boardRef?: string, opts?: {
        reassign?: boolean;
        onlyFree?: boolean;
    }): {
        board_id: string;
        board_name: string;
        candidates: string[];
        free_unassigned: string[];
        assignments: {
            key: string;
            title: string;
            kind: string;
            assignee: string;
            model: string;
        }[];
    };
    /** Hybrid mode: the keys of open cards assigned to an external worker, which the commit hook also accepts. */
    writeExternalKeys(gitDir: string): void;
    /** Put cards that were left running by a crash or power cut back on the queue. */
    /** `board`: only that board's cards (a swarm restarting must not re-queue the cards another swarm on the profile is running). */
    recover(board?: string): Card[];
    /** Remove the commit-key lock when it holds this card's key. */
    releaseLock(c: Card): void;
    /** "Stop" pressed by the user: no card is started until Resume/Dispatch. Survives a restart. */
    get paused(): boolean;
    setPaused(b: boolean): void;
    private stopped;
    /** Interrupt every running worker, put its card back on the queue (the attempt is not counted) and stop dispatching. */
    stopAll(): string[];
    tick(): Promise<number>;
    /** Each attempt must try something different, and from the second one on it must look things up on the web. */
    attemptPlan(n: number, max: number): string;
    /** A spec too long to read in one go (a whole design book): the worker searches it instead. */
    private specIsLarge;
    /**
     * What earlier cards left for every later card: the project's shape, the checks that must keep passing, and the tools
     * already installed. It changes only when a card finishes, so it stays in the cached start of the prompt card to card.
     */
    /** The board's memory; built once from the cards already done when the board has none yet. */
    boardMemory(board?: string): BoardMemory;
    private projectNotes;
    /** the context window of the agent this card runs on: agents.<name>.model.context_window (a number, or `auto` = the
     * window the endpoint reported, capped by context_budget), else the main model's; 0 when unknown. Read from
     * agents.<name>.context_window before 2026-12-06, which no config sets, so the lean prompt never switched on. */
    private agentWindow;
    private buildPrompt;
    work(ref: string): Promise<Card>;
    /**
     * kanban.worktrees: the card's worker gets its own git worktree on branch kanban/<KEY>, so several workers never edit
     * the same checkout. Skipped (the card runs in the main checkout) when the checkout has uncommitted changes: the
     * worktree would not contain them, e.g. reference tests copied in but not committed.
     */
    private openCardWorktree;
    /** Merge a done card's worktree branch into the branch it came from, then remove the worktree. Conflicts → review. */
    /** cards whose worktree merge is in progress: tick() and the worker's finish both merged US0058 at once (2026-12-07) */
    private merging;
    mergeCardWorktree(ref: string): Promise<void>;
    private mergeCardWorktreeNow;
    fmt(c: Card): string;
    show(ref: string): string;
    /** One line per board: name, progress, active/archived. */
    describeBoards(): string;
    board(): string;
    report(): string;
}
export declare const kanbanTool: Tool;
/** The distinct, domain-specific words of a match: structure words dropped, and a word that starts another (serv/server) counted once. */
export declare function domainHits(hits: readonly string[]): string[];
/**
 * A hard reuse demand needs a shared word that names the module itself (its file or folder): "grid", "comment" for
 * gridsight/public/js/grid-comments.mjs. Words that only sit in its body or summary (start, stop, thread, poll, load …)
 * made PortalForge US0313 (a llama.cpp server manager) "REUSE MISSING" GridSight's cell comments module and block with
 * 12/12 tests passing (2026-12-08). The soft READY TOOLS hint still lists such matches.
 */
export declare function namesSubject(id: string, hits: readonly string[], title?: string, summary?: string): boolean;
/** Files a running app or its tests rewrite: SQLite databases and their journals. */
export declare const RUNTIME_DATA: RegExp;
/**
 * A tracked SQLite file that the server or tests rewrote is not work: it made the main checkout "dirty", so worktrees
 * were skipped (GridSight US0031 then built straight in main) and every merge into main failed with "your local changes
 * to data/gridsight.db would be overwritten" (GridSight US0022, US00210, 2026-12-07). Stash those files (recoverable with
 * `git stash list`) and nothing else; returns the files stashed.
 */
export declare function stashRuntimeData(root: string, why: string): Promise<string[]>;
