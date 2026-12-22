import { JsonError, parse as parseJson, toValue } from "../core/jsonast";
import type { Ctx, Data, Op, Opts, Result } from "../core/types";
import { bytesLabel, fail, lineCol, ok } from "../core/types";
import { stringifyJson } from "./convert";

// One run = a fresh in-memory database: import every source, run the query, return the result.
// Nothing is kept between runs, so the worker can be stopped at any time.

export interface Source {
  name: string;
  size: number;
}

export interface Bundle {
  query: string;
  sources: Source[];
}

/** Packs a query and its sources into one Blob for the worker: a length, a JSON header, then each source's bytes. */
export function pack(query: string, sources: { name: string; data: Blob }[]): Blob {
  const header = new TextEncoder().encode(JSON.stringify({ query, sources: sources.map((s) => ({ name: s.name, size: s.data.size })) } satisfies Bundle));
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, header.length, true);
  return new Blob([len, header, ...sources.map((s) => s.data)]);
}

async function unpack(input: Data): Promise<{ bundle: Bundle; parts: Blob[] }> {
  const blob = input instanceof Blob ? input : new Blob([input as BlobPart]);
  const n = new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0, true);
  const bundle = JSON.parse(await blob.slice(4, 4 + n).text()) as Bundle;
  let at = 4 + n;
  const parts = bundle.sources.map((s) => {
    const p = blob.slice(at, at + s.size);
    at += s.size;
    return p;
  });
  return { bundle, parts };
}

export interface TableInfo {
  name: string;
  columns: [name: string, type: string][];
  rows: number;
  from: string;
}

export type Cell = string | number | bigint | null;

export interface SqlView {
  tables: TableInfo[];
  columns: string[];
  rows: Cell[][];
  total: number;
  statements: number;
  changes: number;
  importMs: number;
  queryMs: number;
}

type Sqlite = Awaited<ReturnType<typeof import("@sqlite.org/sqlite-wasm").default>>;
type DB = InstanceType<Sqlite["oo1"]["DB"]>;
let engine: Promise<Sqlite> | null = null;
const load = () => (engine ??= import("@sqlite.org/sqlite-wasm").then((m) => m.default()).catch((e) => ((engine = null), Promise.reject(e))));

const SHOW = 1000;
const MAGIC = "SQLite format 3\0";

class SourceError extends Error {}

const q = (id: string) => `"${id.replace(/"/g, '""')}"`;

/** A table name from a file name: letters, digits and underscores, not starting with a digit. */
export function tableName(file: string, taken: Set<string>) {
  let base = file.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "data";
  if (/^\d/.test(base)) base = `t_${base}`;
  let name = base;
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base}_${i}`;
  taken.add(name.toLowerCase());
  return name;
}

const INT = /^-?(0|[1-9]\d{0,17})$/;
const REAL = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;

function createTable(db: DB, name: string, cols: string[], types: string[], rows: Iterable<unknown[]>, ctx: Ctx, total: number) {
  db.exec(`CREATE TABLE ${q(name)} (${cols.map((c, i) => `${q(c)} ${types[i]}`).join(", ")})`);
  const stmt = db.prepare(`INSERT INTO ${q(name)} VALUES (${cols.map(() => "?").join(", ")})`);
  let n = 0;
  try {
    db.transaction(() => {
      for (const r of rows) {
        stmt.bind(r as never).stepReset();
        if (++n % 20_000 === 0) ctx.progress(Math.min(0.9, n / Math.max(total, 1)));
      }
    });
  } finally {
    stmt.finalize();
  }
  return n;
}

function uniqueCols(names: string[]) {
  const seen = new Set<string>();
  return names.map((c, i) => {
    let n = c.trim() || `column${i + 1}`;
    for (let k = 2; seen.has(n.toLowerCase()); k++) n = `${c.trim() || `column${i + 1}`}_${k}`;
    seen.add(n.toLowerCase());
    return n;
  });
}

async function importCsv(db: DB, name: string, text: string, ctx: Ctx) {
  const Papa = (await import("papaparse")).default;
  const r = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), { skipEmptyLines: "greedy" });
  const bad = r.errors.find((e) => e.type === "Quotes");
  if (bad) throw new SourceError(`${bad.message}${bad.row !== undefined ? ` (row ${bad.row + 1})` : ""}`);
  const [head, ...body] = r.data;
  if (!head) throw new SourceError("it has no rows");
  const cols = uniqueCols(head);
  const types = cols.map((_, i) => {
    let t = "INTEGER";
    for (const row of body) {
      const v = row[i];
      if (v === undefined || v === "") continue;
      if (t === "INTEGER" && !INT.test(v)) t = "REAL";
      if (t === "REAL" && !REAL.test(v)) return "TEXT";
    }
    return body.some((row) => row[i]) ? t : "TEXT";
  });
  const rows = body.map((row) => cols.map((_, i) => (row[i] === undefined || row[i] === "" ? null : row[i])));
  return createTable(db, name, cols, types, rows, ctx, rows.length);
}

function cellFor(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "bigint") return v >= -9223372036854775808n && v <= 9223372036854775807n ? v : v.toString();
  if (typeof v === "number" || typeof v === "string") return v;
  return stringifyJson(v, "");
}

function importValues(db: DB, name: string, values: unknown[], ctx: Ctx) {
  const objects = values.every((v) => v !== null && typeof v === "object" && !Array.isArray(v));
  if (!objects) return createTable(db, name, ["value"], [""], values.map((v) => [cellFor(v)]), ctx, values.length);
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const v of values as Record<string, unknown>[]) for (const k of Object.keys(v)) if (!seen.has(k)) (seen.add(k), cols.push(k));
  const names = uniqueCols(cols);
  const rows = (function* () {
    for (const v of values as Record<string, unknown>[]) yield cols.map((c) => cellFor(v[c]));
  })();
  return createTable(db, name, names, names.map(() => ""), rows, ctx, values.length);
}

function importJson(db: DB, name: string, text: string, ctx: Ctx) {
  let v: unknown;
  try {
    v = toValue(parseJson(text, true).root);
  } catch (e) {
    if (e instanceof JsonError) {
      const { line, column } = lineCol(text, e.at);
      throw new SourceError(`line ${line}, column ${column}: ${e.message}`);
    }
    throw e;
  }
  return importValues(db, name, Array.isArray(v) ? v : [v], ctx);
}

function importJsonl(db: DB, name: string, text: string, ctx: Ctx) {
  const values: unknown[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    try {
      values.push(toValue(parseJson(lines[i]).root));
    } catch (e) {
      if (e instanceof JsonError) throw new SourceError(`line ${i + 1}: ${e.message}`);
      throw e;
    }
  }
  return importValues(db, name, values, ctx);
}

function kindOf(name: string, head: string): "sqlite" | "json" | "jsonl" | "csv" {
  if (head.startsWith(MAGIC)) return "sqlite";
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();
  if (ext === "jsonl" || ext === "ndjson") return "jsonl";
  if (ext === "json") return "json";
  if (ext === "csv" || ext === "tsv" || ext === "txt") return "csv";
  const t = head.trimStart();
  if (t.startsWith("[")) return "json";
  if (t.startsWith("{")) return /^\{.*\}\s*\n\s*\{/.test(t) ? "jsonl" : "json";
  return "csv";
}

function attach(sqlite: Sqlite, db: DB, schema: string, bytes: Uint8Array) {
  if (schema !== "main") db.exec(`ATTACH ':memory:' AS ${q(schema)}`);
  const p = sqlite.wasm.allocFromTypedArray(bytes);
  const { capi } = sqlite;
  const rc = capi.sqlite3_deserialize(db.pointer!, schema, p, bytes.length, bytes.length, capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE);
  if (rc !== 0) throw new SourceError(`SQLite could not open it (${capi.sqlite3_js_rc_str(rc)})`);
  db.exec(`SELECT count(*) FROM ${q(schema)}.sqlite_master`);
}

function listTables(db: DB, from: Map<string, string>): TableInfo[] {
  const out: TableInfo[] = [];
  const schemas = db.selectArrays("PRAGMA database_list").map((r) => String(r[1])).filter((s) => s !== "temp");
  for (const s of schemas) {
    for (const [name, type] of db.selectArrays(`SELECT name, type FROM ${q(s)}.sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name`)) {
      const full = s === "main" ? String(name) : `${s}.${name}`;
      const columns = db.selectArrays(`PRAGMA ${q(s)}.table_info(${q(String(name))})`).map((c) => [String(c[1]), String(c[2] || "any")] as [string, string]);
      let rows = -1;
      try {
        rows = Number(db.selectValue(`SELECT count(*) FROM ${q(s)}.${q(String(name))}`));
      } catch {
        // A view over a missing table cannot be counted; it is still listed.
      }
      out.push({ name: full, columns, rows, from: from.get(full) ?? (type === "view" ? "view" : from.get(s) ?? "query") });
    }
  }
  return out;
}

/** Splits SQL into complete statements, the way the sqlite3 shell does. */
export function statements(sqlite: Pick<Sqlite, "capi">, sql: string): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = [];
  let start = 0;
  for (let i = sql.indexOf(";"); i >= 0; i = sql.indexOf(";", i + 1)) {
    const chunk = sql.slice(start, i + 1);
    if (sqlite.capi.sqlite3_complete(chunk)) {
      if (chunk.replace(/;/g, "").trim()) out.push({ text: chunk, at: start });
      start = i + 1;
    }
  }
  const rest = sql.slice(start);
  if (rest.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, "").trim()) out.push({ text: rest, at: start });
  return out;
}

const shown = (v: unknown): Cell => {
  if (v instanceof Uint8Array) return `x'${Array.from(v.subarray(0, 32), (b) => b.toString(16).padStart(2, "0")).join("")}${v.length > 32 ? "…" : ""}' (${bytesLabel(v.length)})`;
  return v as Cell;
};

const csvCell = (v: unknown) => {
  if (v === null || v === undefined) return "";
  const s = v instanceof Uint8Array ? Array.from(v, (b) => b.toString(16).padStart(2, "0")).join("") : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function runSql(input: Data, o: Opts, ctx: Ctx): Promise<Result> {
  const { bundle, parts } = await unpack(input);
  if (!bundle.query.trim()) return fail("The query is empty", { hint: "Write a query, for example SELECT * FROM one of the tables listed under Data." });
  const sqlite = await load();
  const db = new sqlite.oo1.DB(":memory:");
  const from = new Map<string, string>();
  const t0 = performance.now();
  try {
    const taken = new Set<string>(["main", "temp"]);
    let mainUsed = false;
    for (let i = 0; i < parts.length; i++) {
      const src = bundle.sources[i];
      const head = await parts[i].slice(0, 4096).text();
      const kind = kindOf(src.name, head);
      try {
        if (kind === "sqlite") {
          const bytes = new Uint8Array(await parts[i].arrayBuffer());
          const schema = mainUsed ? tableName(src.name, taken) : "main";
          attach(sqlite, db, schema, bytes);
          from.set(schema, src.name);
          mainUsed = true;
          continue;
        }
        const name = tableName(src.name, taken);
        const text = await parts[i].text();
        if (kind === "csv") await importCsv(db, name, text, ctx);
        else if (kind === "jsonl") importJsonl(db, name, text, ctx);
        else importJson(db, name, text, ctx);
        from.set(name, src.name);
      } catch (e) {
        if (e instanceof SourceError) return fail(`${src.name}: ${e.message}`);
        if (e instanceof sqlite.SQLite3Error) return fail(`${src.name}: ${e.message.replace(/^SQLITE_\w+: sqlite3 result code \d+: /, "")}`);
        throw e;
      }
      if (ctx.signal.aborted) return fail("Cancelled");
    }
    const importMs = performance.now() - t0;

    const t1 = performance.now();
    const exporting = o.export === "csv" || o.export === "json";
    let columns: string[] = [];
    let rows: unknown[][] = [];
    let total = 0;
    const before = db.changes(true);
    const list = statements(sqlite, bundle.query);
    for (const st of list) {
      const cols: string[] = [];
      const got: unknown[][] = [];
      let count = 0;
      try {
        db.exec({
          sql: st.text,
          rowMode: "array",
          columnNames: cols,
          callback: (row: unknown) => {
            if (exporting || count < SHOW) got.push(row as unknown[]);
            count++;
          },
        });
      } catch (e) {
        if (!(e instanceof sqlite.SQLite3Error)) throw e;
        const off = sqlite.capi.sqlite3_error_offset(db.pointer!);
        const msg = e.message.replace(/^SQLITE_\w+: sqlite3 result code \d+: /, "");
        if (off >= 0) {
          const chars = new TextDecoder().decode(new TextEncoder().encode(st.text).subarray(0, off)).length;
          const { line, column } = lineCol(bundle.query, st.at + chars);
          return fail(msg, { line, column, hint: list.length > 1 ? `In statement ${list.indexOf(st) + 1} of ${list.length}.` : undefined });
        }
        return fail(msg, { hint: list.length > 1 ? `In statement ${list.indexOf(st) + 1} of ${list.length}.` : undefined });
      }
      if (cols.length) {
        columns = cols;
        rows = got;
        total = count;
      }
    }
    const queryMs = performance.now() - t1;
    const changes = db.changes(true) - before;

    if (exporting) {
      if (o.export === "csv") {
        const out = [columns.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
        return ok(out, { filename: "result.csv" });
      }
      const out = stringifyJson(rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] instanceof Uint8Array ? Array.from(r[i] as Uint8Array, (b) => b.toString(16).padStart(2, "0")).join("") : r[i]]))), "  ");
      return ok(out, { lang: "json", filename: "result.json" });
    }

    const view: SqlView = { tables: listTables(db, from), columns, rows: rows.map((r) => r.map(shown)), total, statements: list.length, changes, importMs, queryMs };
    const notes: string[] = [];
    const warnings: string[] = [];
    if (total > SHOW) warnings.push(`Showing the first ${SHOW.toLocaleString()} of ${total.toLocaleString()} rows. Save exports all of them.`);
    if (!columns.length && list.length) notes.push(`${list.length} statement${list.length > 1 ? "s" : ""} ran; none returned rows.`);
    return ok("", {
      view,
      notes,
      warnings,
      stats: [
        ["Rows", total.toLocaleString()],
        ["Import", `${Math.round(importMs)} ms`],
        ["Query", `${queryMs < 10 ? queryMs.toFixed(1) : Math.round(queryMs)} ms`],
      ],
    });
  } finally {
    db.close();
  }
}

export const ops: Record<string, Op> = {
  run: { label: "Run SQL over files", in: "bytes", out: "view", cost: "run", run: (i, o, ctx) => runSql(i, o, ctx) },
};
