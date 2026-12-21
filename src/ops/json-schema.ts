import { JsonError, parse, toValue, type Node } from "../core/jsonast";
import type { Op, Opts, Result } from "../core/types";
import { asText, fail, lineCol, ok } from "../core/types";

type Draft = "2020-12" | "2019-09" | "7" | "4";
const DRAFT_URI: Record<string, Draft> = {
  "https://json-schema.org/draft/2020-12/schema": "2020-12",
  "https://json-schema.org/draft/2019-09/schema": "2019-09",
  "http://json-schema.org/draft-07/schema": "7",
  "http://json-schema.org/draft-04/schema": "4",
};

/** BigInt cannot be validated; a number that big is still a number for every keyword except exact equality. */
const plain = (v: unknown): unknown =>
  typeof v === "bigint" ? Number(v) : Array.isArray(v) ? v.map(plain) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;

function read(text: string, what: string): { root: Node; value: unknown } | Result {
  if (!text.trim()) return fail(`The ${what} is empty`, { hint: what === "schema" ? "Paste a JSON Schema into Schema, or switch to Infer to make one from the document." : "Paste the JSON document to check." });
  try {
    const root = parse(text, true).root;
    return { root, value: plain(toValue(root)) };
  } catch (e) {
    if (!(e instanceof JsonError)) throw e;
    const { line, column } = lineCol(text, e.at);
    // Positions in the schema would point into the wrong box, so they go into the message instead.
    return what === "schema" ? fail(`Schema, line ${line}, column ${column}: ${e.message}`, { hint: e.hint }) : fail(e.message, { line, column, hint: e.hint });
  }
}

/** Follows a JSON Pointer such as "#/items/0/name" through the parsed tree to the node's offset. */
function locate(root: Node, pointer: string): number {
  let n: Node | undefined = root;
  for (const raw of pointer.replace(/^#\/?/, "").split("/").filter(Boolean)) {
    const seg = decodeURIComponent(raw).replace(/~1/g, "/").replace(/~0/g, "~");
    if (n?.t === "o") n = n.k.find(([k]) => JSON.parse(k) === seg)?.[1];
    else if (n?.t === "a") n = n.v[Number(seg)];
    else break;
  }
  return n?.at ?? root.at;
}

export async function validate(text: string, o: Opts): Promise<Result> {
  const doc = read(text, "document");
  if ("ok" in doc) return doc;
  const sch = read(String(o.schema ?? ""), "schema");
  if ("ok" in sch) return sch;
  const schema = sch.value;
  if (typeof schema !== "boolean" && (typeof schema !== "object" || schema === null || Array.isArray(schema)))
    return fail("The schema must be a JSON object (or true or false)", { hint: 'A minimal schema is {"type": "object"}.' });
  const declared = typeof schema === "object" ? DRAFT_URI[String((schema as { $schema?: string }).$schema ?? "").replace(/#$/, "")] : undefined;
  const draft: Draft = o.draft === "auto" || !o.draft ? (declared ?? "2020-12") : (String(o.draft) as Draft);
  const { Validator } = await import("@cfworker/json-schema");
  let result;
  try {
    result = new Validator(schema as object, draft, false).validate(doc.value);
  } catch (e) {
    return fail(`The schema could not be used: ${e instanceof Error ? e.message : String(e)}`, { hint: "Check $ref targets: references to other files or URLs cannot be fetched here." });
  }
  const notes: string[] = [];
  if (declared && o.draft !== "auto" && o.draft && declared !== draft) notes.push(`The schema declares draft ${declared}, but it was checked as draft ${draft}.`);
  if (/"format"\s*:/.test(String(o.schema))) notes.push("format is checked as an assertion (date-time, email, uri, uuid, ipv4 and others).");
  const label = `draft ${draft}${o.draft === "auto" || !o.draft ? (declared ? ", from $schema" : ", the default") : ", as chosen"}`;
  if (result.valid) return ok(`Valid: the document matches the schema (${label}).`, { notes, stats: [["Errors", "0"], ["Draft", draft]] });
  // Drop "Property x does not match schema" wrappers when a more specific error below them explains why.
  const errs = result.errors.filter((e) => !result.errors.some((f) => f !== e && f.keywordLocation.startsWith(`${e.keywordLocation}/`)));
  const lines = errs.map((e) => {
    const { line } = lineCol(text, locate(doc.root, e.instanceLocation));
    const path = e.instanceLocation.replace(/^#/, "") || "/";
    return `${path}  (line ${line})\n  ${e.keyword}: ${e.error}\n  schema: ${e.keywordLocation}`;
  });
  return ok(`Invalid: ${errs.length} error${errs.length > 1 ? "s" : ""} (${label}).\n\n${lines.join("\n\n")}`, {
    notes,
    stats: [["Errors", String(errs.length)], ["Draft", draft]],
    filename: "validation.txt",
  });
}

// ---- infer ----

type S = Record<string, unknown>;
const FORMATS: [string, RegExp][] = [
  ["date-time", /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/],
  ["date", /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/],
  ["email", /^[^\s@]+@[^\s@]+\.[^\s@]+$/],
  ["uuid", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i],
  ["uri", /^[a-z][a-z0-9+.-]*:\/\/[^\s]+$/i],
];

interface Acc {
  types: Set<string>;
  count: number;
  strings: string[];
  props: Map<string, Acc>;
  objects: number;
  items: Acc | null;
}
const acc = (): Acc => ({ types: new Set(), count: 0, strings: [], props: new Map(), objects: 0, items: null });

function add(a: Acc, v: unknown) {
  a.count++;
  if (v === null) a.types.add("null");
  else if (typeof v === "boolean") a.types.add("boolean");
  else if (typeof v === "bigint") a.types.add("integer");
  else if (typeof v === "number") a.types.add(Number.isInteger(v) ? "integer" : "number");
  else if (typeof v === "string") {
    a.types.add("string");
    if (a.strings.length < 10_000) a.strings.push(v);
  } else if (Array.isArray(v)) {
    a.types.add("array");
    for (const x of v) add((a.items ??= acc()), x);
  } else if (typeof v === "object") {
    a.types.add("object");
    a.objects++;
    for (const [k, x] of Object.entries(v)) {
      let p = a.props.get(k);
      if (!p) a.props.set(k, (p = acc()));
      add(p, x);
    }
  }
}

function emit(a: Acc): S {
  const s: S = {};
  const types = [...a.types];
  if (types.includes("integer") && types.includes("number")) types.splice(types.indexOf("integer"), 1);
  if (types.length === 1) s.type = types[0];
  else if (types.length > 1) s.type = types;
  if (a.types.has("string") && a.strings.length) {
    const f = FORMATS.find(([, re]) => a.strings.every((x) => re.test(x)));
    if (f) s.format = f[0];
  }
  if (a.types.has("object")) {
    s.properties = Object.fromEntries([...a.props].map(([k, p]) => [k, emit(p)]));
    const required = [...a.props].filter(([, p]) => p.count === a.objects).map(([k]) => k);
    if (required.length) s.required = required;
  }
  if (a.types.has("array") && a.items) s.items = emit(a.items);
  return s;
}

export function inferSchema(value: unknown): S {
  const a = acc();
  add(a, value);
  return { $schema: "https://json-schema.org/draft/2020-12/schema", ...emit(a) };
}

export async function infer(text: string): Promise<Result> {
  const doc = read(text, "document");
  if ("ok" in doc) return doc;
  const schema = inferSchema(doc.value);
  return ok(JSON.stringify(schema, null, 2), {
    lang: "json",
    notes: [
      "Every key seen in all objects at a place is required. A format is added only when every string sample matches it.",
      ...(Array.isArray(doc.value) ? [`The ${(doc.value as unknown[]).length} array items were merged into one items schema.`] : []),
    ],
    filename: "schema.json",
  });
}

export const ops: Record<string, Op> = {
  validate: { label: "Validate JSON against a schema", in: "text", out: "text", cost: "live", run: async (i, o) => validate(await asText(i), o) },
  infer: { label: "Infer a JSON Schema", in: "text", out: "text", cost: "live", run: async (i) => infer(await asText(i)) },
};
