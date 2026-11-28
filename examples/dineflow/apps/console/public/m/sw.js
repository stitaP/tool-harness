// Offline shell for the DineFlow team app: the app files are cached; data always comes fresh from the server.
// REUSE FIRST: adapted from <tool-harness>/examples/oat-and-ember-bakes/apps/console/public/m/sw.js
const CACHE = "df-team-v1";
const SHELL = ["/m/", "/m/m.css", "/m/m.js", "/m/icon.svg", "/m/manifest.webmanifest"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.pathname.startsWith("/api/") || e.request.method !== "GET") return;   // never cache data or actions
  if (SHELL.includes(u.pathname)) e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
