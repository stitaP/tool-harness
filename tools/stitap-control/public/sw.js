// stitaP Control service worker: makes the app installable and shows a clear page when the Mac cannot be reached.
// Nothing is cached: every page and API call goes to the Mac (the data is live), and streams are never touched.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mac not reachable</title>
<body style="font:16px/1.5 system-ui;margin:0;padding:24px;background:#0d1314;color:#e6eef0"><h2>Cannot reach your Mac</h2>
<p>Check that Tailscale is on (on this phone and on the Mac) and that the Mac is awake, then try again.</p>
<p><a href="" style="color:#7fd1c7">Try again</a></p></body>`, { headers: { "content-type": "text/html; charset=utf-8" } })));
});
