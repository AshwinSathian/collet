import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";

const DEFAULT_PORT: Record<string, string> = { "http:": "80", "https:": "443", "ws:": "80", "wss:": "443", "ftp:": "21" };

/** Decodes percent escapes; returns null when they are not valid UTF-8. */
function pct(s: string): string | null {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

async function parse(input: string): Promise<Result> {
  const lines = input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return fail("The input is empty", { hint: "Paste a URL such as https://example.com/path?q=1." });
  const notes: string[] = [];
  const warnings: string[] = [];
  if (lines.length > 1) warnings.push(`Parsed the first of ${lines.length} lines.`);
  let text = lines[0];
  let u: URL;
  if (!URL.canParse(text) && /^[\w.-]+\.[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(text) && URL.canParse(`https://${text}`)) {
    text = `https://${text}`;
    notes.push("No scheme given; read as https://.");
  }
  try {
    u = new URL(text);
  } catch {
    const hint = /^\/|^\.\.?\//.test(text) ? "This is a relative URL. Parsing needs an absolute one: add a scheme and host, such as https://example.com." : /\s/.test(text) ? "URLs cannot contain spaces. Encode them as %20." : "Check the scheme (https://) and the host.";
    return fail(`Not a valid URL: “${text.length > 80 ? text.slice(0, 80) + "…" : text}”`, { line: 1, column: 1, hint });
  }
  const { toUnicode } = (await import("punycode/punycode.js")).default;
  const rows: [string, string][] = [["Scheme", u.protocol.slice(0, -1)]];
  if (u.username) rows.push(["Username", pct(u.username) ?? u.username]);
  if (u.password) {
    rows.push(["Password", "•".repeat(Math.min(12, u.password.length))]);
    warnings.push("This URL carries a password. Browsers strip it from requests, and it ends up in logs and history.");
  }
  if (u.host) {
    const uni = toUnicode(u.hostname);
    rows.push(["Host", uni]);
    if (uni !== u.hostname) {
      rows.push(["ASCII host", u.hostname]);
      notes.push(`International host: DNS and the browser use the ASCII form ${u.hostname}.`);
    }
    const def = DEFAULT_PORT[u.protocol];
    if (u.port) rows.push(["Port", u.port]);
    else if (def) rows.push(["Port", `${def} (default for ${u.protocol.slice(0, -1)})`]);
    if (/^\d+\.\d+\.\d+\.\d+$|^\[/.test(u.hostname)) rows.push(["Host type", u.hostname.startsWith("[") ? "IPv6 address" : "IPv4 address"]);
  }
  rows.push(["Path", u.pathname || "(none)"]);
  const path = pct(u.pathname);
  if (path === null) warnings.push("The path has % escapes that are not valid UTF-8.");
  else if (path !== u.pathname) rows.push(["Path, decoded", path]);
  if (u.search) rows.push(["Query", u.search]);
  if (u.hash) rows.push(["Fragment", pct(u.hash.slice(1)) ?? u.hash.slice(1)]);
  rows.push(["Origin", u.origin === "null" ? "(opaque: this scheme has no origin)" : u.origin]);
  if (u.href !== text) rows.push(["Normalised", u.href]);

  const w = rows.reduce((m, [k]) => Math.max(m, k.length), 0) + 2;
  const out = rows.map(([k, v]) => k.padEnd(w) + v);
  const params = [...u.searchParams];
  if (params.length) {
    out.push("", `Query parameters (${params.length})`);
    const kw = Math.min(24, params.reduce((m, [k]) => Math.max(m, k.length), 0));
    const count = new Map<string, number>();
    for (const [k] of params) count.set(k, (count.get(k) ?? 0) + 1);
    for (const [k, v] of params) out.push(`  ${(k || "(empty name)").padEnd(kw)} = ${v}${(count.get(k) ?? 0) > 1 ? "   (repeated)" : ""}`);
    const dup = [...count].filter(([, n]) => n > 1).map(([k]) => k);
    if (dup.length) notes.push(`Repeated parameter${dup.length > 1 ? "s" : ""} ${dup.map((k) => `“${k}”`).join(", ")}: servers differ on whether they keep the first, the last or all values.`);
    if (/\+/.test(u.search)) notes.push("A + in the query reads as a space here, as form decoding does. decodeURIComponent keeps it as +.");
  }
  if (/[^\x00-\x7f]/.test(text) && u.href !== text) notes.push("Non-ASCII characters are percent-encoded in the normalised form.");
  return ok(out.join("\n"), { notes, warnings, stats: [["Parts", String(rows.length)], ["Parameters", String(params.length)]] });
}

// What each encoder leaves alone, beyond A-Z a-z 0-9.
const KEEP = { component: "-_.!~*'()", uri: "-_.!~*'();/?:@&=+$,#", form: "-_.*" } as const;
type Style = keyof typeof KEEP;
const STYLE_NAME: Record<Style, string> = { component: "encodeURIComponent", uri: "encodeURI", form: "Form encoding" };

export function formEncode(s: string) {
  // application/x-www-form-urlencoded: space becomes +, and only *-._ stay as they are.
  return new URLSearchParams([["", s]]).toString().slice(1);
}

function encodeWith(style: Style, s: string) {
  return style === "component" ? encodeURIComponent(s) : style === "uri" ? encodeURI(s) : formEncode(s);
}

/** Characters in s (other than letters and digits) that an encoder changes. */
function changed(style: Style, s: string) {
  const set = new Set<string>();
  for (const ch of s) if (!/[A-Za-z0-9]/.test(ch) && !KEEP[style].includes(ch)) set.add(ch);
  return [...set];
}

const show = (chars: string[]) =>
  chars.slice(0, 12).map((c) => (c === " " ? "space" : /[\x00-\x1f\x7f]/.test(c) ? `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}` : c)).join(" ") + (chars.length > 12 ? ` and ${chars.length - 12} more` : "");

function encode(s: string, o: Opts): Result {
  const style = (o.style as Style) ?? "component";
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s)) return fail("The text has a lone surrogate (half of an emoji or other character), which cannot be percent-encoded.");
  const out = encodeWith(style, s);
  const notes: string[] = [];
  for (const other of Object.keys(KEEP) as Style[]) {
    if (other === style) continue;
    const mine = new Set(changed(style, s));
    const theirs = changed(other, s);
    const extra = theirs.filter((c) => !mine.has(c));
    const fewer = [...mine].filter((c) => !theirs.includes(c));
    if (extra.length) notes.push(`${STYLE_NAME[other]} would also change ${show(extra)}.`);
    if (fewer.length) notes.push(`${STYLE_NAME[other]} would leave ${show(fewer)} as is.`);
  }
  const set = new Set(changed(style, s));
  let n = 0;
  for (const ch of s) if (set.has(ch)) n++;
  return ok(out, { notes, stats: [["Characters changed", String(n)]] });
}

function decode(s: string, o: Opts): Result {
  const style = (o.style as Style) ?? "component";
  const notes: string[] = [];
  let text = s;
  if (style === "form") text = text.replace(/\+/g, " ");
  else if (/\+/.test(text)) notes.push("A + stays a +. If this came from a form or a query string, choose Form encoding to read + as a space.");
  const bad = /%(?![0-9A-Fa-f]{2})/.exec(text);
  if (bad) return fail("A % is not followed by two hex digits", { ...pos(s, bad.index), hint: "Write a literal % as %25." });
  try {
    const out = style === "uri" ? decodeURI(text) : decodeURIComponent(text);
    if (style === "uri" && /%(2[346BCF]|3[ABDF]|40)/i.test(text)) notes.push("decodeURI keeps escapes of reserved characters such as %2F and %3F. Choose Component to decode them too.");
    return ok(out, { notes });
  } catch {
    // Find the first escape run that is not valid UTF-8.
    const re = /(?:%[0-9A-Fa-f]{2})+/g;
    for (let m; (m = re.exec(text)); ) {
      if (pct(m[0]) === null) return fail(`The escapes ${m[0].length > 24 ? m[0].slice(0, 24) + "…" : m[0]} are not valid UTF-8`, { ...pos(s, m.index), hint: "The text may be in another encoding, such as Latin-1." });
    }
    return fail("The escapes are not valid UTF-8");
  }
}

function pos(s: string, i: number) {
  const before = s.slice(0, i).split("\n");
  return { line: before.length, column: before[before.length - 1].length + 1 };
}

export const ops: Record<string, Op> = {
  parse: { label: "Parse URL", in: "text", out: "text", cost: "live", run: async (i) => parse(await asText(i)) },
  encode: { label: "URL encode", in: "text", out: "text", cost: "live", run: async (i, o) => encode(await asText(i), o) },
  decode: { label: "URL decode", in: "text", out: "text", cost: "live", run: async (i, o) => decode(await asText(i), o) },
};
