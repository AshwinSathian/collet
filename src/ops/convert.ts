import { JsonError, parse as parseJson, toValue, type Node } from "../core/jsonast";
import type { Lang, Op, Opts, Result } from "../core/types";
import { asText, fail, lineCol, ok } from "../core/types";

export type Format = "json" | "yaml" | "toml" | "csv" | "xml" | "jsonl";
const NAMES: Record<Format, string> = { json: "JSON", yaml: "YAML", toml: "TOML", csv: "CSV", xml: "XML", jsonl: "JSONL" };
const XML_OPTS = { ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text", parseTagValue: false, parseAttributeValue: false, ignoreDeclaration: true, ignorePiTags: true };

class InputError extends Error {
  constructor(message: string, readonly line?: number, readonly column?: number, readonly hint?: string) {
    super(message);
  }
}

/** Guesses the format of a text from its first characters and lines. YAML is the fallback. */
export function sniff(text: string): Format {
  const t = text.replace(/^\uFEFF/, "").trimStart();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      parseJson(t, true);
      return "json";
    } catch {
      const lines = t.split("\n").filter((l) => l.trim());
      if (lines.length > 1 && lines.slice(0, 20).every((l) => /^\s*[{[]/.test(l) && ok1(l))) return "jsonl";
      // A TOML table header also starts with "[".
      if (/^\[[\w.\-" ]+\]\s*$/m.test(t) && /^\s*[\w."-]+\s*=/m.test(t)) return "toml";
      return "json";
    }
  }
  if (t.startsWith("<")) return "xml";
  const lines = t.split("\n").slice(0, 50).filter((l) => l.trim() && !/^\s*#/.test(l));
  const assigns = lines.filter((l) => /^\s*[\w."'-]+\s*=\s*\S/.test(l)).length;
  const pairs = lines.filter((l) => /^\s*(-\s+)?[\w"'-][^:=]*:(\s|$)/.test(l)).length;
  if (assigns && assigns >= pairs) return "toml";
  const first = lines[0] ?? "";
  if (!/^\s*-\s|:\s|:$/.test(first)) {
    for (const d of [",", "\t", ";", "|"]) {
      const n = first.split(d).length;
      if (n > 1 && lines.slice(1, 10).every((l) => Math.abs(l.split(d).length - n) <= 1)) return "csv";
    }
  }
  return "yaml";
}

function ok1(line: string) {
  try {
    parseJson(line);
    return true;
  } catch {
    return false;
  }
}

interface Read {
  value: unknown;
  notes: string[];
  warnings: string[];
}

function fromJsonNode(root: Node, warnings: string[]) {
  let rounded = 0;
  let tiny = 0;
  const walk = (n: Node) => {
    if (n.t === "n" && !Number.isFinite(Number(n.raw))) return; // becomes Infinity; the writer says what it did with it
    if (n.t === "n" && Number(n.raw) === 0 && /[1-9]/.test(n.raw.replace(/[eE].*$/, ""))) tiny++;
    else if (n.t === "n" && /[.eE]/.test(n.raw) && n.raw.replace(/^-|[eE].*$/g, "").replace(".", "").replace(/^0+/, "").length > 17) rounded++;
    else if (n.t === "a") n.v.forEach(walk);
    else if (n.t === "o") n.k.forEach(([, v]) => walk(v));
  };
  walk(root);
  if (tiny) warnings.push(`${tiny} number${tiny > 1 ? "s are" : " is"} too small for a double and became 0.`);
  if (rounded) warnings.push(`${rounded} decimal number${rounded > 1 ? "s have" : " has"} more than 17 significant digits and ${rounded > 1 ? "were" : "was"} rounded to the nearest double.`);
  return toValue(root);
}

async function read(text: string, from: Format, o: Opts): Promise<Read> {
  const notes: string[] = [];
  const warnings: string[] = [];
  switch (from) {
    case "json": {
      try {
        const p = parseJson(text, true);
        if (p.comments) warnings.push(`${p.comments} comment${p.comments > 1 ? "s were" : " was"} dropped.`);
        if (p.duplicates.length) warnings.push(`${p.duplicates.length} duplicate key${p.duplicates.length > 1 ? "s" : ""} (first “${p.duplicates[0].key}”): the last value of each was kept.`);
        return { value: fromJsonNode(p.root, warnings), notes, warnings };
      } catch (e) {
        if (e instanceof JsonError) {
          const { line, column } = lineCol(text, e.at);
          throw new InputError(e.message, line, column, e.hint);
        }
        throw e;
      }
    }
    case "jsonl": {
      const out: unknown[] = [];
      const lines = text.split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        try {
          out.push(fromJsonNode(parseJson(lines[i]).root, warnings));
        } catch (e) {
          if (e instanceof JsonError) throw new InputError(`${e.message} (JSONL line ${i + 1})`, i + 1, lineCol(lines[i], e.at).column, "Each line must hold one complete JSON value.");
          throw e;
        }
      }
      return { value: out, notes, warnings };
    }
    case "yaml": {
      const Y = await import("yaml");
      const docs = Y.parseAllDocuments(text, { intAsBigInt: true, merge: true });
      if (!Array.isArray(docs)) return { value: null, notes, warnings };
      let comments = 0;
      let aliases = 0;
      for (const d of docs) {
        const err = d.errors[0];
        if (err) {
          const pos = err.linePos?.[0];
          throw new InputError(err.message.split("\n")[0].replace(/ at line \d+, column \d+:?$/, ""), pos?.line, pos?.col);
        }
        if (d.commentBefore || d.comment) comments++;
        Y.visit(d, {
          Node(_, n) {
            if (n.comment || n.commentBefore) comments++;
            if (Y.isAlias(n)) aliases++;
          },
        });
      }
      if (comments) warnings.push(`Comments were dropped (${comments}).`);
      if (aliases) notes.push(`${aliases} YAML alias${aliases > 1 ? "es were" : " was"} replaced by a copy of the anchored value.`);
      if (docs.length > 1) notes.push(`The input holds ${docs.length} YAML documents; they became one array.`);
      let values: unknown[];
      try {
        values = docs.map((d) => d.toJS());
      } catch (e) {
        // yaml refuses alias chains that would expand without bound ("billion laughs").
        throw new InputError(e instanceof Error ? e.message : String(e), undefined, undefined, "Reduce the number of aliases that point at large values.");
      }
      return { value: docs.length === 1 ? values[0] : values, notes, warnings };
    }
    case "toml": {
      const T = await import("smol-toml");
      try {
        const v = T.parse(text, { integersAsBigInt: "asNeeded" });
        if (/(^|\s)#/m.test(text)) warnings.push("Comments were dropped.");
        let dates = 0;
        const fix = (x: unknown): unknown => {
          if (x instanceof Date) {
            dates++;
            return x.toISOString();
          }
          if (Array.isArray(x)) return x.map(fix);
          if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, fix(y)]));
          return x;
        };
        const value = fix(v);
        if (dates) warnings.push(`${dates} TOML date${dates > 1 ? "s became strings" : " became a string"}.`);
        return { value, notes, warnings };
      } catch (e) {
        if (e instanceof T.TomlError) throw new InputError(e.message.split("\n")[0].replace(/^Invalid TOML document: /, ""), e.line, e.column);
        throw e;
      }
    }
    case "csv": {
      const Papa = (await import("papaparse")).default;
      const r = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), { header: true, skipEmptyLines: "greedy" });
      const bad = r.errors.find((e) => e.type === "Quotes");
      if (bad) throw new InputError(`${bad.message}${bad.row !== undefined ? ` (data row ${bad.row + 1})` : ""}`, undefined, undefined, "A quoted cell must end with a closing double quote; a quote inside it is written twice.");
      const ragged = r.errors.filter((e) => e.type === "FieldMismatch").length;
      if (ragged) warnings.push(`${ragged} row${ragged > 1 ? "s have" : " has"} a different number of cells than the header.`);
      const renamed = Object.entries((r.meta as { renamedHeaders?: Record<string, string> }).renamedHeaders ?? {});
      if (renamed.length) warnings.push(`The header repeats a name, so ${renamed.map(([to, from]) => `the second “${from}” became “${to}”`).join(", ")}.`);
      const typed = o.typed !== false;
      const rows = r.data.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typed ? typedCell(v) : v])));
      if (typed) notes.push("Numbers and true/false were read as JSON values; turn off “Typed CSV” to keep every cell as a string.");
      return { value: rows, notes, warnings };
    }
    case "xml": {
      const { XMLParser, XMLValidator } = await import("fast-xml-parser");
      const v = XMLValidator.validate(text);
      if (v !== true) throw new InputError(v.err.msg, v.err.line, v.err.col);
      if (text.includes("<!--")) warnings.push("XML comments were dropped.");
      notes.push("Attributes appear as “@name” and element text as “#text”. All values stay strings.");
      try {
        return { value: new XMLParser({ ...XML_OPTS, htmlEntities: true }).parse(text), notes, warnings };
      } catch (e) {
        // fast-xml-parser refuses names such as __proto__ by throwing.
        throw new InputError(e instanceof Error ? e.message.replace(/^\[SECURITY\]\s*/, "") : String(e));
      }
    }
  }
}

/** A CSV cell as a JSON value when that loses nothing: safe integers, short decimals, true and false. */
function typedCell(v: string | undefined): unknown {
  if (v === undefined) return "";
  if (v === "true" || v === "false") return v === "true";
  if (/^-?(0|[1-9]\d{0,14})$/.test(v)) return Number(v);
  if (/^-?(0|[1-9]\d*)\.\d+$/.test(v) && v.replace(/[-.]/g, "").replace(/^0+/, "").length <= 15 && !/0$/.test(v)) return Number(v);
  return v;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** JSON text for a value that may hold BigInt, keeping big integers exact. */
export function stringifyJson(v: unknown, indent: string, pad = ""): string {
  if (typeof v === "bigint") return v.toString();
  if (v === undefined) return "null";
  if (Array.isArray(v)) {
    if (!v.length) return "[]";
    const inner = pad + indent;
    const nl = indent ? "\n" : "";
    return `[${nl}${v.map((x) => inner + stringifyJson(x, indent, inner)).join(`,${nl}`)}${nl}${pad}]`;
  }
  if (isObj(v)) {
    const keys = Object.keys(v);
    if (!keys.length) return "{}";
    const inner = pad + indent;
    const nl = indent ? "\n" : "";
    return `{${nl}${keys.map((k) => `${inner}${JSON.stringify(k)}:${indent ? " " : ""}${stringifyJson(v[k], indent, inner)}`).join(`,${nl}`)}${nl}${pad}}`;
  }
  if (typeof v === "number" && !Number.isFinite(v)) return "null";
  return JSON.stringify(v);
}

/** JSON has no Infinity or NaN (YAML's .inf and .nan, or numbers beyond a double); stringifyJson writes null. */
function noteNonFinite(v: unknown, warnings: string[]) {
  let n = 0;
  const walk = (x: unknown): void => {
    if (typeof x === "number" && !Number.isFinite(x)) n++;
    else if (Array.isArray(x)) x.forEach(walk);
    else if (isObj(x)) Object.values(x).forEach(walk);
  };
  walk(v);
  if (n) warnings.push(`${n} value${n > 1 ? "s are" : " is"} infinite or not a number, which JSON cannot hold, and became null.`);
}

/** Sets a key as plain data, so "__proto__" stays a key instead of changing the prototype. */
const put = (o: Record<string, unknown>, k: string, v: unknown) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });

/** Flattens to dotted columns. Returns how many cells two paths both wanted (such as "a.b" and a nested a → b). */
function flatten(v: unknown, prefix: string, out: Record<string, unknown>): number {
  let clashes = 0;
  const set = (k: string, x: unknown) => (Object.hasOwn(out, k) ? clashes++ : put(out, k, x));
  if (Array.isArray(v) || isObj(v)) {
    const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x] as const) : Object.entries(v);
    if (!entries.length) set(prefix, Array.isArray(v) ? "[]" : "{}");
    for (const [k, x] of entries) clashes += flatten(x, prefix ? `${prefix}.${k}` : k, out);
  } else set(prefix, v);
  return clashes;
}

async function write(value: unknown, to: Format, o: Opts, notes: string[], warnings: string[]): Promise<{ out: string; lang: Lang }> {
  const indent = o.indent === "4" ? "    " : "  ";
  switch (to) {
    case "json":
      noteNonFinite(value, warnings);
      return { out: stringifyJson(value, indent), lang: "json" };
    case "jsonl": {
      noteNonFinite(value, warnings);
      const items = Array.isArray(value) ? value : [value];
      if (!Array.isArray(value)) notes.push("The input is not an array, so the output is one line.");
      return { out: items.map((x) => stringifyJson(x, "")).join("\n"), lang: "json" };
    }
    case "yaml": {
      const Y = await import("yaml");
      return { out: Y.stringify(value, { indent: indent.length, lineWidth: 0, aliasDuplicateObjects: false }), lang: "yaml" };
    }
    case "toml": {
      const T = await import("smol-toml");
      let root = value;
      if (!isObj(root)) {
        root = { items: value };
        notes.push("TOML needs a table at the top, so the value was put under the key “items”.");
      }
      let nulls = 0;
      let big = 0;
      let reordered = false;
      const fix = (x: unknown): unknown => {
        if (typeof x === "bigint" && (x > 9223372036854775807n || x < -9223372036854775808n)) {
          big++;
          return x.toString();
        }
        if (Array.isArray(x)) {
          const kept = x.filter((y) => y !== null && y !== undefined);
          nulls += x.length - kept.length;
          return kept.map(fix);
        }
        if (isObj(x)) {
          const out: Record<string, unknown> = {};
          let sawTable = false;
          for (const [k, y] of Object.entries(x)) {
            if (y === null || y === undefined) {
              nulls++;
              continue;
            }
            if (isObj(y)) sawTable = true;
            else if (sawTable) reordered = true;
            put(out, k, fix(y));
          }
          return out;
        }
        return x;
      };
      const out = T.stringify(fix(root) as Record<string, never>);
      if (nulls) warnings.push(`TOML has no null: ${nulls} null value${nulls > 1 ? "s were" : " was"} left out.`);
      if (big) warnings.push(`${big} integer${big > 1 ? "s are" : " is"} outside TOML's 64-bit range and ${big > 1 ? "were" : "was"} written as ${big > 1 ? "strings" : "a string"}.`);
      if (reordered) notes.push("TOML writes plain keys before sub-tables, so some keys moved.");
      return { out, lang: "toml" };
    }
    case "csv": {
      const Papa = (await import("papaparse")).default;
      const rows = Array.isArray(value) ? value : [value];
      let clashes = 0;
      const flat = rows.map((r) => {
        const f: Record<string, unknown> = {};
        clashes += flatten(isObj(r) || Array.isArray(r) ? r : { value: r }, "", f);
        return f;
      });
      if (clashes) warnings.push(`${clashes} value${clashes > 1 ? "s were" : " was"} dropped because two paths flatten to the same column name, such as “a.b” and a nested a → b.`);
      const cols: string[] = [];
      const seen = new Set<string>();
      for (const r of flat) for (const k of Object.keys(r)) if (!seen.has(k)) (seen.add(k), cols.push(k));
      let nested = false;
      let nulls = 0;
      const data = flat.map((r) =>
        cols.map((c) => {
          if (c.includes(".")) nested = true;
          const v = r[c];
          if (v === null) nulls++;
          return v === null || v === undefined ? "" : typeof v === "bigint" ? v.toString() : String(v);
        }),
      );
      if (nested) notes.push("Nested values were flattened into columns with dotted names, such as “address.city” and “tags.0”.");
      if (nulls) warnings.push(`CSV has no null: ${nulls} null${nulls > 1 ? "s were" : " was"} written as empty cells.`);
      if (!Array.isArray(value)) notes.push("The input is not an array, so the CSV has one row.");
      return { out: Papa.unparse({ fields: cols, data }, { newline: "\n" }), lang: "csv" };
    }
    case "xml": {
      const { XMLBuilder } = await import("fast-xml-parser");
      let root = value;
      if (!isObj(root) || Object.keys(root).filter((k) => !k.startsWith("@")).length !== 1 || Array.isArray(Object.values(root)[0])) {
        root = { root: Array.isArray(value) ? { item: value } : isObj(value) ? value : { "#text": value } };
        notes.push("XML needs a single root element, so the value was wrapped in <root>.");
      }
      const bad = new Set<string>();
      const fix = (x: unknown): unknown => {
        if (Array.isArray(x)) return x.map(fix);
        if (isObj(x)) {
          const out: Record<string, unknown> = {};
          for (const [k, y] of Object.entries(x)) {
            const name = k.startsWith("@") ? k.slice(1) : k;
            if (k !== "#text" && !/^[A-Za-z_][\w.-]*$/.test(name)) {
              bad.add(k);
              put(out, k.startsWith("@") ? `@${xmlName(name)}` : xmlName(name), fix(y));
            } else put(out, k, fix(y));
          }
          return out;
        }
        if (typeof x === "bigint") return x.toString();
        return x === null ? "" : x;
      };
      const out = new XMLBuilder({ ...XML_OPTS, format: true, indentBy: indent, suppressEmptyNode: true }).build(fix(root));
      if (bad.size) warnings.push(`${bad.size} key${bad.size > 1 ? "s are" : " is"} not a valid XML name and ${bad.size > 1 ? "were" : "was"} changed, for example “${[...bad][0]}”.`);
      return { out: out.trimEnd(), lang: "xml" };
    }
  }
}

const xmlName = (k: string) => (/^[A-Za-z_]/.test(k) ? k : `_${k}`).replace(/[^\w.-]/g, "_");

export async function convert(text: string, o: Opts): Promise<Result> {
  if (!text.trim()) return fail("The input is empty", { hint: "Paste JSON, YAML, TOML, CSV, XML or JSONL." });
  const from = (o.from && o.from !== "auto" ? o.from : sniff(text)) as Format;
  const to = String(o.to ?? "yaml") as Format;
  try {
    const { value, notes, warnings } = await read(text, from, o);
    const { out, lang } = await write(value, to, o, notes, warnings);
    return ok(out, {
      lang,
      notes,
      warnings,
      stats: [["From", `${NAMES[from]}${o.from === "auto" || !o.from ? " (detected)" : ""}`], ["To", NAMES[to]]],
      filename: `converted.${to === "jsonl" ? "jsonl" : to}`,
    });
  } catch (e) {
    if (e instanceof InputError) return fail(`${NAMES[from]}: ${e.message}`, { line: e.line, column: e.column, hint: e.hint ?? (o.from === "auto" || !o.from ? `Detected as ${NAMES[from]}. If that is wrong, choose the format under “From”.` : undefined) });
    throw e;
  }
}

export const ops: Record<string, Op> = {
  convert: { label: "Convert data format", in: "text", out: "text", cost: "live", run: async (i, o) => convert(await asText(i), o) },
};
