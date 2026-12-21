import type { Op, Opts, Result } from "../core/types";
import { asText, ok } from "../core/types";

// Line and case operations. Lines keep the input's line ending (CRLF stays CRLF).

const eolOf = (t: string) => (t.includes("\r\n") ? "\r\n" : "\n");
const linesOf = (t: string) => t.split(/\r?\n/);

/** Splits an identifier or phrase into words: "HTTPResponseCode" → HTTP, Response, Code. Digits stay with the word before them. */
export function words(s: string): string[] {
  return s.match(/\p{Lu}+(?=\p{Lu}[\p{Ll}\p{M}])|\p{Lu}?[\p{Ll}\p{M}]+\p{N}*|\p{Lu}+[\p{M}\p{N}]*|\p{N}+[\p{Ll}\p{M}]*|[\p{L}\p{M}]+[\p{N}]*/gu) ?? [];
}

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

const STYLES: Record<string, (ws: string[]) => string> = {
  camel: (ws) => ws.map((w, i) => (i ? cap(w) : w.toLowerCase())).join(""),
  pascal: (ws) => ws.map(cap).join(""),
  snake: (ws) => ws.map((w) => w.toLowerCase()).join("_"),
  kebab: (ws) => ws.map((w) => w.toLowerCase()).join("-"),
  constant: (ws) => ws.map((w) => w.toUpperCase()).join("_"),
  title: (ws) => ws.map(cap).join(" "),
  sentence: (ws) => ws.map((w, i) => (i ? w.toLowerCase() : cap(w))).join(" "),
};

function perLine(t: string, fn: (line: string) => string): string {
  return linesOf(t).map(fn).join(eolOf(t));
}

export function changeCase(t: string, style: string): string {
  if (style === "lower") return t.toLowerCase();
  if (style === "upper") return t.toUpperCase();
  const f = STYLES[style] ?? STYLES.camel;
  return perLine(t, (l) => f(words(l)));
}

/** Drops a single trailing empty line so "a\nb\n" is two lines, as `wc -l` and editors count them. */
function body(t: string): { lines: string[]; trailing: boolean } {
  const lines = linesOf(t);
  const trailing = lines.length > 1 && lines[lines.length - 1] === "";
  if (trailing) lines.pop();
  return { lines, trailing };
}
const join = (t: string, lines: string[], trailing: boolean) => lines.join(eolOf(t)) + (trailing ? eolOf(t) : "");

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function sortLines(t: string, o: Opts): Result {
  const { lines, trailing } = body(t);
  let out = [...lines];
  if (o.order === "codepoint") out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  else out.sort((a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0));
  if (o.reverse === true) out.reverse();
  const notes: string[] = [];
  if (o.unique === true) {
    const before = out.length;
    out = out.filter((l, i) => i === 0 || l !== out[i - 1]);
    if (before > out.length) notes.push(`Removed ${before - out.length} repeated line${before - out.length > 1 ? "s" : ""}.`);
  }
  return ok(join(t, out, trailing), { notes, stats: [["Lines", String(out.length)]] });
}

function dedupe(t: string, o: Opts): Result {
  const { lines, trailing } = body(t);
  const seen = new Set<string>();
  const key = (l: string) => {
    let k = o.trim === true ? l.trim() : l;
    if (o.ignoreCase === true) k = k.toLowerCase();
    return k;
  };
  const out = lines.filter((l) => {
    const k = key(l);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const gone = lines.length - out.length;
  return ok(join(t, out, trailing), {
    notes: gone ? [`Removed ${gone} duplicate line${gone > 1 ? "s" : ""}; the first of each is kept in place.`] : ["No duplicate lines."],
    stats: [["Lines", `${lines.length} → ${out.length}`]],
  });
}

const graphemes = (s: string) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s), (g) => g.segment);

function reverse(t: string, o: Opts): Result {
  if (o.unit === "chars") return ok(graphemes(t).reverse().join(""), { notes: ["Reversed by grapheme, so emoji and accented letters stay whole."] });
  const { lines, trailing } = body(t);
  return ok(join(t, lines.reverse(), trailing));
}

function trim(t: string, o: Opts): Result {
  const { lines: raw, trailing } = body(t);
  let lines = raw.map((l) => (o.side === "start" ? l.trimStart() : o.side === "end" ? l.trimEnd() : l.trim()));
  const before = lines.length;
  if (o.blank === true) lines = lines.filter((l) => l !== "");
  const notes = before > lines.length ? [`Removed ${before - lines.length} blank line${before - lines.length > 1 ? "s" : ""}.`] : [];
  return ok(join(t, lines, trailing), { notes });
}

function numberLines(t: string, o: Opts): Result {
  const { lines, trailing } = body(t);
  const start = Number.isFinite(Number(o.start)) ? Math.trunc(Number(o.start)) : 1;
  const width = String(start + lines.length - 1).length;
  const sep = o.sep === "tab" ? "\t" : o.sep === "dot" ? ". " : o.sep === "colon" ? ": " : "  ";
  return ok(join(t, lines.map((l, i) => String(start + i).padStart(width) + sep + l), trailing));
}

/** Greedy wrap by grapheme count. Words longer than the width are broken. Existing line breaks and indents are kept. */
export function wrap(t: string, width: number): string {
  const w = Math.max(1, Math.trunc(width) || 80);
  return perLine(t, (line) => {
    const indent = /^[ \t]*/.exec(line)![0];
    const parts = line.slice(indent.length).split(/ +/).filter(Boolean);
    if (!parts.length) return line;
    const room = Math.max(1, w - graphemes(indent).length);
    const out: string[] = [];
    let cur: string[] = [];
    let len = 0;
    const flush = () => {
      out.push(indent + cur.join(" "));
      cur = [];
      len = 0;
    };
    for (const word of parts) {
      let g = graphemes(word);
      while (g.length > room) {
        if (cur.length) flush();
        out.push(indent + g.slice(0, room).join(""));
        g = g.slice(room);
      }
      if (!g.length) continue;
      if (cur.length && len + 1 + g.length > room) flush();
      len += (cur.length ? 1 : 0) + g.length;
      cur.push(g.join(""));
    }
    if (cur.length) flush();
    return out.join(eolOf(t));
  });
}

const FOLD: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", đ: "d", ð: "d", ł: "l", þ: "th", ı: "i", "&": " and " };

export function slugify(s: string, ascii: boolean): string {
  let t = s.toLowerCase().replace(/[ßæœøđðłþı&]/g, (c) => FOLD[c]).normalize("NFKD").replace(/\p{M}/gu, "");
  t = ascii ? t.replace(/[^a-z0-9]+/g, "-") : t.replace(/[^\p{L}\p{N}]+/gu, "-");
  return t.replace(/^-+|-+$/g, "");
}

export function counts(t: string): [string, number][] {
  const seg = new Intl.Segmenter(undefined, { granularity: "word" });
  let wordsN = 0;
  for (const s of seg.segment(t)) if (s.isWordLike) wordsN++;
  const lines = t === "" ? 0 : body(t).lines.length;
  return [
    ["Characters (graphemes, as you see them)", graphemes(t).length],
    ["Code points", Array.from(t).length],
    ["UTF-16 code units (JavaScript length)", t.length],
    ["UTF-8 bytes", new TextEncoder().encode(t).length],
    ["Words", wordsN],
    ["Lines", lines],
    ["Blank lines", t === "" ? 0 : body(t).lines.filter((l) => !l.trim()).length],
  ];
}

function count(t: string): Result {
  const c = counts(t);
  const pad = Math.max(...c.map(([k]) => k.length));
  const notes: string[] = [];
  if (c[0][1] !== c[2][1]) notes.push("The counts differ because some characters take more than one code unit: emoji, accented letters written with combining marks, or letters outside the Basic Multilingual Plane.");
  return ok(c.map(([k, v]) => `${k.padEnd(pad)}  ${v.toLocaleString("en-US")}`).join("\n"), { notes });
}

const op = (label: string, fn: (t: string, o: Opts) => Result | string): Op => ({
  label,
  in: "text",
  out: "text",
  cost: "live",
  run: async (i, o) => {
    const r = fn(await asText(i), o);
    return typeof r === "string" ? ok(r) : r;
  },
});

export const ops: Record<string, Op> = {
  case: op("Change case", (t, o) => changeCase(t, String(o.style ?? "camel"))),
  sort: op("Sort lines", sortLines),
  dedupe: op("Remove duplicate lines", dedupe),
  reverse: op("Reverse", reverse),
  trim: op("Trim lines", trim),
  number: op("Number lines", numberLines),
  wrap: op("Wrap lines", (t, o) => wrap(t, Number(o.width ?? 80))),
  slug: op("Slugify", (t, o) => perLine(t, (l) => slugify(l, o.ascii !== false))),
  count: op("Count", count),
};
