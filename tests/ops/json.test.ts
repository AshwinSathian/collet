import { describe, expect, it } from "vitest";
import { ops } from "../../src/ops/json";

const ctx = { signal: new AbortController().signal, progress() {} };
const fmt = (s: string, o = {}) => ops.format.run(s, { indent: "2", loose: true, ...o }, ctx);

describe("json.format", () => {
  it("keeps big integers and number text exact", async () => {
    const r = await fmt('{"id":12345678901234567890,"r":1.10,"z":-0}');
    expect(r.ok && r.out).toBe('{\n  "id": 12345678901234567890,\n  "r": 1.10,\n  "z": -0\n}');
  });
  it("reports line and column for a trailing comma in strict mode", async () => {
    const r = await fmt('{\n  "a": 1,\n}', { loose: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ line: 2, column: 9, message: "Trailing comma before “}”" });
  });
  it("strips comments and trailing commas in loose mode and says so", async () => {
    const r = await fmt('{"a":1, // x\n"b":[1,2,],}');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.out).toBe('{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}');
      expect(r.warnings?.[0]).toBe("Removed 1 comment and 2 trailing commas to make strict JSON.");
    }
  });
  it("names unquoted keys and single quotes", async () => {
    const a = await fmt("{a:1}");
    const b = await fmt("{\"a\":'x'}");
    expect(!a.ok && a.error.message).toBe("Keys must be in double quotes");
    expect(!b.ok && b.error.message).toBe("JSON strings use double quotes, not single quotes");
  });
  it("flags duplicate keys", async () => {
    const r = await fmt('{"a":1,\n"a":2}');
    expect(r.ok && r.warnings?.[0]).toContain("Key “a” appears twice");
  });
  it("sorts keys and minifies", async () => {
    const r = await ops.minify.run('{"b":1,"a":{"d":1,"c":2}}', { sort: true, loose: true }, ctx);
    expect(r.ok && r.out).toBe('{"a":{"c":2,"d":1},"b":1}');
  });
  it("handles a BOM, unicode and escapes unchanged", async () => {
    const r = await fmt('\uFEFF{"e":"😀\\u00e9\\n"}');
    expect(r.ok && r.out).toBe('{\n  "e": "😀\\u00e9\\n"\n}');
  });
  it("rejects trailing garbage and empty input", async () => {
    expect((await fmt("{} {}")).ok).toBe(false);
    const e = await fmt("   ");
    expect(!e.ok && e.error.message).toBe("The input is empty");
  });
  it("survives deep nesting up to the limit", async () => {
    const deep = "[".repeat(900) + "]".repeat(900);
    expect((await ops.minify.run(deep, {}, ctx)).ok).toBe(true);
    const tooDeep = "[".repeat(1200) + "]".repeat(1200);
    const r = await ops.minify.run(tooDeep, {}, ctx);
    expect(!r.ok && r.error.message).toBe("Nested deeper than 1000 levels");
  });
});

describe("toValue", () => {
  it("keeps a __proto__ key as data", async () => {
    const { parse, toValue } = await import("../../src/core/jsonast");
    const v = toValue(parse('{"__proto__":{"polluted":1},"a":2}').root) as Record<string, unknown>;
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype);
    expect((v as { polluted?: number }).polluted).toBeUndefined();
    expect(Object.keys(v)).toEqual(["__proto__", "a"]);
  });
});
