import { describe, expect, it } from "vitest";
import init from "@sqlite.org/sqlite-wasm";
import { ops, pack, statements, tableName, type SqlView } from "../../src/ops/sql";

const ctx = { signal: new AbortController().signal, progress() {} };
const src = (name: string, text: string | Uint8Array) => ({ name, data: new Blob([text as BlobPart]) });
const sql = (query: string, sources: { name: string; data: Blob }[], o = {}) => ops.run.run(pack(query, sources), o, ctx);
const view = async (query: string, sources: { name: string; data: Blob }[]) => {
  const r = await sql(query, sources);
  if (!r.ok) throw new Error(r.error.message);
  return r.view as SqlView;
};

const ORDERS = "id,customer,total,placed\n1,Ada,120.50,2024-01-03\n2,Grace,18,2024-01-04\n3,Ada,64.25,\n";

describe("sql.run", () => {
  it("imports CSV with column types and queries it", async () => {
    const v = await view("SELECT customer, sum(total) AS spent FROM orders GROUP BY customer ORDER BY spent DESC", [src("orders.csv", ORDERS)]);
    expect(v.columns).toEqual(["customer", "spent"]);
    expect(v.rows).toEqual([["Ada", 184.75], ["Grace", 18]]);
    expect(v.tables).toEqual([{ name: "orders", columns: [["id", "INTEGER"], ["customer", "TEXT"], ["total", "REAL"], ["placed", "TEXT"]], rows: 3, from: "orders.csv" }]);
  });

  it("stores empty CSV cells as NULL", async () => {
    const v = await view("SELECT count(*) FROM orders WHERE placed IS NULL", [src("orders.csv", ORDERS)]);
    expect(v.rows).toEqual([[1]]);
  });

  it("imports JSON arrays with nested values as JSON text, keeping big integers", async () => {
    const json = '[{"id":9007199254740993,"name":"Zoë 😀","tags":["a","b"],"ok":true},{"id":2,"extra":null}]';
    const v = await view("SELECT id, name, json_extract(tags, '$[1]') AS t, ok, extra FROM people ORDER BY id", [src("people.json", json)]);
    expect(v.columns).toEqual(["id", "name", "t", "ok", "extra"]);
    expect(v.rows).toEqual([[2, null, null, null, null], [9007199254740993n, "Zoë 😀", "b", 1, null]]);
  });

  it("imports JSONL and pasted text, naming tables after the source", async () => {
    const v = await view("SELECT a FROM events UNION ALL SELECT value FROM data", [src("events.jsonl", '{"a":1}\n{"a":2}\n'), src("data", "[3]")]);
    expect(v.rows).toEqual([[1], [2], [3]]);
  });

  it("opens a SQLite file as main and a second one as an attached schema", async () => {
    const s = await init();
    const db = new s.oo1.DB(":memory:");
    db.exec("CREATE TABLE t(x); INSERT INTO t VALUES (1),(2); CREATE VIEW v AS SELECT x*10 AS y FROM t;");
    const bytes = s.capi.sqlite3_js_db_export(db);
    db.close();
    const v = await view("SELECT sum(y) FROM v; ", [src("app.db", bytes), src("other.sqlite", bytes)]);
    expect(v.rows).toEqual([[30]]);
    expect(v.tables.map((t) => t.name)).toEqual(["t", "v", "other.t", "other.v"]);
    const w = await view("SELECT count(*) FROM other.t", [src("app.db", bytes), src("other.sqlite", bytes)]);
    expect(w.rows).toEqual([[2]]);
  });

  it("runs several statements and shows the last result", async () => {
    const v = await view("CREATE TABLE n(x); INSERT INTO n VALUES (1),(2),(3); -- comment; with semicolon\nSELECT 'a;b' AS s, count(*) FROM n;", []);
    expect(v.statements).toBe(3);
    expect(v.rows).toEqual([["a;b", 3]]);
    expect(v.changes).toBe(3);
  });

  it("shows the first 1000 rows and exports all of them", async () => {
    const q = "WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM c WHERE i < 2500) SELECT i, 'r,' || i AS s FROM c";
    const v = await view(q, []);
    expect(v.total).toBe(2500);
    expect(v.rows).toHaveLength(1000);
    const csv = await sql(q, [], { export: "csv" });
    expect(csv.ok && (csv.out as string).split("\n")).toHaveLength(2501);
    expect(csv.ok && (csv.out as string).split("\n")[1]).toBe('1,"r,1"');
    const json = await sql("SELECT 9007199254740993 AS big, x'00ff' AS b", [], { export: "json" });
    expect(json.ok && json.out).toBe('[\n  {\n    "big": 9007199254740993,\n    "b": "00ff"\n  }\n]');
  });

  it("reports SQL errors with the position in the query", async () => {
    const r = await sql("SELECT 1;\nSELECT nope FROM orders", [src("orders.csv", ORDERS)]);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.message).toBe("no such column: nope");
      expect(r.error).toMatchObject({ line: 2, column: 8, hint: "In statement 2 of 2." });
    }
    const missing = await sql("SELECT * FROM missing", []);
    expect(!missing.ok && missing.error.message).toBe("no such table: missing");
  });

  it("names the source that failed to import", async () => {
    const r = await sql("SELECT 1", [src("bad.json", '{"a":}')]);
    expect(!r.ok && r.error.message).toBe("bad.json: line 1, column 6: Expected a value but found “}”");
    const q = await sql("SELECT 1", [src("q.csv", 'a,b\n"x,1')]);
    expect(!q.ok && q.error.message).toMatch(/^q\.csv: Quoted field unterminated/);
  });

  it("refuses an empty query", async () => {
    const r = await sql("  ", []);
    expect(!r.ok && r.error.message).toBe("The query is empty");
  });
});

describe("helpers", () => {
  it("makes table names from file names", () => {
    const taken = new Set<string>();
    expect(tableName("Sales 2024 (Q1).csv", taken)).toBe("Sales_2024_Q1");
    expect(tableName("2024.csv", taken)).toBe("t_2024");
    expect(tableName("sales 2024 (q1).json", taken)).toBe("sales_2024_q1_2");
    expect(tableName("ünï.csv", taken)).toBe("n");
  });

  it("splits statements like the shell", async () => {
    const s = await init();
    expect(statements(s, "select 1; select ';'; create trigger t after insert on x begin select 1; end; select 2").map((x) => x.text.trim())).toEqual([
      "select 1;",
      "select ';';",
      "create trigger t after insert on x begin select 1; end;",
      "select 2",
    ]);
  });
});
