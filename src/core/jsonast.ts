// A JSON parser that keeps number and string text exactly as written, so big integers, -0 and
// 1.10 survive formatting. With `loose`, it accepts comments and trailing commas (JSONC) and
// counts what it skipped. Errors carry the UTF-16 offset of the problem.

export type Node =
  | { t: "o"; k: [key: string, value: Node][]; at: number }
  | { t: "a"; v: Node[]; at: number }
  | { t: "s"; raw: string; at: number }
  | { t: "n"; raw: string; at: number }
  | { t: "l"; raw: "true" | "false" | "null"; at: number };

export interface Parsed {
  root: Node;
  comments: number;
  trailingCommas: number;
  duplicates: { key: string; at: number }[];
  depth: number;
}

export class JsonError extends Error {
  constructor(message: string, readonly at: number, readonly hint?: string) {
    super(message);
  }
}

const MAX_DEPTH = 1000;

export function parse(src: string, loose = false): Parsed {
  let i = 0;
  let comments = 0;
  let trailingCommas = 0;
  let depth = 0;
  let comma = 0;
  let maxDepth = 0;
  const duplicates: Parsed["duplicates"] = [];
  const n = src.length;
  if (src.charCodeAt(0) === 0xfeff) i = 1;

  const ws = () => {
    for (;;) {
      const c = src.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9) i++;
      else if (c === 47 && (src[i + 1] === "/" || src[i + 1] === "*")) {
        if (!loose) throw new JsonError("Comments are not allowed in JSON", i, "Turn on “Allow comments” to strip them.");
        comments++;
        if (src[i + 1] === "/") {
          const e = src.indexOf("\n", i);
          i = e < 0 ? n : e + 1;
        } else {
          const e = src.indexOf("*/", i + 2);
          if (e < 0) throw new JsonError("This comment is never closed", i);
          i = e + 2;
        }
      } else return;
    }
  };

  const describe = (at: number) => (at >= n ? "the end of the input" : `“${src[at] === "\n" ? "\\n" : src[at]}”`);

  const str = (): Extract<Node, { t: "s" }> => {
    const at = i;
    i++;
    for (;;) {
      const c = src.charCodeAt(i);
      if (i >= n) throw new JsonError("This string is never closed", at, "Add the closing double quote.");
      if (c === 34) break;
      if (c === 92) {
        const e = src[i + 1];
        if (e === "u") {
          if (!/^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) throw new JsonError("A \\u escape needs four hex digits", i);
          i += 6;
          continue;
        }
        if (!'"\\/bfnrt'.includes(e)) throw new JsonError(`“\\${e}” is not a JSON escape`, i, 'Valid escapes are \\" \\\\ \\/ \\b \\f \\n \\r \\t and \\uXXXX.');
        i += 2;
        continue;
      }
      if (c < 32) throw new JsonError("A raw control character (such as a line break or tab) is inside a string", i, "Write it as an escape, for example \\n or \\t.");
      i++;
    }
    i++;
    return { t: "s", raw: src.slice(at, i), at };
  };

  const num = (): Node => {
    const at = i;
    const m = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    m.lastIndex = i;
    const r = m.exec(src);
    if (!r) throw new JsonError(`Expected a number at ${describe(i)}`, i);
    i += r[0].length;
    const c = src[i];
    if (c && /[0-9.eExX]/.test(c)) throw new JsonError("This number is not valid JSON", at, "JSON numbers have no leading zeros, hex, or trailing dots.");
    return { t: "n", raw: r[0], at };
  };

  const value = (): Node => {
    ws();
    const c = src[i];
    const at = i;
    if (c === "{") return obj();
    if (c === "[") return arr();
    if (c === '"') return str();
    if (c === "-" || (c >= "0" && c <= "9")) return num();
    for (const w of ["true", "false", "null"] as const) {
      if (src.startsWith(w, i)) {
        i += w.length;
        return { t: "l", raw: w, at };
      }
    }
    if (c === "'") throw new JsonError("JSON strings use double quotes, not single quotes", i);
    if (src.startsWith("undefined", i) || src.startsWith("NaN", i) || src.startsWith("Infinity", i))
      throw new JsonError(`${src.slice(i).match(/^\w+/)![0]} is not a JSON value`, i, "Use null, or a string.");
    throw new JsonError(`Expected a value but found ${describe(i)}`, i);
  };

  const enter = (at: number) => {
    if (++depth > MAX_DEPTH) throw new JsonError(`Nested deeper than ${MAX_DEPTH} levels`, at);
    if (depth > maxDepth) maxDepth = depth;
  };

  const obj = (): Node => {
    const at = i;
    enter(at);
    i++;
    const k: [string, Node][] = [];
    const seen = new Set<string>();
    ws();
    if (src[i] === "}") {
      i++;
      depth--;
      return { t: "o", k, at };
    }
    for (;;) {
      ws();
      if (src[i] !== '"') {
        if (src[i] === "}" && k.length) {
          if (!loose) throw new JsonError("Trailing comma before “}”", comma, "Remove the comma, or turn on “Allow comments”.");
          trailingCommas++;
          i++;
          depth--;
          return { t: "o", k, at };
        }
        if (src[i] === "'") throw new JsonError("Keys must use double quotes, not single quotes", i);
        if (/[A-Za-z_$]/.test(src[i] ?? "")) throw new JsonError("Keys must be in double quotes", i, `Write "${src.slice(i).match(/^[\w$]+/)![0]}".`);
        throw new JsonError(`Expected a key in double quotes but found ${describe(i)}`, i);
      }
      const keyNode = str();
      const key = keyNode.raw;
      const decoded = JSON.parse(key) as string;
      if (seen.has(decoded)) duplicates.push({ key: decoded, at: keyNode.at });
      seen.add(decoded);
      ws();
      if (src[i] !== ":") throw new JsonError(`Expected “:” after the key ${key} but found ${describe(i)}`, i);
      i++;
      k.push([key, value()]);
      ws();
      if (src[i] === ",") {
        comma = i++;
        continue;
      }
      if (src[i] === "}") {
        i++;
        depth--;
        return { t: "o", k, at };
      }
      if (src[i] === '"') throw new JsonError("Missing comma between two members", i, "Add a comma before this key.");
      throw new JsonError(i >= n ? "This object is never closed" : `Expected “,” or “}” but found ${describe(i)}`, i >= n ? at : i);
    }
  };

  const arr = (): Node => {
    const at = i;
    enter(at);
    i++;
    const v: Node[] = [];
    ws();
    if (src[i] === "]") {
      i++;
      depth--;
      return { t: "a", v, at };
    }
    for (;;) {
      ws();
      if (src[i] === "]" && v.length) {
        if (!loose) throw new JsonError("Trailing comma before “]”", comma, "Remove the comma, or turn on “Allow comments”.");
        trailingCommas++;
        i++;
        depth--;
        return { t: "a", v, at };
      }
      v.push(value());
      ws();
      if (src[i] === ",") {
        comma = i++;
        continue;
      }
      if (src[i] === "]") {
        i++;
        depth--;
        return { t: "a", v, at };
      }
      throw new JsonError(i >= n ? "This array is never closed" : `Expected “,” or “]” but found ${describe(i)}`, i >= n ? at : i);
    }
  };

  ws();
  if (i >= n) throw new JsonError("The input is empty", 0);
  const root = value();
  ws();
  if (i < n) throw new JsonError(`Unexpected ${describe(i)} after the end of the JSON value`, i, "JSON holds one value. For one value per line, use JSONL.");
  return { root, comments, trailingCommas, duplicates, depth: maxDepth };
}

export interface PrintOptions {
  indent: string;
  sortKeys?: boolean;
}

const keyOf = (raw: string) => JSON.parse(raw) as string;

/** Prints a parsed tree. An empty indent prints minified JSON. */
export function print(root: Node, o: PrintOptions): string {
  const out: string[] = [];
  const nl = o.indent ? "\n" : "";
  const colon = o.indent ? ": " : ":";
  const walk = (node: Node, pad: string) => {
    switch (node.t) {
      case "s":
      case "n":
      case "l":
        out.push(node.raw);
        return;
      case "a": {
        if (!node.v.length) return void out.push("[]");
        const inner = pad + o.indent;
        out.push("[", nl);
        node.v.forEach((c, idx) => {
          out.push(inner);
          walk(c, inner);
          out.push(idx < node.v.length - 1 ? "," : "", nl);
        });
        out.push(pad, "]");
        return;
      }
      case "o": {
        if (!node.k.length) return void out.push("{}");
        const inner = pad + o.indent;
        const members = o.sortKeys ? [...node.k].sort((a, b) => (keyOf(a[0]) < keyOf(b[0]) ? -1 : keyOf(a[0]) > keyOf(b[0]) ? 1 : 0)) : node.k;
        out.push("{", nl);
        members.forEach(([k, v], idx) => {
          out.push(inner, k, colon);
          walk(v, inner);
          out.push(idx < members.length - 1 ? "," : "", nl);
        });
        out.push(pad, "}");
        return;
      }
    }
  };
  walk(root, "");
  return out.join("");
}

/** Converts a tree to plain JavaScript values. Numbers outside the safe integer range become BigInt. */
export function toValue(node: Node): unknown {
  switch (node.t) {
    case "s":
      return JSON.parse(node.raw);
    case "l":
      return node.raw === "null" ? null : node.raw === "true";
    case "n": {
      if (/^-?\d+$/.test(node.raw)) {
        const b = BigInt(node.raw);
        if (b > BigInt(Number.MAX_SAFE_INTEGER) || b < BigInt(Number.MIN_SAFE_INTEGER)) return b;
      }
      return Number(node.raw);
    }
    case "a":
      return node.v.map(toValue);
    case "o": {
      const o: Record<string, unknown> = {};
      // defineProperty, not assignment: a "__proto__" key in the input must be a plain key, not a prototype change.
      for (const [k, v] of node.k) Object.defineProperty(o, keyOf(k), { value: toValue(v), enumerable: true, writable: true, configurable: true });
      return o;
    }
  }
}
