import { describe, expect, it } from "vitest";
import { applyPatch } from "diff";
import { ops, type PatchView, type TextDiffView } from "../../src/ops/diff";
import { detectors } from "../../src/detect/diff";

const ctx = { signal: new AbortController().signal, progress() {} };
const cmp = async (a: string, b: string, o = {}) => {
  const r = await ops.compare.run(a, { other: b, level: "word", ws: false, case: false, ...o }, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return { r, v: r.view as TextDiffView };
};

describe("diff.compare", () => {
  it("pairs changed lines and marks the changed words", async () => {
    const { v } = await cmp("a\nlisten 80;\nb\n", "a\nlisten 8080;\nb\n");
    expect(v.added).toBe(1);
    expect(v.removed).toBe(1);
    const chg = v.blocks.find((b) => b.kind === "change")!;
    expect(chg).toMatchObject({ aStart: 2, bStart: 2, rows: [[[["listen ", false], ["80", true], [";", false]], [["listen ", false], ["8080", true], [";", false]]]] });
  });

  it("marks characters in char mode and whole lines in line mode", async () => {
    const c = (await cmp("abc", "abd", { level: "char" })).v.blocks[0];
    expect(c).toMatchObject({ rows: [[[["ab", false], ["c", true]], [["ab", false], ["d", true]]]] });
    const l = (await cmp("abc", "abd", { level: "line" })).v.blocks[0];
    expect(l).toMatchObject({ rows: [[[["abc", true]], [["abd", true]]]] });
  });

  it("ignores whitespace and case when asked, but the patch keeps everything", async () => {
    const plain = await cmp("  Foo bar\n", "foo   bar  \n");
    expect(plain.v.added).toBe(1);
    const ign = await cmp("  Foo bar\n", "foo   bar  \n", { ws: true, case: true });
    expect(ign.v.added + ign.v.removed).toBe(0);
    expect(ign.v.patch).toContain("-  Foo bar");
    expect(ign.r.ok && ign.r.notes?.join(" ")).toMatch(/differ only in what the ignore options leave out/);
  });

  it("treats CRLF and LF as equal", async () => {
    const { v, r } = await cmp("a\r\nb\r\n", "a\nb\n");
    expect(v.added + v.removed).toBe(0);
    expect(r.ok && r.notes?.[0]).toMatch(/line endings/);
  });

  it("pairs an edited line with its match, not with an inserted line above it", async () => {
    const { v } = await cmp("a\nroot /var/www/html;\nz\n", "a\nlisten [::]:80;\nroot /var/www/site;\nz\n");
    const chg = v.blocks.find((b) => b.kind === "change");
    expect(chg && chg.kind === "change" && chg.rows.map(([d, a]) => [d?.map((x) => x[0]).join("") ?? null, a?.map((x) => x[0]).join("") ?? null])).toEqual([
      [null, "listen [::]:80;"],
      ["root /var/www/html;", "root /var/www/site;"],
    ]);
  });

  it("writes a unified patch that applies", async () => {
    const a = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n";
    const b = "one\n2\nthree\nfour\nfive\nsix\nseven\neight\nnine\n";
    const { v } = await cmp(a, b);
    expect(v.patch).toMatch(/^--- left\n\+\+\+ right\n@@ -1,8 \+1,9 @@/);
    expect(applyPatch(a, v.patch)).toBe(b);
  });

  it("handles Unicode and insertions at the edges", async () => {
    const { v } = await cmp("Zoë\n", "😀\nZoë\nend");
    expect(v.added).toBe(2);
    expect(v.blocks[0]).toMatchObject({ kind: "change", rows: [[null, [["😀", true]]]] });
  });

  it("refuses two empty sides", async () => {
    const r = await ops.compare.run("", { other: "" }, ctx);
    expect(!r.ok && r.error.message).toBe("Both sides are empty");
  });
});

describe("diff.patch", () => {
  const p = "diff --git a/x.txt b/x.txt\n--- a/x.txt\n+++ b/x.txt\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n@@ -10,2 +10,3 @@\n y\n z\n+zz\n";
  it("reads a git patch into blocks with line numbers and gaps", async () => {
    const r = await ops.patch.run(p, {}, ctx);
    expect(r.ok).toBe(true);
    const v = (r.ok && r.view) as PatchView;
    expect(v.files).toHaveLength(1);
    expect(v.files[0]).toMatchObject({ name: "x.txt", added: 2, removed: 1 });
    expect(v.files[0].blocks.map((b) => b.kind)).toEqual(["same", "change", "same", "gap", "same", "change"]);
    expect(v.files[0].blocks[4]).toMatchObject({ aStart: 10, bStart: 10 });
  });
  it("fails on text without hunks", async () => {
    const r = await ops.patch.run("--- a\n+++ b\n", {}, ctx);
    expect(r.ok).toBe(false);
  });
  it("is detected with a summary", () => {
    expect(detectors[0].test(p)).toEqual({ summary: "Unified diff, 1 file, +2 −1", certain: true });
    expect(detectors[0].test("--- a heading\nsome text")).toBeNull();
    expect(detectors[0].test("hello")).toBeNull();
  });
});
