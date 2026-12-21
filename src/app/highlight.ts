import type { Lang } from "../core/types";

// Colours output text with the CSS Custom Highlight API. The text stays one text node, so
// selection, copy and find-in-page behave as in plain text, and no HTML is built.

type Kind = "key" | "str" | "num" | "lit" | "punc" | "err";
const KINDS: Kind[] = ["key", "str", "num", "lit", "punc", "err"];
const LIMIT = 200_000;

const api = () => (typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Map<string, Highlight> }).highlights : null);
const owned = new WeakMap<Element, Range[]>();

function sets() {
  const reg = api();
  if (!reg) return null;
  const out = {} as Record<Kind, Highlight>;
  for (const k of KINDS) {
    let hl = reg.get(`tok-${k}`);
    if (!hl) {
      hl = new Highlight();
      reg.set(`tok-${k}`, hl);
    }
    out[k] = hl;
  }
  return out;
}

function clear(el: Element) {
  const s = sets();
  const old = owned.get(el);
  if (s && old) for (const r of old) for (const k of KINDS) s[k].delete(r);
  owned.delete(el);
}

type Tok = [start: number, end: number, kind: Kind];

function jsonTokens(t: string): Tok[] {
  const out: Tok[] = [];
  const re = /"(?:[^"\\\n]|\\.)*"(\s*:)?|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\btrue\b|\bfalse\b|\bnull\b|[{}[\],:]/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const s = m[0];
    const c = s[0];
    if (c === '"') out.push([m.index, m.index + (m[1] ? s.length - m[1].length : s.length), m[1] ? "key" : "str"]);
    else if (c === "-" || (c >= "0" && c <= "9")) out.push([m.index, m.index + s.length, "num"]);
    else if (c === "t" || c === "f" || c === "n") out.push([m.index, m.index + s.length, "lit"]);
    else out.push([m.index, m.index + 1, "punc"]);
  }
  return out;
}

function lineTokens(t: string): Tok[] {
  // YAML, TOML, INI-like and similar: keys before a colon or equals sign, quoted strings, numbers, comments.
  const out: Tok[] = [];
  const re = /^(\s*-?\s*)([\w.$@-]+|"[^"\n]*")(\s*[:=])(?=\s|$)|"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|(?<![\w.])-?\d+(?:\.\d+)?(?![\w.])|\b(?:true|false|null|yes|no)\b|(?:^|\s)#.*$/gm;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    if (m[2]) {
      const start = m.index + m[1].length;
      out.push([start, start + m[2].length, "key"]);
      continue;
    }
    const s = m[0];
    const c = s.trimStart()[0];
    const kind: Kind = c === '"' || c === "'" ? "str" : c === "#" ? "punc" : /[-\d]/.test(c) ? "num" : "lit";
    out.push([m.index, m.index + s.length, kind]);
  }
  return out;
}

const TOKENIZERS: Partial<Record<Lang, (t: string) => Tok[]>> = { json: jsonTokens, yaml: lineTokens, toml: lineTokens };

/** Puts text in the element and colours it. Returns the text node. */
export function paint(el: HTMLElement, text: string, lang: Lang = "plain", errorAt?: [number, number]): Text {
  clear(el);
  const node = document.createTextNode(text);
  el.replaceChildren(node);
  const s = sets();
  if (!s) return node;
  const ranges: Range[] = [];
  const add = (a: number, b: number, k: Kind) => {
    const r = new Range();
    r.setStart(node, a);
    r.setEnd(node, b);
    s[k].add(r);
    ranges.push(r);
  };
  const tok = TOKENIZERS[lang];
  if (tok && text.length <= LIMIT) for (const [a, b, k] of tok(text)) add(a, b, k);
  if (errorAt) add(Math.min(errorAt[0], text.length), Math.min(errorAt[1], text.length), "err");
  owned.set(el, ranges);
  return node;
}
