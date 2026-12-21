import { JsonError, parse, print, toValue, type Node } from "../core/jsonast";
import type { Op, Opts, Result } from "../core/types";
import { asText, fail, lineCol, ok } from "../core/types";

export interface Change {
  op: "add" | "remove" | "replace";
  /** RFC 6901 JSON Pointer. */
  pointer: string;
  /** The same place as a jq path, for reading. */
  path: string;
  /** Minified JSON text of the old and new values, exact as written. */
  from?: string;
  to?: string;
  /** 1-based lines in each side, where the value is. */
  lineA?: number;
  lineB?: number;
}

export interface DiffView {
  changes: Change[];
  patch: string;
  counts: { add: number; remove: number; replace: number };
}

const esc = (k: string) => k.replace(/~/g, "~0").replace(/\//g, "~1");
const jqKey = (k: string) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`);
const min = (n: Node) => print(n, { indent: "" });
const kind = (n: Node) => (n.t === "o" ? "object" : n.t === "a" ? "array" : "leaf");

function side(text: string, label: string): { root: Node; text: string } | Result {
  if (!text.trim()) return fail(`${label} is empty`, { hint: "Paste a JSON document on each side." });
  try {
    return { root: parse(text, true).root, text };
  } catch (e) {
    if (!(e instanceof JsonError)) throw e;
    const { line, column } = lineCol(text, e.at);
    return fail(`${label}, line ${line}, column ${column}: ${e.message}`, { hint: e.hint });
  }
}

/** Structural diff: object keys matched by name (order ignored), arrays by index, leaves by value. */
export function diffJson(a: Node, b: Node, ta: string, tb: string): Change[] {
  const out: Change[] = [];
  const la = lines(ta);
  const lb = lines(tb);
  const walk = (x: Node, y: Node, pointer: string, path: string) => {
    if (kind(x) !== kind(y) || (kind(x) === "leaf" && !same(x, y))) {
      out.push({ op: "replace", pointer, path: path || ".", from: min(x), to: min(y), lineA: la(x), lineB: lb(y) });
      return;
    }
    if (x.t === "o" && y.t === "o") {
      const mx = new Map(x.k.map(([k, v]) => [JSON.parse(k) as string, v]));
      const my = new Map(y.k.map(([k, v]) => [JSON.parse(k) as string, v]));
      for (const [k, v] of mx) {
        const w = my.get(k);
        if (w === undefined) out.push({ op: "remove", pointer: `${pointer}/${esc(k)}`, path: path + jqKey(k), from: min(v), lineA: la(v) });
        else walk(v, w, `${pointer}/${esc(k)}`, path + jqKey(k));
      }
      for (const [k, w] of my) if (!mx.has(k)) out.push({ op: "add", pointer: `${pointer}/${esc(k)}`, path: path + jqKey(k), to: min(w), lineB: lb(w) });
    } else if (x.t === "a" && y.t === "a") {
      const n = Math.min(x.v.length, y.v.length);
      for (let i = 0; i < n; i++) walk(x.v[i], y.v[i], `${pointer}/${i}`, `${path}[${i}]`);
      for (let i = n; i < y.v.length; i++) out.push({ op: "add", pointer: `${pointer}/${i}`, path: `${path}[${i}]`, to: min(y.v[i]), lineB: lb(y.v[i]) });
      // Removed from the end backwards, so each index is still valid when the patch is applied in order.
      for (let i = x.v.length - 1; i >= n; i--) out.push({ op: "remove", pointer: `${pointer}/${i}`, path: `${path}[${i}]`, from: min(x.v[i]), lineA: la(x.v[i]) });
    }
  };
  walk(a, b, "", "");
  return out;
}

/** Leaves are equal when their values are: 1.0 equals 1e0, "\u00e9" equals "é". Numbers compare as exact decimals, never as doubles. */
function same(x: Node, y: Node) {
  if (x.t !== y.t || !("raw" in x) || !("raw" in y)) return false;
  if (x.raw === y.raw) return true;
  if (x.t === "n") return decimal(x.raw) === decimal(y.raw);
  return toValue(x) === toValue(y);
}

/** A JSON number's exact value as sign, significant digits and exponent: "1.50e2" and "150" both give "+15e1". */
export function decimal(raw: string): string {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!m) return raw;
  const digits = (m[2] + (m[3] ?? "")).replace(/^0+/, "");
  if (!digits) return "0";
  const trimmed = digits.replace(/0+$/, "");
  // value = digits × 10^(exp − fraction length); moving trailing zeros into the exponent.
  const exp = BigInt(m[4] ?? 0) - BigInt((m[3] ?? "").length) + BigInt(digits.length - trimmed.length);
  return `${m[1] ? "-" : "+"}${trimmed}e${exp}`;
}

/** 1-based line of an offset, by binary search over line starts. */
function lines(text: string) {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (n: Node) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= n.at) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

export function toPatch(changes: Change[]): string {
  if (!changes.length) return "[]";
  const lines = changes.map((c) => {
    const parts = [`"op": "${c.op}"`, `"path": ${JSON.stringify(c.pointer)}`];
    if (c.op !== "remove") parts.push(`"value": ${c.to}`);
    return `  { ${parts.join(", ")} }`;
  });
  return `[\n${lines.join(",\n")}\n]`;
}

export async function run(a: string, o: Opts): Promise<Result> {
  const A = side(a, "Left");
  if ("ok" in A) return A;
  const B = side(String(o.other ?? ""), "Right");
  if ("ok" in B) return B;
  const changes = diffJson(A.root, B.root, A.text, B.text);
  const counts = { add: 0, remove: 0, replace: 0 };
  for (const c of changes) counts[c.op]++;
  const patch = toPatch(changes);
  const view: DiffView = { changes, patch, counts };
  return ok(patch, {
    lang: "json",
    view,
    stats: changes.length ? [["Added", String(counts.add)], ["Removed", String(counts.remove)], ["Changed", String(counts.replace)]] : [["Changes", "none"]],
    filename: "changes.patch.json",
  });
}

export const ops: Record<string, Op> = {
  diff: { label: "Compare two JSON documents", in: "text", out: "view", cost: "live", run: async (i, o) => run(await asText(i), o) },
};
