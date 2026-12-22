import { describe, expect, it } from "vitest";
import { JQ_LIMIT, ops, runJq } from "../../src/ops/jq";
import tool from "../../src/tools/jq";

const ctx = { signal: new AbortController().signal, progress() {} };
const jq = (input: string, filter: string, o = {}) => ops.run.run(input, { filter, raw: false, compact: false, slurp: false, sort: false, ...o }, ctx);

describe("jq.run", () => {
  it("refuses input over the limit with a way forward instead of aborting", async () => {
    const big = "[" + "1,".repeat(JQ_LIMIT / 2) + "1]";
    const r = await runJq(big, { filter: "." });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/jq here takes up to 16(\.0)? MB/);
  });

  it("runs the sample filter and keeps 64-bit ids", async () => {
    const r = await jq(tool.sample, tool.secondInput!.sample!);
    expect(r.ok && r.out).toContain(tool.check);
    expect(r.ok && r.out).not.toContain("Grace");
  });

  it("supports raw, compact, slurp and sort flags", async () => {
    expect(await jq('{"a":"x"}', ".a", { raw: true })).toMatchObject({ ok: true, out: "x" });
    expect(await jq('{"a":[1,2]}', ".a", { compact: true })).toMatchObject({ ok: true, out: "[1,2]" });
    expect(await jq('{"a":1}\n{"a":2}', "map(.a)", { slurp: true, compact: true })).toMatchObject({ ok: true, out: "[1,2]" });
    expect(await jq('{"b":1,"a":2}', ".", { sort: true, compact: true })).toMatchObject({ ok: true, out: '{"a":2,"b":1}' });
  });

  it("handles Unicode and @csv", async () => {
    const r = await jq('[["Zoë","😀"],["a,b","c"]]', ".[] | @csv", { raw: true });
    expect(r.ok && r.out).toBe('"Zoë","😀"\n"a,b","c"');
  });

  it("an empty filter means identity", async () => {
    expect(await jq("[1]", "", { compact: true })).toMatchObject({ ok: true, out: "[1]" });
  });

  it("reports filter syntax errors with the filter column, not an input line", async () => {
    const r = await jq('{"a":1}', ".a | .[0");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.message).toMatch(/^Filter error \(filter line 1, column 8\): syntax error/);
      expect(r.error.line).toBeUndefined();
    }
  });

  it("reports unknown functions", async () => {
    const r = await jq("1", "nosuchfn");
    expect(!r.ok && r.error.message).toMatch(/^Filter error.*nosuchfn\/0 is not defined/);
  });

  it("reports invalid JSON input with line and column", async () => {
    const r = await jq('{"a":1,\n"b"}', ".");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.message).toMatch(/^The input is not valid JSON/);
      expect(r.error.line).toBe(2);
    }
  });

  it("reports runtime errors and keeps output produced before them", async () => {
    const r = await jq('{"a":1}', ".a.b");
    expect(!r.ok && r.error.message).toBe('jq: Cannot index number with string ("b")');
    const partial = await jq("[1,2]", ".[] | if . == 2 then error(\"boom\") else . end");
    expect(partial.ok && partial.out).toBe("1");
    expect(partial.ok && partial.warnings?.[0]).toMatch(/Stopped early.*boom/);
  });

  it("says when there is no output, and refuses empty input", async () => {
    const r = await jq("[1]", "empty");
    expect(r.ok && r.notes).toContain("The filter produced no output.");
    const e = await jq("  ", ".");
    expect(!e.ok && e.error.message).toBe("The input is empty");
  });
});
