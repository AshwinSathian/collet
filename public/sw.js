// Collet service worker. Build stamps VERSION, PRECACHE and FILES (scripts/stamp-sw.mjs).
// Once it controls a page it answers only GET requests for this site's own files and refuses the
// rest: a second layer behind the page's security policy, not a guarantee (it sees nothing on a
// first visit or a hard reload).
const VERSION = "dev";
const PRECACHE = [];
const FILES = [];

const PAGES = `collet-pages-${VERSION}`;
const ASSETS = "collet-assets";
const META = "collet-meta";
const known = new Set(FILES);

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.addAll(PRECACHE.filter((u) => !u.startsWith("/_astro/")))).then(() =>
    caches.open(ASSETS).then((c) => c.addAll(PRECACHE.filter((u) => u.startsWith("/_astro/"))))));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("collet-pages-") && k !== PAGES) await caches.delete(k);
    // Keep this release's and the previous release's hashed chunks, so a tab left open across a
    // deploy can still load the engine it asks for.
    const meta = await caches.open(META);
    const prev = await meta.match("/__files").then((r) => (r ? r.json() : [])).catch(() => []);
    const keep = new Set([...FILES, ...prev]);
    const assets = await caches.open(ASSETS);
    for (const req of await assets.keys()) if (!keep.has(new URL(req.url).pathname)) await assets.delete(req);
    await meta.put("/__files", new Response(JSON.stringify(FILES)));
    await self.clients.claim();
  })());
});

const refuse = () => new Response("Refused by Collet's service worker", { status: 403, headers: { "Content-Type": "text/plain" } });

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return e.respondWith(refuse());
  if (req.method !== "GET" && req.method !== "HEAD") return e.respondWith(refuse());
  if (req.mode === "navigate") return e.respondWith(page(req, url));
  if (url.search && req.method !== "HEAD") return e.respondWith(refuse());
  if (url.pathname.startsWith("/_astro/")) return e.respondWith(asset(req));
  if (VERSION !== "dev" && !known.has(url.pathname) && req.method !== "HEAD") return e.respondWith(refuse());
  e.respondWith(fetch(req).catch(() => caches.match(req).then((r) => r || refuse())));
});

async function page(req, url) {
  const key = url.pathname;
  try {
    const res = await fetch(req);
    if (res.ok && res.type === "basic") (await caches.open(PAGES)).put(key, res.clone());
    return res;
  } catch {
    return (await caches.match(key)) || (await caches.match(key + ".html")) || (await caches.match("/offline")) || Response.error();
  }
}

async function asset(req) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}
