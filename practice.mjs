/** The practice model: an OpenAI-compatible server on this machine that gives prepared answers. It is NOT an AI. It lets a
 *  visitor watch the real board, Manager and checks without a key. It works only from the conversation it is sent. */
import { createServer } from "node:http";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""));

/** What a practice agent does next on a card: write the file, run the card's test, fix it if the test failed, finish. */
export function nextStep(card, messages) {
  const files = Object.entries({ [card.file]: card.answer, ...(card.answers ?? {}) });
  const write = (list) => ({ calls: list.map(([path, content]) => ["write_file", { path, content }]) });
  const check = { calls: [["terminal", { command: `node --test tests/${card.id}.test.mjs` }]] };
  const from = messages.map((m) => m.role).lastIndexOf("user"), turns = messages.slice(from + 1).filter((m) => m.role === "assistant" && m.tool_calls?.length);
  const results = messages.filter((m) => m.role === "tool"), last = results.length ? text(results.at(-1)) : "", failed = /(ℹ|#) fail [1-9]|not ok|ERR_ASSERTION|AssertionError/.test(last);
  if (!turns.length) return write(card.stumble && from <= 1 ? [[card.file, card.stumble]] : files);
  const was = turns.at(-1).tool_calls[0].function.name;
  if (was === "write_file") return check;
  if (failed && turns.length < 6) return { ...write(files), say: "The test found a mistake. I will fix it." };
  return { say: `Finished: ${card.title}. Its test passes.` };
}

export async function startPractice(cards, { pace = 1 } = {}) {
  const server = createServer(async (q, r) => {
    let raw = ""; for await (const c of q) raw += c;
    if (q.url.endsWith("/models")) { r.end(JSON.stringify({ data: [{ id: "practice" }] })); return; }
    const b = raw ? JSON.parse(raw) : {}, asked = (b.messages ?? []).filter((m) => m.role === "user").map(text).join("\n");
    // the card's own text names its locked test; a prompt also mentions the tests of other finished cards
    const id = /The test tests\/(\w+)\.test\.mjs is finished and locked/.exec(asked)?.[1], card = b.tools && cards.find((c) => c.id === id), s = card ? nextStep(card, b.messages) : { say: "OK" };
    if (card) await wait((900 + 25 * Math.min(60, JSON.stringify(s).length / 40) + Math.random() * 900) * pace);
    const calls = (s.calls ?? []).map(([name, args], i) => ({ index: i, id: `p${Date.now()}${i}${Math.random().toString(36).slice(2, 6)}`, type: "function", function: { name, arguments: JSON.stringify(args) } }));
    const usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, finish_reason = calls.length ? "tool_calls" : "stop";
    if (!b.stream) { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ model: "practice", choices: [{ index: 0, message: { role: "assistant", content: s.say ?? "", ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason }], usage })); return; }
    r.writeHead(200, { "content-type": "text/event-stream" }); const send = (o) => r.write(`data: ${JSON.stringify(o)}\n\n`);
    send({ choices: [{ index: 0, delta: { role: "assistant", content: s.say ?? "", ...(calls.length ? { tool_calls: calls } : {}) } }] });
    send({ choices: [{ index: 0, delta: {}, finish_reason }], usage }); r.end("data: [DONE]\n\n");
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok); }) };
}
