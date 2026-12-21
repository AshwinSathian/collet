import { describe, expect, it } from "vitest";
import { decimal, ops, run, type DiffView } from "../../src/ops/json-diff";

const ctx = { signal: new AbortController().signal, progress() {} };
const diff = async (a: string, b: string) => {
  const r = await ops.diff.run(a, { other: b }, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r.view as DiffView;
};

/** Minimal RFC 6902 apply for add/remove/replace, to check patches round-trip. */
function apply(doc: unknown, patch: { op: string; path: string; value?: unknown }[]) {
  let root = structuredClone(doc);
  for (const p of patch) {
    const segs = p.path.split("/").slice(1).map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
    if (!segs.length) {
      root = p.value;
      continue;
    }
    const last = segs.pop()!;
    let t = root as Record<string, unknown> | unknown[];
    for (const s of segs) t = (t as Record<string, unknown>)[s] as Record<string, unknown>;
    if (Array.isArray(t)) {
      if (p.op === "add") t.splice(last === "-" ? t.length : Number(last), 0, p.value);
      else if (p.op === "remove") t.splice(Number(last), 1);
      else t[Number(last)] = p.value;
    } else if (p.op === "remove") delete t[last];
    else t[last] = p.value;
  }
  return root;
}

describe("json-diff", () => {
  it("ignores key order, whitespace and number spelling", async () => {
    const v = await diff('{"a":1.0,"b":[1,2],"c":"\\u00e9"}', '{\n  "c": "é",\n  "b": [1, 2],\n  "a": 1\n}');
    expect(v.changes).toEqual([]);
    expect(v.patch).toBe("[]");
  });

  it("lists adds, removes and replaces with paths and lines", async () => {
    const a = '{\n"name": "x",\n"tags": ["a","b","c"],\n"weird key": {"x/y": 1},\n"gone": true\n}';
    const b = '{\n"name": "y",\n"tags": ["a"],\n"weird key": {"x/y": 2},\n"new": null\n}';
    const v = await diff(a, b);
    expect(v.changes.map((c) => [c.op, c.pointer, c.path])).toEqual([
      ["replace", "/name", ".name"],
      ["remove", "/tags/2", ".tags[2]"],
      ["remove", "/tags/1", ".tags[1]"],
      ["replace", "/weird key/x~1y", '["weird key"]["x/y"]'],
      ["remove", "/gone", ".gone"],
      ["add", "/new", ".new"],
    ]);
    expect(v.changes[0]).toMatchObject({ from: '"x"', to: '"y"', lineA: 2, lineB: 2 });
    expect(v.counts).toEqual({ add: 1, remove: 3, replace: 2 });
    expect(apply(JSON.parse(a), JSON.parse(v.patch))).toEqual(JSON.parse(b));
  });

  it("compares big integers exactly and keeps them in the patch", async () => {
    const v = await diff('{"id":9007199254740993}', '{"id":9007199254740992}');
    expect(v.changes).toHaveLength(1);
    expect(v.patch).toContain('"value": 9007199254740992');
    expect((await diff('{"id":9007199254740993}', '{"id":9007199254740993}')).changes).toEqual([]);
  });

  it("replaces when the type changes, including at the root", async () => {
    const v = await diff('{"a":{"b":1}}', '{"a":[1]}');
    expect(v.changes).toEqual([{ op: "replace", pointer: "/a", path: ".a", from: '{"b":1}', to: "[1]", lineA: 1, lineB: 1 }]);
    const root = await diff("[1]", '"x"');
    expect(root.changes[0]).toMatchObject({ op: "replace", pointer: "", path: "." });
    expect(apply([1], JSON.parse(root.patch))).toBe("x");
  });

  it("patches array growth in order", async () => {
    const v = await diff("[1]", "[1,2,{\"z\":\"😀\"}]");
    expect(v.patch).toBe('[\n  { "op": "add", "path": "/1", "value": 2 },\n  { "op": "add", "path": "/2", "value": {"z":"😀"} }\n]');
  });

  it("reports which side has bad JSON", async () => {
    const r = await ops.diff.run('{"a":1}', { other: '{"a":}' }, ctx);
    expect(!r.ok && r.error.message).toMatch(/^Right, line 1, column 6: /);
    const e = await ops.diff.run(" ", { other: "{}" }, ctx);
    expect(!e.ok && e.error.message).toBe("Left is empty");
  });

  it("handles a large document quickly", async () => {
    const a = JSON.stringify(Array.from({ length: 50_000 }, (_, i) => ({ i, s: "x" })));
    const b = a.replace('"i":4999,', '"i":-1,');
    const t = performance.now();
    const v = await diff(a, b);
    expect(v.changes).toHaveLength(1);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe("numbers compare as exact decimals", () => {
  const changed = async (a: string, b: string) => {
    const r = await run(a, { other: b });
    if (!r.ok) throw new Error(r.error.message);
    return (r.out as string).trim() !== "[]";
  };
  it("sees differences a double would hide", async () => {
    expect(await changed('{"p":1.00000000000000001}', '{"p":1}')).toBe(true);
    expect(await changed('{"p":0.1}', '{"p":0.10000000000000000001}')).toBe(true);
    expect(await changed('{"p":1e400}', '{"p":1e500}')).toBe(true);
  });
  it("treats equal values written differently as equal", async () => {
    expect(await changed('{"p":100000000000000000000}', '{"p":1e20}')).toBe(false);
    expect(await changed('{"p":1.50}', '{"p":15e-1}')).toBe(false);
    expect(await changed('{"p":-0}', '{"p":0}')).toBe(false);
  });
  it("decimal() normalises", () => {
    expect(decimal("150")).toBe(decimal("1.50e2"));
    expect(decimal("0.000")).toBe("0");
  });
});
