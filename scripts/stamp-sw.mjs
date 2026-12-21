// Stamps the service worker with this build's version and file list, and writes
// /offline-files.json for the "download everything for offline use" action.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const dist = "dist";
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push("/" + relative(dist, p).split("\\").join("/"));
  }
};
walk(dist);
const skip = (f) => f === "/sw.js" || f === "/_headers" || f.startsWith("/og/") || f.endsWith(".map");
const served = files.filter((f) => !skip(f)).map((f) => (f.endsWith(".html") ? f.replace(/\.html$/, "").replace(/\/index$/, "/") : f)).sort();

const hash = createHash("sha256");
for (const f of files.filter((f) => f !== "/sw.js").sort()) hash.update(f).update(readFileSync(join(dist, f)));
const version = hash.digest("hex").slice(0, 12);

// Precache the shell: pages, styles, fonts, indexes and small scripts, up to 1.5 MB compressed.
const size = (f) => {
  const p = join(dist, f.startsWith("/_astro/") || /\.\w+$/.test(f) ? f : f === "/" ? "index.html" : f + ".html");
  try {
    return gzipSync(readFileSync(p)).length;
  } catch {
    return 0;
  }
};
const candidates = served.filter((f) => !f.endsWith(".wasm") && !/\.(png|jpe?g)$/.test(f));
const precache = [];
let total = 0;
for (const f of candidates.sort((a, b) => size(a) - size(b))) {
  const s = size(f);
  if (f.endsWith(".js") && s > 60_000) continue;
  if (total + s > 1_500_000) break;
  precache.push(f);
  total += s;
}

const sw = readFileSync(join(dist, "sw.js"), "utf8")
  .replace('const VERSION = "dev";', `const VERSION = "${version}";`)
  .replace("const PRECACHE = [];", `const PRECACHE = ${JSON.stringify(precache)};`)
  .replace("const FILES = [];", `const FILES = ${JSON.stringify(served)};`);
writeFileSync(join(dist, "sw.js"), sw);
writeFileSync(join(dist, "offline-files.json"), JSON.stringify(served.filter((f) => !precache.includes(f))));
console.log(`sw ${version}: ${served.length} files, ${precache.length} precached (${(total / 1024).toFixed(0)} KB gzip)`);
