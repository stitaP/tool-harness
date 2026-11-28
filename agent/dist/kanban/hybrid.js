export const LOCAL = "local";
export const isLocal = (c) => !c.assignee || c.assignee === LOCAL;
/** Words that mark work a small local model usually cannot finish alone. */
const HARD = [
    [/\b(auth|login|log in|password|session|token|registration|register|permission|security|encrypt)/i, "security / accounts"],
    [/\b(ui|screen|page|dashboard|frontend|front end|mobile|app shell|pwa|layout|css)\b/i, "user interface"],
    [/\b(integrat|wire|bridge|end[- ]to[- ]end|e2e|webhook|api client)/i, "integration across systems"],
    [/\b(docker|compose|deploy|kubernetes|infra|server set ?up|migration)/i, "infrastructure"],
    [/\b(payment|upi|refund|money|gateway)/i, "money"],
    [/\b(refactor|architecture|design the|redesign)/i, "design"],
];
/** Suggest who should work each open card. `external` is the name of the frontier worker (default "claude"). */
export function planHybrid(cards, external = "claude") {
    const out = [];
    for (const c of cards) {
        if (c.type === "epic" || c.status === "done" || c.status === "running")
            continue;
        const text = `${c.title}\n${c.body ?? ""}\n${(c.acceptance ?? []).join("\n")}`;
        const reasons = [];
        for (const [re, why] of HARD)
            if (re.test(text))
                reasons.push(why);
        if (!c.test_cmd)
            reasons.push("no test command to aim at");
        if ((c.files?.length ?? 0) > 4)
            reasons.push(`${c.files.length} files`);
        if ((c.same_failures ?? 0) >= 2)
            reasons.push("failed the same way twice");
        if ((c.attempts ?? 0) >= 3)
            reasons.push(`${c.attempts} attempts already`);
        out.push({ key: c.key ?? c.id, title: c.title, assignee: reasons.length ? external : LOCAL, reasons });
    }
    return out;
}
/** One line per worker: how many cards each has, so the split is easy to read. */
export function hybridSummary(picks) {
    const by = new Map();
    for (const p of picks)
        by.set(p.assignee, [...(by.get(p.assignee) ?? []), p]);
    return [...by.entries()].map(([who, ps]) => `${who === LOCAL ? "local model" : who}: ${ps.length} card(s)\n${ps.map((p) => `  ${p.key} ${p.title}${p.reasons.length ? `  — ${p.reasons.join(", ")}` : ""}`).join("\n")}`).join("\n");
}
