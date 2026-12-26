// Every app page is served with the shared look (tokens.css, theme.css, tree.js) and keeps its own script and settings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, dist } from "./helpers.mjs";

test("every app page carries the shared look, and the boards page still gets its address", async () => {
  const t = await setup(); const { startServer } = await import(dist("server/http.js")); const h = await startServer(t.rt, { port: 0 });
  try {
    for (const p of ["/", "/swarm", "/boards", "/guides", "/guides/settings"]) {
      const html = await (await fetch(h.url + p)).text(), head = html.split("</head>")[0];
      assert.ok(head.includes("--leaf-1:") && head.includes("--sprout:") && head.includes("window.StitapTree"), p);
      assert.equal(html.split("</head>").length, 2, p);
      if (p === "/boards") assert.match(html, /<script>window\.__BOARDS_API="[^"]+"/);
      for (const [, js] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(js), p);
    }
  } finally { await h.close(); await t.close(); }
});
