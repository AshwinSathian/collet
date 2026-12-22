import { describe, expect, it } from "vitest";
import { groupNames, MAX_MATCHES, replace, test, type RegexView } from "../../src/ops/regex";

const run = async (text: string, o: Record<string, string>) => {
  const r = await test(text, o);
  if (!r.ok) throw new Error(r.error.message);
  return { view: r.view as RegexView, notes: r.notes ?? [], warnings: r.warnings ?? [] };
};
const err = async (o: Record<string, string>) => {
  const r = await test("x", o);
  return r.ok ? "" : r.error.message;
};
const SAMPLE = "Invoices: INV-2026-0042 due 2026-12-31, INV-2025-0917 paid 2025-11-03.";
const P = String.raw`INV-(?<year>\d{4})-(?<num>\d{4})`;

for (const flavor of ["js", "re2"]) {
  describe(`regex (${flavor})`, () => {
    it("finds every match with named groups and positions", async () => {
      const { view } = await run(SAMPLE, { pattern: P, flags: "g", flavor });
      expect(view.total).toBe(2);
      expect(view.matches[0]).toMatchObject({ start: 10, end: 23, text: "INV-2026-0042" });
      expect(view.matches[0].groups).toEqual([
        { n: 1, name: "year", start: 14, end: 18, text: "2026" },
        { n: 2, name: "num", start: 19, end: 23, text: "0042" },
      ]);
    });
    it("stops after the first match without g and says so", async () => {
      const { view, notes } = await run(SAMPLE, { pattern: P, flags: "", flavor });
      expect(view.matches).toHaveLength(1);
      expect(notes.join()).toContain("Without the g flag");
    });
    it("replaces with $<name> and $1", async () => {
      const { view } = await run(SAMPLE, { pattern: P, flags: "g", flavor, replacement: "$<num>/$<year>" });
      expect(view.replaced).toBe("Invoices: 0042/2026 due 2026-12-31, 0917/2025 paid 2025-11-03.");
      const r = await replace("a1b22", { pattern: String.raw`(\d+)`, flags: "g", flavor, replacement: "[$1]" });
      expect(r.ok && r.out).toBe("a[1]b[22]");
    });
    it("ignores case, handles empty matches and UTF-16 positions", async () => {
      expect((await run("Abc aBC", { pattern: "abc", flags: "gi", flavor })).view.total).toBe(2);
      const e = await run("ab", { pattern: "x*", flags: "g", flavor });
      expect(e.view.matches.map((m) => m.start)).toEqual([0, 1, 2]);
      const u = await run("😀 café", { pattern: "caf.", flags: "g", flavor });
      expect(u.view.matches[0]).toMatchObject({ start: 3, end: 7, text: "café" });
    });
    it("reports unmatched optional groups as null", async () => {
      const { view } = await run("a", { pattern: "(a)(b)?", flags: "", flavor });
      expect(view.matches[0].groups[1]).toMatchObject({ text: null, start: -1 });
    });
    it("caps the list at the limit and counts the rest", async () => {
      const { view, warnings } = await run("a".repeat(MAX_MATCHES + 5), { pattern: "a", flags: "g", flavor });
      expect(view.matches).toHaveLength(MAX_MATCHES);
      expect(view.total).toBe(MAX_MATCHES + 5);
      expect(warnings.join()).toContain(`first ${MAX_MATCHES}`);
    });
  });
}

describe("regex flavour differences and errors", () => {
  it("JavaScript supports lookbehind, backreferences and the v flag", async () => {
    expect((await run("price $42", { pattern: String.raw`(?<=\$)\d+`, flags: "g", flavor: "js" })).view.matches[0].text).toBe("42");
    expect((await run("abab", { pattern: String.raw`(ab)\1`, flags: "", flavor: "js" })).view.total).toBe(1);
    expect((await run("aé1", { pattern: String.raw`[\p{L}--[a-z]]`, flags: "gv", flavor: "js" })).view.matches[0].text).toBe("é");
  });
  it("RE2 rejects lookaround and backreferences with the reason", async () => {
    expect(await err({ pattern: String.raw`(?<=\$)\d+`, flavor: "re2" })).toContain("RE2 has no lookaround or backreferences");
    expect(await err({ pattern: String.raw`(a)\1`, flavor: "re2" })).toContain("RE2 has no lookaround or backreferences");
  });
  it("RE2 notes flags it does not have", async () => {
    const { warnings } = await run("a", { pattern: "a", flags: "gy", flavor: "re2" });
    expect(warnings).toContain("RE2 has no y flag; it was ignored.");
  });
  it("names bad patterns and flags", async () => {
    expect(await err({ pattern: "(", flavor: "js" })).toMatch(/^Unterminated group|^Missing/);
    expect(await err({ pattern: "a", flags: "gg", flavor: "js" })).toBe("The g flag is given twice");
    expect(await err({ pattern: "a", flags: "x", flavor: "js" })).toContain("“x” is not a regular expression flag");
    expect(await err({ pattern: "a", flags: "uv", flavor: "js" })).toContain("either u or v");
    expect(await err({ pattern: "", flavor: "js" })).toBe("Type a pattern");
    expect(await err({ pattern: "[a", flavor: "re2" })).toContain("Missing closing ]");
  });
  it("RE2 stays linear on a pattern that backtracks in JavaScript", async () => {
    const t = Date.now();
    const { view } = await run("a".repeat(5000) + "!", { pattern: "(a+)+$", flags: "", flavor: "re2" });
    expect(view.total).toBe(0);
    expect(Date.now() - t).toBeLessThan(2000);
  });
  it("reads group names from the source", () => {
    expect(groupNames(String.raw`(a)(?:b)(?<x>c)[(](?<=d)(?P<y>e)\(`)).toEqual([undefined, "x", "y"]);
  });
});
