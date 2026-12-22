import { JsonError, parse, type Node } from "../core/jsonast";
import type { Ctx, Data, Op, Result } from "../core/types";
import { asText, bytesLabel, fail, lineCol, ok } from "../core/types";

/**
 * A parsed document as flat arrays in document order (preorder), so a tree of a million nodes
 * crosses to the page as a few typed arrays and one string instead of a million objects.
 * The children of node i are i+1, end[i+1], end[end[i+1]], … up to end[i].
 */
export interface JsonIndex {
  n: number;
  /** The source text; leaf values are slices of it. */
  text: string;
  /** Raw (still quoted) object keys, concatenated. */
  keys: string;
  /** 0 object, 1 array, 2 string, 3 number, 4 true/false/null. */
  type: Uint8Array;
  parent: Int32Array;
  /** One past the last node of this node's subtree. */
  end: Int32Array;
  /** Position among the parent's children, from 0. */
  pos: Int32Array;
  /** Number of children. */
  count: Int32Array;
  depth: Uint16Array;
  /** Offset of the value in text; for leaves vLen is the length of its raw text. */
  vStart: Int32Array;
  vLen: Int32Array;
  /** Offset and length of the raw key in keys, or -1 for array items and the root. */
  kStart: Int32Array;
  kLen: Int32Array;
}

export const T = { object: 0, array: 1, string: 2, number: 3, literal: 4 } as const;
const CODE = { o: 0, a: 1, s: 2, n: 3, l: 4 } as const;

function size(root: Node) {
  let n = 0;
  const stack: Node[] = [root];
  while (stack.length) {
    const x = stack.pop()!;
    n++;
    if (x.t === "a") for (const c of x.v) stack.push(c);
    else if (x.t === "o") for (const [, c] of x.k) stack.push(c);
  }
  return n;
}

export function buildIndex(text: string, root: Node, ctx?: Ctx): JsonIndex {
  const n = size(root);
  const ix: JsonIndex = {
    n, text, keys: "",
    type: new Uint8Array(n), parent: new Int32Array(n), end: new Int32Array(n), pos: new Int32Array(n), count: new Int32Array(n),
    depth: new Uint16Array(n), vStart: new Int32Array(n), vLen: new Int32Array(n), kStart: new Int32Array(n).fill(-1), kLen: new Int32Array(n),
  };
  const keyParts: string[] = [];
  let keyAt = 0;
  let next = 0;
  // Iterative preorder walk; "exit" entries close a subtree by recording its end.
  const stack: (readonly [Node, number, number, number, string | null] | number)[] = [[root, -1, 0, 0, null]];
  while (stack.length) {
    const top = stack.pop()!;
    if (typeof top === "number") {
      ix.end[top] = next;
      continue;
    }
    const [node, parent, pos, depth, key] = top;
    const i = next++;
    ix.type[i] = CODE[node.t];
    ix.parent[i] = parent;
    ix.pos[i] = pos;
    ix.depth[i] = depth;
    ix.vStart[i] = node.at;
    if (key !== null) {
      ix.kStart[i] = keyAt;
      ix.kLen[i] = key.length;
      keyParts.push(key);
      keyAt += key.length;
    }
    stack.push(i);
    if (node.t === "o") {
      ix.count[i] = node.k.length;
      for (let c = node.k.length - 1; c >= 0; c--) stack.push([node.k[c][1], i, c, depth + 1, node.k[c][0]]);
    } else if (node.t === "a") {
      ix.count[i] = node.v.length;
      for (let c = node.v.length - 1; c >= 0; c--) stack.push([node.v[c], i, c, depth + 1, null]);
    } else ix.vLen[i] = node.raw.length;
    if (ctx && (i & 0xffff) === 0) ctx.progress(0.5 + (0.5 * i) / n);
  }
  ix.keys = keyParts.join("");
  return ix;
}

export async function index(input: Data, ctx: Ctx): Promise<Result> {
  const text = await asText(input);
  if (!text.trim()) return fail("The input is empty", { hint: "Paste JSON or open a .json file." });
  const started = performance.now();
  let parsed;
  try {
    parsed = parse(text, true);
  } catch (e) {
    if (!(e instanceof JsonError)) throw e;
    const { line, column } = lineCol(text, e.at);
    return fail(e.message, { line, column, hint: e.hint });
  }
  ctx.progress(0.5);
  const ix = buildIndex(text, parsed.root, ctx);
  const notes: string[] = [];
  const warnings: string[] = [];
  if (parsed.comments || parsed.trailingCommas) notes.push("Comments and trailing commas were skipped.");
  if (parsed.duplicates.length) warnings.push(`${parsed.duplicates.length} duplicate key${parsed.duplicates.length > 1 ? "s" : ""}, first “${parsed.duplicates[0].key}” on line ${lineCol(text, parsed.duplicates[0].at).line}. Each is shown; JSON.parse would keep only the last.`);
  return ok("", {
    view: ix,
    notes,
    warnings,
    stats: [
      ["Nodes", ix.n.toLocaleString()],
      ["Depth", String(parsed.depth)],
      ["Size", bytesLabel(input instanceof Blob ? input.size : new TextEncoder().encode(text).length)],
      ["Parsed in", `${Math.round(performance.now() - started)} ms`],
    ],
  });
}

// ---- paths, shared with the view ----

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Decoded keys and indexes from the root to node i. */
export function pathOf(ix: JsonIndex, i: number): (string | number)[] {
  const out: (string | number)[] = [];
  for (let x = i; ix.parent[x] >= 0; x = ix.parent[x]) out.push(ix.kStart[x] >= 0 ? (JSON.parse(ix.keys.slice(ix.kStart[x], ix.kStart[x] + ix.kLen[x])) as string) : ix.pos[x]);
  return out.reverse();
}

export const jqPath = (p: (string | number)[]) => (p.length ? p.map((s) => (typeof s === "number" ? `[${s}]` : IDENT.test(s) ? `.${s}` : `[${JSON.stringify(s)}]`)).join("").replace(/^\[/, ".[") : ".");

export const jsonPath = (p: (string | number)[]) =>
  `$${p.map((s) => (typeof s === "number" ? `[${s}]` : IDENT.test(s) ? `.${s}` : `['${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`)).join("")}`;

/** The JSON text of node i's subtree, built from the index. Numbers and strings keep their source text. */
export function valueText(ix: JsonIndex, i: number, indent = "  "): string {
  const out: string[] = [];
  const walk = (x: number, pad: string) => {
    const t = ix.type[x];
    if (t >= 2) return void out.push(ix.text.slice(ix.vStart[x], ix.vStart[x] + ix.vLen[x]));
    if (!ix.count[x]) return void out.push(t === 0 ? "{}" : "[]");
    const inner = pad + indent;
    out.push(t === 0 ? "{" : "[", "\n");
    let first = true;
    for (let c = x + 1; c < ix.end[x]; c = ix.end[c]) {
      if (!first) out.push(",\n");
      first = false;
      out.push(inner);
      if (t === 0) out.push(ix.keys.slice(ix.kStart[c], ix.kStart[c] + ix.kLen[c]), ": ");
      walk(c, inner);
    }
    out.push("\n", pad, t === 0 ? "}" : "]");
  };
  walk(i, "");
  return out.join("");
}

export const ops: Record<string, Op> = {
  index: { label: "Index JSON for the tree view", in: "text", out: "view", cost: "live", run: (i, _o, ctx) => index(i, ctx) },
};
