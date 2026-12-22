import type { Op } from "../core/types";
import { asText, fail, ok } from "../core/types";

// HTTP header explainer. Every warning here names the rule it comes from; nothing says "safe".

export type Level = "bad" | "warn" | "info";
export interface Flag {
  level: Level;
  text: string;
}
export interface Header {
  name: string;
  value: string;
  line: number;
  group: string;
  about: string;
  flags: Flag[];
}
export interface CspDirective {
  name: string;
  values: string[];
  about: string;
  sources: [string, string][];
  flags: Flag[];
}
export interface Csp {
  header: string;
  reportOnly: boolean;
  directives: CspDirective[];
  flags: Flag[];
}
export interface Cookie {
  name: string;
  value: string;
  attrs: [string, string][];
  expiry: string;
  flags: Flag[];
}
export interface HeadersView {
  kind: "response" | "request";
  start: string;
  headers: Header[];
  csp: Csp[];
  cookies: Cookie[];
  cors: Flag[];
  caching: Flag[];
  missing: Flag[];
  ignored: number[];
}

type Group = "security" | "cors" | "cache" | "cookie" | "content" | "conn" | "req" | "info";
const H: Record<string, [Group, string]> = {
  "content-security-policy": ["security", "Limits where scripts, styles, frames and other resources may load from. Parsed below."],
  "content-security-policy-report-only": ["security", "A Content Security Policy that only reports violations and blocks nothing."],
  "strict-transport-security": ["security", "Tells the browser to use HTTPS for this host (HSTS) for the given time."],
  "x-content-type-options": ["security", "With nosniff, the browser uses the declared Content-Type and does not guess it from the bytes."],
  "x-frame-options": ["security", "Whether other sites may show this page in a frame. Older than CSP frame-ancestors, which takes precedence."],
  "referrer-policy": ["security", "How much of this page's URL is sent in the Referer header when leaving it."],
  "permissions-policy": ["security", "Which browser features (camera, geolocation and so on) this page and its frames may use."],
  "cross-origin-opener-policy": ["security", "Whether a window opened from another origin can keep a reference to this one."],
  "cross-origin-embedder-policy": ["security", "Requires every subresource to opt in to being loaded; needed with COOP for cross-origin isolation."],
  "cross-origin-resource-policy": ["security", "Which origins may load this response as a subresource (image, script)."],
  "x-xss-protection": ["security", "Controlled the XSS filter of old browsers. Current browsers ignore it."],
  "x-permitted-cross-domain-policies": ["security", "Whether Adobe Flash and PDF readers may load data from this domain."],
  "reporting-endpoints": ["security", "Names the URLs that CSP and other reports are sent to."],
  "report-to": ["security", "Older form of Reporting-Endpoints."],
  nel: ["security", "Network Error Logging: asks the browser to report failed requests."],
  "origin-agent-cluster": ["security", "Asks the browser to isolate this origin from same-site pages in its own process or agent cluster."],
  "clear-site-data": ["security", "Tells the browser to delete cookies, storage or cache for this origin."],
  "access-control-allow-origin": ["cors", "Which origin may read this response from script (CORS)."],
  "access-control-allow-credentials": ["cors", "Whether script may read the response when the request carried cookies or other credentials."],
  "access-control-allow-methods": ["cors", "Methods allowed for the actual request, sent in reply to a preflight."],
  "access-control-allow-headers": ["cors", "Request headers allowed for the actual request, sent in reply to a preflight."],
  "access-control-expose-headers": ["cors", "Response headers that script may read beyond the safelisted few."],
  "access-control-max-age": ["cors", "How long the browser may cache the preflight result, in seconds."],
  "access-control-request-method": ["cors", "Preflight: the method the real request will use."],
  "access-control-request-headers": ["cors", "Preflight: the headers the real request will send."],
  "timing-allow-origin": ["cors", "Which origins may see detailed timing for this response in the Resource Timing API."],
  "cache-control": ["cache", "Who may cache this response and for how long. Parsed below."],
  expires: ["cache", "A date after which the response is stale. Ignored when Cache-Control has max-age."],
  age: ["cache", "Seconds the response has spent in a shared cache (a CDN or proxy)."],
  etag: ["cache", "A version tag for the response; the browser sends it back in If-None-Match to revalidate."],
  "last-modified": ["cache", "When the resource last changed; the browser sends it back in If-Modified-Since."],
  vary: ["cache", "Request headers that select between cached variants of this URL."],
  pragma: ["cache", "HTTP/1.0 cache control. Ignored when Cache-Control is present."],
  "cdn-cache-control": ["cache", "Cache-Control aimed only at CDNs; browsers ignore it."],
  "cloudflare-cdn-cache-control": ["cache", "Cache-Control aimed only at Cloudflare's cache."],
  "surrogate-control": ["cache", "Cache-Control aimed at reverse proxies such as Fastly or Varnish."],
  "cf-cache-status": ["cache", "Whether Cloudflare's cache served this response (HIT, MISS, DYNAMIC, BYPASS and others)."],
  "x-cache": ["cache", "Whether a CDN or proxy cache served this response."],
  "set-cookie": ["cookie", "Stores a cookie in the browser. Parsed below."],
  cookie: ["cookie", "Cookies the browser sends back to this host. Contains session values: remove before sharing."],
  "content-type": ["content", "The media type of the body, and its character set for text."],
  "content-length": ["content", "Size of the body in bytes, after any Content-Encoding."],
  "content-encoding": ["content", "Compression applied to the body (gzip, br, zstd)."],
  "content-language": ["content", "The language of the body."],
  "content-disposition": ["content", "Whether to show the body inline or save it as a download, and the file name."],
  "content-range": ["content", "Which part of the full resource this partial (206) response holds."],
  "accept-ranges": ["content", "Whether the server accepts Range requests for parts of the resource."],
  "transfer-encoding": ["conn", "How the body is framed on the wire (chunked). HTTP/1.1 only."],
  connection: ["conn", "Whether to keep the connection open. HTTP/1.1 only; not allowed in HTTP/2 and HTTP/3."],
  "keep-alive": ["conn", "Timeout and request limit for a kept-alive HTTP/1.1 connection."],
  "alt-svc": ["conn", "Another protocol or port the same service is reachable on, usually HTTP/3."],
  upgrade: ["conn", "Asks to switch protocol on this connection (WebSocket, h2c)."],
  date: ["info", "When the server produced the response."],
  server: ["info", "The server software. Version numbers here help an attacker match known flaws."],
  "x-powered-by": ["info", "The framework behind the server. Adds nothing for clients; most sites remove it."],
  via: ["info", "Proxies the message passed through."],
  location: ["info", "Where a redirect (3xx) or a created resource (201) points."],
  "retry-after": ["info", "How long to wait before retrying, after a 429 or 503."],
  link: ["info", "Links to related resources: preload, preconnect, canonical."],
  "server-timing": ["info", "Timings the server reports for this request; shown in the browser's network panel."],
  "www-authenticate": ["info", "How to authenticate, sent with a 401."],
  "x-request-id": ["info", "An ID for this request, for matching it in server logs."],
  "cf-ray": ["info", "Cloudflare's ID for this request and the data centre that handled it."],
  "speculation-rules": ["info", "A URL of rules the browser uses to prefetch or prerender likely next pages."],
  "accept-ch": ["info", "Client hints the server asks the browser to send on later requests."],
  "x-robots-tag": ["info", "Indexing rules for search engines, like a robots meta tag."],
  "document-policy": ["security", "Document-level rules, such as forbidding sync XHR."],
  "service-worker-allowed": ["info", "Widens the scope a service worker script may control."],
  host: ["req", "The host and port the request is for."],
  "user-agent": ["req", "The browser or client making the request."],
  accept: ["req", "Media types the client will take, in order of preference."],
  "accept-encoding": ["req", "Compression the client can decode."],
  "accept-language": ["req", "Languages the person prefers."],
  authorization: ["req", "Credentials for the request. Remove before sharing."],
  "proxy-authorization": ["req", "Credentials for a proxy. Remove before sharing."],
  origin: ["req", "The origin that started the request; sent on CORS and POST requests."],
  referer: ["req", "The page the request came from, as allowed by its Referrer-Policy."],
  "if-none-match": ["req", "Revalidation: the ETag the client has. A match gets 304 Not Modified."],
  "if-modified-since": ["req", "Revalidation: the Last-Modified date the client has."],
  range: ["req", "Asks for part of the resource."],
  "sec-fetch-site": ["req", "Fetch metadata: whether the request is same-origin, same-site or cross-site."],
  "sec-fetch-mode": ["req", "Fetch metadata: navigate, cors, no-cors or same-origin."],
  "sec-fetch-dest": ["req", "Fetch metadata: what the response will be used as (document, script, image)."],
  "sec-fetch-user": ["req", "Fetch metadata: the navigation was started by the person."],
  "sec-ch-ua": ["req", "Client hint: browser brand and major version."],
  "sec-ch-ua-mobile": ["req", "Client hint: whether the browser is on a mobile device."],
  "sec-ch-ua-platform": ["req", "Client hint: the operating system."],
  "upgrade-insecure-requests": ["req", "The client prefers an HTTPS version of this page."],
  dnt: ["req", "Do Not Track. Deprecated; most browsers no longer send it."],
  "x-forwarded-for": ["req", "Client IP addresses added by proxies. Easy to forge unless your own proxy sets it."],
  "x-forwarded-proto": ["req", "The protocol the client used to reach the proxy."],
  "x-csrf-token": ["req", "Anti-CSRF token. Remove before sharing."],
  "x-requested-with": ["req", "Set by some libraries to mark script requests."],
  priority: ["req", "Request priority hint (RFC 9218)."],
};

const GROUP_NAMES: Record<Group, string> = { security: "Security", cors: "CORS", cache: "Caching", cookie: "Cookies", content: "Body", conn: "Connection", req: "Request", info: "Other" };

const REQUEST_ONLY = new Set(["host", "user-agent", "accept", "accept-encoding", "accept-language", "authorization", "cookie", "referer", "origin", "if-none-match", "if-modified-since", "range", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest"]);

// ---------- durations ----------

export function duration(s: number): string {
  if (!Number.isFinite(s)) return "";
  if (s < 60) return `${s} second${s === 1 ? "" : "s"}`;
  const units: [number, string][] = [[31536000, "year"], [86400, "day"], [3600, "hour"], [60, "minute"]];
  for (const [n, u] of units) {
    if (s >= n) {
      const v = s / n;
      const r = Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, "");
      return `${r} ${u}${r === "1" ? "" : "s"}`;
    }
  }
  return `${s} seconds`;
}

// ---------- CSP ----------

const DIRECTIVES: Record<string, string> = {
  "default-src": "Fallback for every other fetch directive that is not set.",
  "script-src": "Where scripts may load from, and whether inline scripts and eval run.",
  "script-src-elem": "Like script-src, for <script> elements only.",
  "script-src-attr": "Like script-src, for inline event handlers (onclick=) only.",
  "style-src": "Where stylesheets may load from, and whether inline styles apply.",
  "style-src-elem": "Like style-src, for <style> and <link rel=stylesheet> only.",
  "style-src-attr": "Like style-src, for style= attributes only.",
  "img-src": "Where images and favicons may load from.",
  "font-src": "Where fonts may load from.",
  "connect-src": "Where fetch, XHR, WebSocket and EventSource may connect.",
  "media-src": "Where audio and video may load from.",
  "object-src": "Where <object> and <embed> plugins may load from.",
  "frame-src": "Which pages this page may show in frames.",
  "child-src": "Frames and workers, where frame-src or worker-src is not set.",
  "worker-src": "Where workers and service workers may load from.",
  "manifest-src": "Where the web app manifest may load from.",
  "base-uri": "Which URLs a <base> element may set. Does not fall back to default-src.",
  "form-action": "Where forms may submit. Does not fall back to default-src.",
  "frame-ancestors": "Which sites may show this page in a frame. Does not fall back to default-src.",
  sandbox: "Applies iframe-style sandbox restrictions to the page itself.",
  "upgrade-insecure-requests": "Rewrites http: subresource URLs on this page to https:.",
  "block-all-mixed-content": "Deprecated: browsers now block or upgrade mixed content anyway.",
  "require-trusted-types-for": "With 'script', DOM sinks such as innerHTML accept only Trusted Types objects.",
  "trusted-types": "Names the Trusted Types policies the page may create.",
  "report-uri": "Where to send violation reports. Deprecated in favour of report-to, but still the one every browser supports.",
  "report-to": "The Reporting-Endpoints name that violation reports go to.",
  "fenced-frame-src": "Which pages may load in fenced frames.",
  "prefetch-src": "Removed from the specification; browsers ignore it.",
  "plugin-types": "Removed from the specification; browsers ignore it.",
};

const FETCH = new Set(["script-src", "script-src-elem", "script-src-attr", "style-src", "style-src-elem", "style-src-attr", "img-src", "font-src", "connect-src", "media-src", "object-src", "frame-src", "child-src", "worker-src", "manifest-src", "fenced-frame-src"]);

function sourceAbout(s: string): string {
  const l = s.toLowerCase();
  if (l === "'self'") return "This page's own origin (scheme, host and port).";
  if (l === "'none'") return "Nothing.";
  if (l === "'unsafe-inline'") return "Inline <script> or <style> and inline event handlers.";
  if (l === "'unsafe-eval'") return "eval(), new Function() and string timers.";
  if (l === "'wasm-unsafe-eval'") return "Compiling WebAssembly, without allowing JavaScript eval.";
  if (l === "'unsafe-hashes'") return "Inline event handlers and style attributes that match a listed hash.";
  if (l === "'strict-dynamic'") return "Scripts loaded by an already trusted script; host and 'self' entries are then ignored.";
  if (l === "'report-sample'") return "Include the first 40 characters of blocked code in reports.";
  if (l === "'script'") return "Script sinks (innerHTML, eval and similar).";
  if (l.startsWith("'nonce-")) return "Inline or external scripts whose nonce attribute matches.";
  if (/^'sha(256|384|512)-/.test(l)) return "Inline code whose hash matches.";
  if (l === "*") return "Any host over http:, https:, ws: and wss: (not data: or blob:).";
  if (/^[a-z][a-z0-9+.-]*:$/.test(l)) return l === "data:" || l === "blob:" ? `Any ${l} URL.` : `Any URL with the ${l} scheme, on any host.`;
  if (l.startsWith("'")) return "Not a keyword Collet knows.";
  return l.includes("*") ? "Hosts matching this wildcard." : "This host.";
}

export function parseCsp(value: string, header = "content-security-policy"): Csp {
  const reportOnly = header.toLowerCase().endsWith("-report-only");
  const directives: CspDirective[] = [];
  const flags: Flag[] = [];
  const seen = new Set<string>();
  for (const part of value.split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    const name = tokens[0].toLowerCase();
    const values = tokens.slice(1);
    const d: CspDirective = { name, values, about: DIRECTIVES[name] ?? "Not a directive Collet knows. Browsers ignore unknown directives.", sources: [], flags: [] };
    if (seen.has(name)) d.flags.push({ level: "warn", text: "Repeated: browsers use the first one and ignore this." });
    seen.add(name);
    if (FETCH.has(name) || name === "default-src" || name === "base-uri" || name === "form-action" || name === "frame-ancestors") d.sources = values.map((v) => [v, sourceAbout(v)]);
    if (name === "frame-ancestors" && reportOnly) d.flags.push({ level: "info", text: "frame-ancestors is not supported in a Report-Only policy." });
    directives.push(d);
  }
  const get = (n: string) => directives.find((d) => d.name === n);
  const lower = (d?: CspDirective) => d?.values.map((v) => v.toLowerCase()) ?? null;

  // Scripts: script-src, else default-src.
  const script = get("script-src") ?? get("default-src");
  const sv = lower(script);
  if (!sv) flags.push({ level: "bad", text: "No script-src or default-src: scripts are not restricted at all." });
  else {
    const target = script!;
    const hasNonceOrHash = sv.some((v) => v.startsWith("'nonce-") || /^'sha(256|384|512)-/.test(v));
    const strict = sv.includes("'strict-dynamic'");
    if (sv.includes("'unsafe-inline'")) {
      if (hasNonceOrHash) target.flags.push({ level: "info", text: "'unsafe-inline' is ignored by current browsers because a nonce or hash is present; it is there for old browsers." });
      else target.flags.push({ level: "bad", text: "'unsafe-inline' lets any injected inline script run, which undoes most of what CSP protects against." });
    }
    if (sv.includes("'unsafe-eval'")) target.flags.push({ level: "warn", text: "'unsafe-eval' allows eval() and new Function(), so injected strings can become code." });
    if (!strict) {
      for (const v of sv) {
        if (v === "*" || v === "https:" || v === "http:") target.flags.push({ level: "bad", text: `${v} allows scripts from any host.` });
        if (v === "data:") target.flags.push({ level: "bad", text: "data: allows scripts written into a data: URL by an attacker." });
      }
    }
    if (!strict && !hasNonceOrHash && !sv.includes("'none'")) {
      target.flags.push({ level: "warn", text: "Scripts are allowed by host, without nonces, hashes or 'strict-dynamic'. Host lists are often bypassable through JSONP endpoints or old libraries on an allowed host." });
    }
    if (strict && !hasNonceOrHash) target.flags.push({ level: "warn", text: "'strict-dynamic' without a nonce or hash trusts no starting script, so no script runs." });
  }
  // object-src: recommended 'none'.
  const obj = lower(get("object-src") ?? get("default-src"));
  if (!obj) flags.push({ level: "warn", text: "No object-src (and no default-src): plugins such as <embed> can load from anywhere. object-src 'none' is commonly recommended." });
  else if (!(obj.length === 1 && obj[0] === "'none'")) flags.push({ level: "info", text: "object-src is not 'none'. Few sites need plugins; object-src 'none' is commonly recommended." });
  if (!get("base-uri")) flags.push({ level: "warn", text: "No base-uri. An injected <base> tag could redirect relative script URLs. base-uri 'none' or 'self' is commonly recommended." });
  if (!get("frame-ancestors")) flags.push({ level: "info", text: "No frame-ancestors: other sites may frame this page unless X-Frame-Options says otherwise." });
  if (get("report-uri") && !get("report-to")) flags.push({ level: "info", text: "report-uri works everywhere; add report-to as well for browsers that prefer the Reporting API." });
  if (reportOnly) flags.unshift({ level: "info", text: "Report-Only: this policy blocks nothing, it only reports what it would block." });
  return { header, reportOnly, directives, flags };
}

// ---------- cookies ----------

export function parseCookie(value: string, now = Date.now()): Cookie {
  const parts = value.split(";");
  const first = parts.shift() ?? "";
  const eq = first.indexOf("=");
  const name = (eq < 0 ? "" : first.slice(0, eq)).trim();
  const val = (eq < 0 ? first : first.slice(eq + 1)).trim();
  const attrs: [string, string][] = [];
  const a = new Map<string, string>();
  for (const p of parts) {
    const i = p.indexOf("=");
    const k = (i < 0 ? p : p.slice(0, i)).trim();
    const v = i < 0 ? "" : p.slice(i + 1).trim();
    if (!k) continue;
    attrs.push([k, v]);
    a.set(k.toLowerCase(), v);
  }
  const flags: Flag[] = [];
  const secure = a.has("secure");
  const same = a.get("samesite")?.toLowerCase();
  if (!secure) flags.push({ level: "warn", text: "No Secure: the cookie is also sent over plain HTTP, where anyone on the network can read it." });
  if (!a.has("httponly")) flags.push({ level: "info", text: "No HttpOnly: page scripts can read it, so an XSS flaw can steal it. Fine only if your own script needs it." });
  if (same === undefined) flags.push({ level: "info", text: "No SameSite. Chrome and Edge treat it as Lax; Firefox and Safari may not, so set it explicitly." });
  else if (!["strict", "lax", "none"].includes(same)) flags.push({ level: "warn", text: `SameSite=${a.get("samesite")} is not Strict, Lax or None; browsers treat it as if it were missing.` });
  else if (same === "none" && !secure) flags.push({ level: "bad", text: "SameSite=None without Secure: current browsers reject this cookie." });
  if (a.has("partitioned") && !secure) flags.push({ level: "bad", text: "Partitioned without Secure: browsers reject this cookie." });
  if (name.startsWith("__Host-")) {
    const why = [];
    if (!secure) why.push("Secure");
    if ((a.get("path") ?? "") !== "/") why.push("Path=/");
    if (a.has("domain")) why.push("no Domain");
    if (why.length) flags.push({ level: "bad", text: `__Host- cookies need ${why.join(", ")}. Browsers reject this one.` });
  } else if (name.startsWith("__Secure-") && !secure) flags.push({ level: "bad", text: "__Secure- cookies need Secure. Browsers reject this one." });
  if (!name) flags.push({ level: "info", text: "No name: the value is stored under an empty name." });

  let expiry = "When the browser session ends";
  const maxAge = a.get("max-age");
  if (maxAge !== undefined && /^-?\d+$/.test(maxAge)) {
    const n = Number(maxAge);
    if (n <= 0) expiry = "Immediately: Max-Age 0 or less deletes the cookie";
    else {
      expiry = `In ${duration(n)} (Max-Age${a.has("expires") ? ", which wins over Expires" : ""})`;
      if (n > 400 * 86400) flags.push({ level: "info", text: "Chrome caps cookie lifetime at 400 days." });
    }
  } else if (a.has("expires")) {
    const t = Date.parse(a.get("expires")!);
    if (Number.isNaN(t)) flags.push({ level: "warn", text: "Expires is not a date browsers can read; the cookie will last for the session." });
    else if (t <= now) expiry = `Already expired (${new Date(t).toUTCString()}): this deletes the cookie`;
    else {
      expiry = `${new Date(t).toUTCString()}, in ${duration(Math.round((t - now) / 1000))}`;
      if (t - now > 400 * 86400_000) flags.push({ level: "info", text: "Chrome caps cookie lifetime at 400 days." });
    }
  }
  return { name, value: val, attrs, expiry, flags };
}

// ---------- caching ----------

function cachingNotes(get: (n: string) => string | undefined, all: (n: string) => string[]): Flag[] {
  const out: Flag[] = [];
  const cc = all("cache-control").join(",");
  const dirs = new Map<string, string>();
  for (const p of cc.split(",")) {
    const [k, ...v] = p.trim().split("=");
    if (k) dirs.set(k.toLowerCase(), v.join("=").replace(/^"|"$/g, ""));
  }
  const num = (k: string) => (dirs.has(k) && /^\d+$/.test(dirs.get(k)!) ? Number(dirs.get(k)) : undefined);
  const say = (text: string, level: Level = "info") => out.push({ level, text });
  if (dirs.has("no-store")) say("no-store: nothing may keep a copy, not even the browser.");
  else if (dirs.has("no-cache")) say("no-cache: caches may keep a copy but must check with the server (revalidate) before every use.");
  if (dirs.has("private")) say("private: only the browser may cache it, not CDNs or proxies.");
  if (dirs.has("public")) say("public: shared caches may store it, even when the request had an Authorization header.");
  const max = num("max-age");
  const smax = num("s-maxage");
  const age = get("age") !== undefined && /^\d+$/.test(get("age")!) ? Number(get("age")) : undefined;
  if (max !== undefined) {
    let t = `max-age=${max}: fresh for ${duration(max)}`;
    if (age !== undefined) t += max > age ? `, of which ${duration(age)} has passed in a shared cache (Age), leaving ${duration(max - age)}` : `, but Age (${duration(age)}) is past it, so it is already stale`;
    say(t + ".");
  }
  if (smax !== undefined) say(`s-maxage=${smax}: shared caches use ${duration(smax)} instead of max-age.`);
  if (dirs.has("immutable")) say("immutable: the browser will not revalidate it on reload while fresh. Suits files with a hash in their name.");
  if (dirs.has("must-revalidate")) say("must-revalidate: once stale, a cache must not use it without checking with the server.");
  if (dirs.has("proxy-revalidate")) say("proxy-revalidate: like must-revalidate, for shared caches only.");
  if (dirs.has("no-transform")) say("no-transform: proxies must not recompress or convert the body.");
  const swr = num("stale-while-revalidate");
  if (swr !== undefined) say(`stale-while-revalidate=${swr}: after going stale, may be used for ${duration(swr)} more while a fresh copy is fetched in the background.`);
  const sie = num("stale-if-error");
  if (sie !== undefined) say(`stale-if-error=${sie}: may be used for ${duration(sie)} past stale when the server errors.`);
  for (const k of ["max-age", "s-maxage"]) if (dirs.has(k) && num(k) === undefined) say(`${k} has no valid number of seconds; caches ignore it.`, "warn");
  if (dirs.has("no-store") && (max ?? 0) > 0) say("no-store together with max-age: no-store wins.", "warn");
  if (!cc) {
    if (get("expires")) say(`No Cache-Control; Expires (${get("expires")}) sets the freshness.`);
    else if (get("last-modified")) say("No Cache-Control or Expires, but Last-Modified is set: browsers may cache it heuristically (often for 10% of the time since it last changed).", "warn");
  }
  if (get("expires") && max !== undefined) say("Expires is ignored because Cache-Control has max-age.");
  if (get("pragma") && cc) say("Pragma is ignored because Cache-Control is present.");
  const et = get("etag");
  if (et) say(et.startsWith("W/") ? "ETag is weak (W/): it says the content is equivalent, not byte for byte identical. Range requests cannot use it." : "ETag allows revalidation: an unchanged resource costs a 304 with no body.");
  else if (get("last-modified")) say("Last-Modified allows revalidation with If-Modified-Since, at one-second precision.");
  const vary = get("vary");
  if (vary) {
    const v = vary.toLowerCase();
    if (v.trim() === "*") say("Vary: * makes the response effectively uncacheable for shared caches.", "warn");
    if (v.includes("user-agent")) say("Vary: User-Agent splits the cache into a copy per browser version, so hit rates drop.", "warn");
    if (v.includes("cookie")) say("Vary: Cookie splits the cache per visitor in most CDNs.", "info");
  }
  return out;
}

// ---------- CORS ----------

function corsNotes(get: (n: string) => string | undefined): Flag[] {
  const out: Flag[] = [];
  const acao = get("access-control-allow-origin");
  const cred = get("access-control-allow-credentials")?.toLowerCase() === "true";
  if (acao === undefined) {
    if (cred) out.push({ level: "warn", text: "Access-Control-Allow-Credentials without Access-Control-Allow-Origin does nothing." });
    return out;
  }
  if (acao === "*") {
    out.push({ level: "info", text: "Allow-Origin * lets any site read this response from script, but only requests without cookies or other credentials." });
    if (cred) out.push({ level: "bad", text: "Allow-Origin * with Allow-Credentials: true is not a valid combination. Browsers refuse credentialed requests; echo the specific origin instead." });
  } else if (acao.toLowerCase() === "null") {
    out.push({ level: "bad", text: "Allow-Origin: null matches sandboxed iframes and file: pages, which any site can create. Name real origins instead." });
  } else {
    out.push({ level: "info", text: `Only ${acao} may read this response from script${cred ? ", with cookies" : ""}.` });
    if (!/\borigin\b/i.test(get("vary") ?? "")) out.push({ level: "warn", text: "A specific Allow-Origin without Vary: Origin lets a shared cache serve this response to a different origin." });
  }
  for (const k of ["access-control-allow-methods", "access-control-allow-headers", "access-control-expose-headers"]) {
    if (get(k)?.trim() === "*") out.push({ level: "info", text: `${k}: * is a wildcard only for requests without credentials${cred ? "; with credentials it means the literal name *" : ""}.` });
  }
  const ma = get("access-control-max-age");
  if (ma && /^\d+$/.test(ma)) out.push({ level: "info", text: `Preflight cached for ${duration(Number(ma))}. Chrome caps this at 2 hours and Firefox at 24 hours.` });
  return out;
}

// ---------- the explainer ----------

const STATUS: Record<string, string> = { "200": "OK", "201": "Created", "204": "No Content", "206": "Partial Content", "301": "Moved Permanently", "302": "Found", "303": "See Other", "304": "Not Modified", "307": "Temporary Redirect", "308": "Permanent Redirect", "400": "Bad Request", "401": "Unauthorized", "403": "Forbidden", "404": "Not Found", "405": "Method Not Allowed", "409": "Conflict", "410": "Gone", "412": "Precondition Failed", "413": "Content Too Large", "415": "Unsupported Media Type", "422": "Unprocessable Content", "429": "Too Many Requests", "500": "Internal Server Error", "502": "Bad Gateway", "503": "Service Unavailable", "504": "Gateway Timeout" };

export function explain(text: string, now = Date.now()) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  let start = "";
  let kind: "response" | "request" | null = null;
  const first = lines[i]?.trim() ?? "";
  if (/^HTTP\/\d(\.\d)?\s+\d{3}\b/i.test(first)) {
    kind = "response";
    start = first;
    i++;
  } else if (/^[A-Z]+\s+\S+\s+HTTP\/\d(\.\d)?$/.test(first)) {
    kind = "request";
    start = first;
    i++;
  }
  const headers: Header[] = [];
  const ignored: number[] = [];
  for (; i < lines.length; i++) {
    const raw = lines[i];
    if (!raw.trim()) {
      if (headers.length) break; // a blank line ends the headers; anything after is a body
      continue;
    }
    if (/^[ \t]/.test(raw) && headers.length) {
      headers[headers.length - 1].value += " " + raw.trim(); // obsolete line folding
      continue;
    }
    const m = /^\s*(:?[!#$%&'*+.^_`|~0-9A-Za-z-]+)\s*:\s?(.*)$/.exec(raw);
    if (!m) {
      ignored.push(i + 1);
      continue;
    }
    headers.push({ name: m[1], value: m[2].trim(), line: i + 1, group: "", about: "", flags: [] });
  }
  if (!headers.length) return null;

  const lc = (s: string) => s.toLowerCase();
  if (!kind) {
    const pseudo = headers.find((h) => h.name.startsWith(":"));
    if (pseudo) {
      kind = headers.some((h) => lc(h.name) === ":status") ? "response" : "request";
      const st = headers.find((h) => lc(h.name) === ":status");
      if (st) start = `HTTP/2 ${st.value}`;
    } else kind = headers.some((h) => REQUEST_ONLY.has(lc(h.name))) && !headers.some((h) => lc(h.name) === "set-cookie") ? "request" : "response";
  }
  if (kind === "response" && /^HTTP\/\S+\s+(\d{3})\s*$/i.test(start)) start += " " + (STATUS[/(\d{3})/.exec(start)![1]] ?? "");

  const all = (n: string) => headers.filter((h) => lc(h.name) === n).map((h) => h.value);
  const get = (n: string) => all(n)[0];

  const csp: Csp[] = [];
  const cookies: Cookie[] = [];
  for (const h of headers) {
    const n = lc(h.name);
    if (n.startsWith(":")) {
      h.group = "HTTP/2";
      h.about = "HTTP/2 pseudo-header, copied from the browser's network panel.";
      continue;
    }
    h.group = GROUP_NAMES[H[n]?.[0] ?? "info"];
    h.about = H[n]?.[1] || (n.startsWith("x-") ? "A non-standard header set by this server or a service in front of it." : "Not in Collet's list of headers.");
    if (n === "content-security-policy" || n === "content-security-policy-report-only") csp.push(parseCsp(h.value, h.name));
    if (n === "set-cookie") cookies.push(parseCookie(h.value, now));
    if (n === "strict-transport-security") {
      const ma = /max-age\s*=\s*"?(\d+)/i.exec(h.value);
      if (!ma) h.flags.push({ level: "bad", text: "No max-age: browsers ignore this header." });
      else {
        const s = Number(ma[1]);
        h.about += ` Here: ${s === 0 ? "0, which removes HSTS for the host" : duration(s)}${/includesubdomains/i.test(h.value) ? ", subdomains included" : ""}.`;
        if (s > 0 && s < 31536000) h.flags.push({ level: "info", text: "Under one year. The HSTS preload list requires at least one year (31536000)." });
      }
      if (/preload/i.test(h.value) && !/includesubdomains/i.test(h.value)) h.flags.push({ level: "warn", text: "preload without includeSubDomains does not meet the preload list's rules." });
    }
    if (n === "x-content-type-options" && lc(h.value.trim()) !== "nosniff") h.flags.push({ level: "warn", text: "The only valid value is nosniff." });
    if (n === "x-frame-options") {
      const v = lc(h.value.trim());
      if (v.startsWith("allow-from")) h.flags.push({ level: "bad", text: "ALLOW-FROM is not supported by current browsers, which treat the header as absent. Use CSP frame-ancestors." });
      else if (v !== "deny" && v !== "sameorigin") h.flags.push({ level: "warn", text: "Valid values are DENY and SAMEORIGIN." });
    }
    if (n === "x-xss-protection" && /^\s*1/.test(h.value)) h.flags.push({ level: "info", text: "Current browsers ignore it, and in old ones the filter itself could be abused. OWASP recommends 0 or leaving it out." });
    if ((n === "server" && /\d/.test(h.value)) || n === "x-powered-by" || n === "x-aspnet-version") h.flags.push({ level: "info", text: "Reveals software and version." });
    if (n === "referrer-policy" && /unsafe-url/i.test(h.value)) h.flags.push({ level: "warn", text: "unsafe-url sends the full URL, including path and query, to every site, even from HTTPS to HTTP." });
    if (n === "authorization" || n === "cookie" || n === "proxy-authorization") h.flags.push({ level: "bad", text: "Contains a credential. Remove it before sharing these headers." });
    if (n === "connection" && /^HTTP\/[23]/i.test(start)) h.flags.push({ level: "warn", text: "Connection-specific headers are not allowed in HTTP/2 and HTTP/3." });
  }

  const cors = corsNotes(get);
  const caching = kind === "response" ? cachingNotes(get, all) : [];
  const missing: Flag[] = [];
  if (kind === "response") {
    const has = (n: string) => get(n) !== undefined;
    const enforced = csp.filter((c) => !c.reportOnly);
    if (!has("strict-transport-security")) missing.push({ level: "warn", text: "Strict-Transport-Security: makes the browser use HTTPS for this host. Only takes effect when served over HTTPS." });
    if (!enforced.length) missing.push({ level: "warn", text: has("content-security-policy-report-only") ? "Content-Security-Policy: only a Report-Only policy is set, so nothing is blocked." : "Content-Security-Policy: limits what an injected script can do." });
    if (!has("x-content-type-options")) missing.push({ level: "warn", text: "X-Content-Type-Options: nosniff stops the browser treating a file as a script or style when its Content-Type says otherwise." });
    if (!has("referrer-policy")) missing.push({ level: "info", text: "Referrer-Policy: browsers default to strict-origin-when-cross-origin, which is reasonable; set it to choose for yourself." });
    if (!has("x-frame-options") && !enforced.some((c) => c.directives.some((d) => d.name === "frame-ancestors"))) missing.push({ level: "warn", text: "Frame protection: neither CSP frame-ancestors nor X-Frame-Options, so other sites can frame this page (clickjacking)." });
  }

  const view: HeadersView = { kind, start, headers, csp, cookies, cors, caching, missing, ignored };
  return view;
}

function report(v: HeadersView): string {
  const out: string[] = [];
  if (v.start) out.push(v.start, "");
  for (const h of v.headers) {
    out.push(`${h.name}: ${h.value}`, `  ${h.about}`);
    for (const f of h.flags) out.push(`  ! ${f.text}`);
  }
  for (const c of v.csp) {
    out.push("", `${c.header}:`);
    for (const d of c.directives) {
      out.push(`  ${d.name} ${d.values.join(" ")}`.trimEnd(), `    ${d.about}`);
      for (const f of d.flags) out.push(`    ! ${f.text}`);
    }
    for (const f of c.flags) out.push(`  ! ${f.text}`);
  }
  for (const c of v.cookies) {
    out.push("", `Cookie ${c.name}: expires ${c.expiry}`);
    for (const f of c.flags) out.push(`  ! ${f.text}`);
  }
  const block = (t: string, fs: Flag[]) => fs.length && out.push("", t, ...fs.map((f) => `  ${f.text}`));
  block("CORS:", v.cors);
  block("Caching:", v.caching);
  block("Missing (commonly recommended):", v.missing);
  return out.join("\n");
}

export const ops: Record<string, Op> = {
  explain: {
    label: "Explain HTTP headers",
    in: "text",
    out: "view",
    cost: "live",
    run: async (i) => {
      const text = await asText(i);
      if (!text.trim()) return fail("Paste HTTP headers: one “Name: value” per line, with or without the status line.");
      const v = explain(text);
      if (!v) return fail("No headers found. Each header goes on its own line as “Name: value”.", { line: 1, column: 1, hint: "Copy them from the browser's network panel (Response Headers, Raw) or from curl -I." });
      const problems = [...v.headers.flatMap((h) => h.flags), ...v.csp.flatMap((c) => [...c.flags, ...c.directives.flatMap((d) => d.flags)]), ...v.cookies.flatMap((c) => c.flags), ...v.cors].filter((f) => f.level !== "info").length;
      const warnings = v.ignored.length ? [`Skipped ${v.ignored.length} line${v.ignored.length > 1 ? "s" : ""} that are not “Name: value” (line ${v.ignored.slice(0, 5).join(", ")}).`] : [];
      return ok(report(v), {
        view: v,
        warnings,
        stats: [
          ["Headers", String(v.headers.length)],
          ["Warnings", String(problems)],
          ...(v.kind === "response" ? ([["Missing", String(v.missing.length)]] as [string, string][]) : []),
        ],
      });
    },
  },
};
