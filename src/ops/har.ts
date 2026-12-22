import type { Ctx, Data, Op } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { scan } from "../detect/secrets";

// HAR 1.2 (http://www.softwareishard.com/blog/har-12-spec/). The worker parses the file once and keeps
// the last one, so selecting a row or sanitising does not parse tens of megabytes again.

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : -1);

export interface Row {
  i: number;
  method: string;
  status: number;
  type: string;
  host: string;
  path: string;
  size: number;
  time: number;
  /** Start, in ms after the first request. */
  start: number;
}

const TYPES = ["document", "script", "stylesheet", "image", "font", "fetch", "media", "websocket", "manifest", "other"];

function typeOf(e: J): string {
  const rt = str(e._resourceType).toLowerCase();
  if (rt === "xhr" || rt === "fetch" || rt === "eventsource") return "fetch";
  if (TYPES.includes(rt)) return rt;
  const mime = str(obj(obj(e.response).content).mimeType).toLowerCase();
  if (/html/.test(mime)) return "document";
  if (/javascript|ecmascript/.test(mime)) return "script";
  if (/css/.test(mime)) return "stylesheet";
  if (/^image\//.test(mime)) return "image";
  if (/font|woff/.test(mime)) return "font";
  if (/^(audio|video)\//.test(mime)) return "media";
  if (/json|xml|text\/plain|event-stream/.test(mime)) return "fetch";
  return "other";
}

let cache: { text: string; har: J } | null = null;

async function load(input: Data): Promise<{ har: J; entries: J[] } | { error: ReturnType<typeof fail> }> {
  const text = await asText(input);
  if (!text.trim()) return { error: fail("Open a .har file or paste its contents. In the browser's network panel, use “Save all as HAR” (Chrome) or “Save All As HAR” (Firefox, Safari).") };
  let har: J;
  if (cache && cache.text === text) har = cache.har;
  else {
    try {
      har = obj(JSON.parse(text));
    } catch (e) {
      const m = /position (\d+)|line (\d+) column (\d+)/.exec(String((e as Error).message));
      let line: number | undefined;
      let column: number | undefined;
      if (m?.[1]) {
        const before = text.slice(0, Number(m[1]));
        line = before.split("\n").length;
        column = Number(m[1]) - before.lastIndexOf("\n");
      } else if (m?.[2]) [line, column] = [Number(m[2]), Number(m[3])];
      return { error: fail("This is not valid JSON, so it cannot be a HAR file. A file cut off while saving or copying is the usual cause.", { line, column }) };
    }
    cache = { text, har };
  }
  const log = obj(har.log);
  if (!Array.isArray(log.entries)) return { error: fail("This is JSON but not a HAR file: it has no log.entries list.", { hint: "A HAR file starts with {\"log\": {\"version\": …, \"entries\": [ … ]}}." }) };
  return { har, entries: (log.entries as unknown[]).map(obj) };
}

function splitUrl(u: string) {
  try {
    const url = new URL(u);
    return { host: url.host, path: url.pathname + url.search };
  } catch {
    return { host: "", path: u };
  }
}

export function rows(entries: J[]): Row[] {
  const t0 = entries.reduce((a, e) => Math.min(a, Date.parse(str(e.startedDateTime)) || Infinity), Infinity);
  return entries.map((e, i) => {
    const req = obj(e.request);
    const res = obj(e.response);
    const { host, path } = splitUrl(str(req.url));
    const transfer = num(res._transferSize);
    const body = num(res.bodySize);
    const started = Date.parse(str(e.startedDateTime));
    return {
      i,
      method: str(req.method),
      status: num(res.status),
      type: typeOf(e),
      host,
      path,
      size: transfer >= 0 ? transfer : body >= 0 ? body : num(obj(res.content).size),
      time: num(e.time),
      start: Number.isNaN(started) || !Number.isFinite(t0) ? -1 : started - t0,
    };
  });
}

const CONTENT_LIMIT = 200_000;

export function detail(e: J) {
  const req = obj(e.request);
  const res = obj(e.response);
  const pairs = (v: unknown): [string, string][] => arr(v).map((x) => [str(obj(x).name), str(obj(x).value)]);
  const content = obj(res.content);
  let text = str(content.text);
  const base64 = str(content.encoding) === "base64";
  const full = text.length;
  if (text.length > CONTENT_LIMIT) text = text.slice(0, CONTENT_LIMIT);
  const post = obj(req.postData);
  const t = obj(e.timings);
  return {
    url: str(req.url),
    method: str(req.method),
    status: num(res.status),
    statusText: str(res.statusText),
    httpVersion: str(res.httpVersion) || str(req.httpVersion),
    serverIP: str(e.serverIPAddress),
    started: str(e.startedDateTime),
    requestHeaders: pairs(req.headers),
    responseHeaders: pairs(res.headers),
    query: pairs(req.queryString),
    post: { mime: str(post.mimeType), text: str(post.text).slice(0, CONTENT_LIMIT), params: pairs(post.params) },
    content: { mime: str(content.mimeType), size: num(content.size), text, base64, truncated: full > text.length ? full : 0 },
    timings: (["blocked", "dns", "connect", "ssl", "send", "wait", "receive"] as const).map((k) => [k, num(t[k])] as [string, number]),
    time: num(e.time),
  };
}
export type Detail = ReturnType<typeof detail>;

// ---------- sanitising ----------

export interface Item {
  entry: number;
  where: string;
  name: string;
  rule: string;
  preview: string;
  /** Path from the HAR root to the string holding the value. */
  path: (string | number)[];
  /** Span inside that string; absent means the whole string. */
  span?: [number, number];
}

const SECRET_NAME = /^(authorization|proxy-authorization|cookie|set-cookie|code|key|sig|signature|auth)$|token|secret|passw|pwd|api[-_]?key|apikey|session|sessid|credential|csrf|xsrf|jwt|bearer|private[-_]?key|x-auth|auth[-_]?(key|token)|-signature$|[-_.]key$|[-_]sig$/i;
const NOT_SECRET = /^(www-authenticate|access-control-allow-headers|access-control-expose-headers)$/i;
const isSecretName = (n: string) => SECRET_NAME.test(n) && !NOT_SECRET.test(n);
export const REDACTED = "[REDACTED]";

/** Adds a secret and the forms it takes when percent-encoded, form-encoded or JSON-escaped. */
function addForms(values: Set<string>, v: string) {
  const pct = encodeURIComponent(v);
  for (const form of [v, pct, pct.replace(/%20/g, "+"), JSON.stringify(v).slice(1, -1)]) values.add(form);
}

const mask = (v: string) => (v.length <= 8 ? `${v.length} chars` : `${v.slice(0, 4)}… ${v.length} chars`);

function valueAt(root: J, path: (string | number)[]): string {
  let cur: unknown = root;
  for (const k of path) cur = (cur as J)?.[k as string];
  return str(cur);
}

/** Finds what a sanitised HAR will remove. Each item points at the exact string it replaces. */
export function findSensitive(har: J, entries: J[], ctx?: Ctx): Item[] {
  const items: Item[] = [];
  const base = ["log", "entries"];
  const pairList = (i: number, list: unknown, at: (string | number)[], where: string) => {
    arr(list).forEach((x, j) => {
      const p = obj(x);
      const name = str(p.name);
      const value = str(p.value);
      if (!value || value === REDACTED) return;
      if (isSecretName(name) || where.includes("cookie")) items.push({ entry: i, where, name, rule: where.includes("cookie") ? "Cookie value" : "Sensitive name", preview: mask(value), path: [...at, j, "value"] });
      else textRules(i, value, [...at, j, "value"], where, name);
    });
  };
  const textRules = (i: number, text: string, path: (string | number)[], where: string, name: string, json = false) => {
    // "name": "value" in JSON, and name=value in forms and URLs, where the name looks sensitive.
    const named: { name: string; start: number; end: number }[] = [];
    const re = json ? /"([^"\\]{1,64})"\s*:\s*"((?:[^"\\]|\\.){1,4096})"/g : /(?:^|[?&;\s])([\w.[\]-]{1,64})=([^&;\s#"]{1,4096})/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!isSecretName(m[1]) || !m[2] || m[2].includes(REDACTED)) continue;
      const start = m.index + m[0].length - m[2].length - (json ? 1 : 0);
      named.push({ name: m[1], start, end: start + m[2].length });
    }
    // Known key formats keep their label; a generic match borrows the field name when one covers it.
    for (const f of scan(text)) {
      const k = named.findIndex((n) => f.start < n.end && f.end > n.start);
      const n = k >= 0 ? named.splice(k, 1)[0] : null;
      items.push({ entry: i, where, name: n?.name ?? name, rule: n && f.rule === "assignment" ? "Sensitive name" : f.label, preview: mask(text.slice(f.start, f.end)), path, span: [f.start, f.end] });
    }
    for (const n of named) items.push({ entry: i, where, name: n.name, rule: "Sensitive name", preview: mask(text.slice(n.start, n.end)), path, span: [n.start, n.end] });
  };
  entries.forEach((e, i) => {
    if (i % 200 === 0) ctx?.progress(i / entries.length / 2);
    const at = [...base, i];
    const req = obj(e.request);
    const res = obj(e.response);
    pairList(i, req.headers, [...at, "request", "headers"], "request header");
    pairList(i, res.headers, [...at, "response", "headers"], "response header");
    pairList(i, req.cookies, [...at, "request", "cookies"], "request cookie");
    pairList(i, res.cookies, [...at, "response", "cookies"], "response cookie");
    pairList(i, req.queryString, [...at, "request", "queryString"], "query");
    textRules(i, str(req.url), [...at, "request", "url"], "URL", "");
    const post = obj(req.postData);
    pairList(i, post.params, [...at, "request", "postData", "params"], "form field");
    const pt = str(post.text);
    if (pt) textRules(i, pt, [...at, "request", "postData", "text"], "request body", "", /json/i.test(str(post.mimeType)) || /^\s*[{[]/.test(pt));
    const content = obj(res.content);
    const ct = str(content.text);
    if (ct && str(content.encoding) !== "base64") textRules(i, ct, [...at, "response", "content", "text"], "response body", "", /json/i.test(str(content.mimeType)) || /^\s*[{[]/.test(ct));
    const redirect = str(res.redirectURL);
    if (redirect) textRules(i, redirect, [...at, "response", "redirectURL"], "redirect URL", "");
    arr(e._webSocketMessages).forEach((m, j) => {
      const d = str(obj(m).data);
      if (d) textRules(i, d, [...at, "_webSocketMessages", j, "data"], "WebSocket message", "", /^\s*[{[]/.test(d));
    });
  });

  // The same value anywhere else (a token echoed in a body, a cookie repeated in a Referer) goes too.
  const values = new Set<string>();
  for (const it of items) {
    const s = valueAt(har, it.path);
    const v = it.span ? s.slice(...it.span) : s;
    if (v.length < 12 || v.includes(REDACTED)) continue;
    // An Authorization value is listed whole; its credential part is what gets echoed elsewhere.
    const cred = /^(?:bearer|basic|token|digest)\s+(\S.{11,})$/i.exec(v)?.[1];
    for (const x of cred ? [v, cred] : [v]) addForms(values, x);
  }
  if (values.size) {
    const taken = new Map<string, [number, number][]>();
    for (const it of items) {
      const k = JSON.stringify(it.path);
      const s = valueAt(har, it.path);
      if (!taken.has(k)) taken.set(k, []);
      taken.get(k)!.push(it.span ?? [0, s.length]);
    }
    const vals = [...values];
    const walk = (v: unknown, path: (string | number)[]) => {
      if (typeof v === "string") {
        if (v.length < 12) return;
        const k = JSON.stringify(path);
        const spans = taken.get(k) ?? [];
        for (const val of vals) {
          for (let at = v.indexOf(val); at >= 0; at = v.indexOf(val, at + val.length)) {
            if (spans.some(([a, b]) => at < b && at + val.length > a)) continue;
            const entry = path[0] === "log" && path[1] === "entries" ? (path[2] as number) : -1;
            items.push({ entry, where: describe(path), name: "", rule: "Same value as another item", preview: mask(val), path, span: [at, at + val.length] });
            spans.push([at, at + val.length]);
            taken.set(k, spans);
          }
        }
      } else if (Array.isArray(v)) v.forEach((x, j) => walk(x, [...path, j]));
      else if (v && typeof v === "object") for (const [key, x] of Object.entries(v)) walk(x, [...path, key]);
    };
    walk(har, []);
  }
  return items;
}

function describe(path: (string | number)[]): string {
  const s = path.filter((p) => typeof p === "string").join(".");
  if (s.includes("request.headers")) return "request header";
  if (s.includes("response.headers")) return "response header";
  if (s.includes("content.text")) return "response body";
  if (s.includes("postData")) return "request body";
  if (s.endsWith("request.url")) return "URL";
  return s.replace(/^log\.entries\.?/, "") || "elsewhere";
}

/** Replaces every item's value with [REDACTED]. Mutates and returns the HAR. */
export function applyItems(har: J, items: Item[]): J {
  const byPath = new Map<string, Item[]>();
  for (const it of items) {
    const k = JSON.stringify(it.path);
    if (!byPath.has(k)) byPath.set(k, []);
    byPath.get(k)!.push(it);
  }
  for (const list of byPath.values()) {
    const path = list[0].path;
    let parent: unknown = har;
    for (const k of path.slice(0, -1)) parent = (parent as J)[k as string];
    const key = path[path.length - 1] as string;
    const s = str((parent as J)[key]);
    if (list.some((it) => !it.span)) {
      (parent as J)[key] = REDACTED;
      continue;
    }
    // Merge overlapping spans, then replace from the end so earlier offsets stay valid.
    const spans = list.map((it) => it.span!).sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const sp of spans) {
      const last = merged[merged.length - 1];
      if (last && sp[0] <= last[1]) last[1] = Math.max(last[1], sp[1]);
      else merged.push([...sp]);
    }
    let out = s;
    for (const [a, b] of merged.reverse()) out = out.slice(0, a) + REDACTED + out.slice(b);
    (parent as J)[key] = out;
  }
  // Keep queryString and the URL in step: a redacted query value is redacted in the URL by the URL rules
  // only when it matched them, so rewrite the URL from the redacted pairs.
  for (const e of arr(obj(har.log).entries)) {
    const req = obj(obj(e).request);
    const qs = arr(req.queryString).map(obj);
    const secret = new Set(qs.filter((q) => str(q.value) === REDACTED).map((q) => str(q.name)));
    if (!secret.size) continue;
    const url = str(req.url);
    const q = url.indexOf("?");
    if (q < 0) continue;
    const hash = url.indexOf("#", q);
    const search = url.slice(q + 1, hash < 0 ? undefined : hash);
    const rewritten = search
      .split("&")
      .map((part) => {
        const eq = part.indexOf("=");
        let name = eq < 0 ? part : part.slice(0, eq);
        try {
          name = decodeURIComponent(name.replace(/\+/g, " "));
        } catch {
          /* keep raw */
        }
        return secret.has(name) && eq >= 0 ? `${part.slice(0, eq)}=${REDACTED}` : part;
      })
      .join("&");
    req.url = url.slice(0, q + 1) + rewritten + (hash < 0 ? "" : url.slice(hash));
  }
  return har;
}

const summarise = (items: Item[]) => {
  const by = new Map<string, number>();
  for (const it of items) by.set(it.where, (by.get(it.where) ?? 0) + 1);
  return [...by].map(([k, v]) => `${v} ${k}${v > 1 ? "s" : ""}`).join(", ");
};

export const ops: Record<string, Op> = {
  table: {
    label: "Read a HAR file",
    in: "text",
    out: "view",
    cost: "run",
    run: async (i) => {
      const l = await load(i);
      if ("error" in l) return l.error;
      const log = obj(l.har.log);
      const r = rows(l.entries);
      const total = r.reduce((a, x) => a + Math.max(0, x.size), 0);
      const end = r.reduce((a, x) => Math.max(a, x.start + Math.max(0, x.time)), 0);
      const creator = obj(log.creator);
      return ok(`${r.length} requests`, {
        view: { rows: r, version: str(log.version), creator: [str(creator.name), str(creator.version)].filter(Boolean).join(" "), pages: arr(log.pages).length },
        stats: [
          ["Requests", r.length.toLocaleString("en")],
          ["Transferred", total < 1048576 ? `${(total / 1024).toFixed(1)} KB` : `${(total / 1048576).toFixed(1)} MB`],
          ["Span", end >= 1000 ? `${(end / 1000).toFixed(2)} s` : `${Math.round(end)} ms`],
        ],
        notes: r.length ? [] : ["The file has no requests in log.entries."],
      });
    },
  },
  entry: {
    label: "One HAR entry",
    in: "text",
    out: "view",
    cost: "run",
    run: async (i, o) => {
      const l = await load(i);
      if ("error" in l) return l.error;
      const e = l.entries[Number(o.index)];
      if (!e) return fail(`No entry ${o.index} in this file.`);
      return ok("", { view: detail(e) });
    },
  },
  scan: {
    label: "Find values to remove",
    in: "text",
    out: "view",
    cost: "run",
    run: async (i, _o, ctx) => {
      const l = await load(i);
      if ("error" in l) return l.error;
      const items = findSensitive(l.har, l.entries, ctx);
      const b64 = l.entries.filter((e) => str(obj(obj(e.response).content).encoding) === "base64" && str(obj(obj(e.response).content).text)).length;
      const warnings = b64 ? [`${b64} response bod${b64 > 1 ? "ies are" : "y is"} base64-encoded (usually images or fonts) and ${b64 > 1 ? "were" : "was"} not searched.`] : [];
      return ok(summarise(items) || "Nothing found by these rules.", { view: { items: items.map(({ path: _p, span: _s, ...rest }) => rest) }, warnings, stats: [["Items", String(items.length)]] });
    },
  },
  sanitise: {
    label: "Write a sanitised HAR",
    in: "text",
    out: "bytes",
    cost: "run",
    run: async (i, _o, ctx) => {
      const l = await load(i);
      if ("error" in l) return l.error;
      // Work on a copy, so the cached original still serves the table and the detail view.
      const har = structuredClone(l.har);
      const items = findSensitive(har, arr(obj(har.log).entries).map(obj), ctx);
      applyItems(har, items);
      ctx.progress(0.9);
      return ok(new TextEncoder().encode(JSON.stringify(har, null, 2)), { filename: "sanitised.har", stats: [["Replaced", String(items.length)]] });
    },
  },
};
