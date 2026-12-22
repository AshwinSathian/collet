import { describe, expect, it } from "vitest";
import { jqPath, jsonPath, ops, pathOf, valueText, type JsonIndex } from "../../src/ops/json-viewer";
import { detectors } from "../../src/detect/json";

const ctx = { signal: new AbortController().signal, progress() {} };
const index = async (s: string | Blob) => {
  const r = await ops.index.run(s, {}, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r.view as JsonIndex;
};
const children = (ix: JsonIndex, i: number) => {
  const out: number[] = [];
  for (let c = i + 1; c < ix.end[i]; c = ix.end[c]) out.push(c);
  return out;
};

describe("json-viewer.index", () => {
  it("flattens a document in order with parents, positions and depths", async () => {
    const ix = await index('{"a":[1,{"b":null}],"c d":"Zoë 😀"}');
    expect(ix.n).toBe(6);
    expect(Array.from(ix.type)).toEqual([0, 1, 3, 0, 4, 2]);
    expect(Array.from(ix.parent)).toEqual([-1, 0, 1, 1, 3, 0]);
    expect(Array.from(ix.depth)).toEqual([0, 1, 2, 2, 3, 1]);
    expect(Array.from(ix.end)).toEqual([6, 5, 3, 5, 5, 6]);
    expect(children(ix, 0)).toEqual([1, 5]);
    expect(children(ix, 1)).toEqual([2, 3]);
    expect(Array.from(ix.count)).toEqual([2, 2, 0, 1, 0, 0]);
    expect(ix.text.slice(ix.vStart[5], ix.vStart[5] + ix.vLen[5])).toBe('"Zoë 😀"');
  });

  it("gives jq and JSONPath paths", async () => {
    const ix = await index('{"a":[1,{"b":null}],"c d":{"it\'s":[true]}}');
    expect(jqPath(pathOf(ix, 4))).toBe(".a[1].b");
    expect(jsonPath(pathOf(ix, 4))).toBe("$.a[1].b");
    const deep = ix.n - 1;
    expect(jqPath(pathOf(ix, deep))).toBe('.["c d"]["it\'s"][0]');
    expect(jsonPath(pathOf(ix, deep))).toBe("$['c d']['it\\'s'][0]");
    expect(jqPath(pathOf(ix, 0))).toBe(".");
    expect(jsonPath([])).toBe("$");
    const arr = await index("[[1]]");
    expect(jqPath(pathOf(arr, 2))).toBe(".[0][0]");
  });

  it("rebuilds the JSON of any subtree, keeping number text", async () => {
    const ix = await index('{"id":9007199254740993,"r":1.10,"list":[],"o":{"x":"\\u00e9"}}');
    expect(valueText(ix, 0)).toBe('{\n  "id": 9007199254740993,\n  "r": 1.10,\n  "list": [],\n  "o": {\n    "x": "\\u00e9"\n  }\n}');
    expect(valueText(ix, 1)).toBe("9007199254740993");
  });

  it("accepts a Blob and comments, and notes duplicates", async () => {
    const r = await ops.index.run(new Blob(['// c\n{"a":1,\n"a":2,}']), {}, ctx);
    expect(r.ok && r.notes).toEqual(["Comments and trailing commas were skipped."]);
    expect(r.ok && r.warnings).toEqual(["1 duplicate key, first “a” on line 3. Each is shown; JSON.parse would keep only the last."]);
  });

  it("reports parse errors with line and column, and empty input", async () => {
    const r = await ops.index.run('{\n  "a": tru\n}', {}, ctx);
    expect(!r.ok && r.error).toMatchObject({ line: 2 });
    const e = await ops.index.run("", {}, ctx);
    expect(!e.ok && e.error.message).toBe("The input is empty");
  });

  it("indexes a few hundred thousand nodes quickly", async () => {
    const big = JSON.stringify(Array.from({ length: 100_000 }, (_, i) => ({ i, name: `n${i}`, tags: ["a", "b"] })));
    const t = performance.now();
    const ix = await index(big);
    expect(ix.n).toBe(1 + 100_000 * 6);
    expect(ix.count[0]).toBe(100_000);
    expect(performance.now() - t).toBeLessThan(4000);
  });
});

describe("json detector", () => {
  const d = detectors[0];
  it("is certain for strict JSON objects and arrays", () => {
    expect(d.test('{"a":1,"b":2}')).toEqual({ summary: "JSON object with 2 keys", certain: true });
    expect(d.test("[1]")).toEqual({ summary: "JSON array of 1 item", certain: true });
  });
  it("detects nothing for JSONC, scalars, prose or broken JSON", () => {
    expect(d.test('{"a":1,}')).toBeNull();
    expect(d.test("42")).toBeNull();
    expect(d.test("[link](http://x)")).toBeNull();
    expect(d.test("{not json")).toBeNull();
  });
});
