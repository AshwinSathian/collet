import { describe, expect, it } from "vitest";
import { inspect, ops, ROW_LIMIT, type UnicodeView } from "../../src/ops/unicode";
import { detectors } from "../../src/detect/unicode";

const ctx = { signal: new AbortController().signal, progress() {} };
const kinds = (v: UnicodeView) => v.warnings.map((w) => w.kind);

describe("unicode.inspect", () => {
  it("lists code points with UTF-8 and UTF-16 for emoji and combining marks", () => {
    const v = inspect("e\u0301😀");
    expect(v.points.map((p) => [p.cp, p.utf8, p.utf16])).toEqual([
      [0x65, "65", "0065"],
      [0x301, "CC 81", "0301"],
      [0x1f600, "F0 9F 98 80", "D83D DE00"],
    ]);
    expect(v.points[0].name).toBe("LATIN SMALL LETTER E");
    expect(v.points[1]).toMatchObject({ cat: "Mark, nonspacing", show: "◌\u0301", script: "Inherited" });
    expect(v.points[2].cat).toBe("Symbol, other");
    expect(v.counts[0]).toEqual(["Code points", "3"]);
    expect(v.counts[1][1]).toBe("2");
    expect(v.counts[3]).toEqual(["UTF-8 bytes", "7"]);
  });
  it("gives the four normal forms and warns when the text is not NFC", () => {
    const v = inspect("e\u0301 ﬁ");
    expect(v.forms.map((f) => [f.form, f.same, f.points])).toEqual([["NFC", false, 3], ["NFD", true, 4], ["NFKC", false, 4], ["NFKD", false, 5]]);
    expect(kinds(v)).toContain("norm");
  });
  it("flags invisible characters, the BOM and soft hyphens with positions", () => {
    const v = inspect("\uFEFFad\u00ADmin\u200B\nx");
    const w = v.warnings.find((x) => x.kind === "invisible")!;
    expect(w.text).toContain("1 × U+FEFF ZERO WIDTH NO-BREAK SPACE (byte order mark) at 1:1");
    expect(w.text).toContain("U+00AD SOFT HYPHEN at 1:4");
    expect(w.text).toContain("U+200B ZERO WIDTH SPACE at 1:8");
    expect(w.at).toBe(0);
    expect(v.points.find((p) => p.cp === 0x200b)?.show).toBe("[ZWSP]");
  });
  it("flags bidi controls and a line that leaves one open (Trojan Source)", () => {
    const v = inspect('if (role != "user\u202E \u2066// admin\u2069 \u2066") {');
    expect(kinds(v).filter((k) => k === "bidi")).toHaveLength(2);
    expect(v.warnings.map((w) => w.text).join(" ")).toContain("CVE-2021-42574");
  });
  it("finds words that mix Latin with Cyrillic, and all-Cyrillic look-alikes", () => {
    const v = inspect("p\u0430ypal and \u0441\u043e\u0441\u043e");
    const texts = v.warnings.filter((w) => w.kind === "mixed").map((w) => w.text);
    expect(texts[0]).toBe("“pаypal” mixes Latin with Cyrillic letters: а (U+0430 CYRILLIC SMALL LETTER A) looks like a.");
    expect(texts[1]).toBe("“сосо” is written in Cyrillic letters but reads as the Latin “coco”.");
    expect(inspect("Привет мир").warnings).toEqual([]);
  });
  it("reveals text hidden in tag characters", () => {
    const hidden = [..."hi"].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("");
    const v = inspect(`ok${hidden}`);
    expect(v.warnings.map((w) => w.text)).toContain("The tag characters spell out hidden text: “hi”.");
  });
  it("notes lone surrogates, control characters, odd spaces and mixed line endings", () => {
    const v = inspect("a\uD800b\u0007c\u00A0d\r\ne\nf");
    expect(kinds(v)).toEqual(expect.arrayContaining(["lone", "control", "space", "lines"]));
    expect(v.points.find((p) => p.cp === 0xd800)?.utf8).toBe("none (lone surrogate)");
    expect(v.points.find((p) => p.cp === 7)?.show).toBe("␇");
  });
  it("caps the table but still finds warnings past the cap", () => {
    const v = inspect("x".repeat(ROW_LIMIT + 10) + "\u200B");
    expect(v.points).toHaveLength(ROW_LIMIT);
    expect(v.truncated).toBe(11);
    expect(kinds(v)).toContain("invisible");
  });
  it("runs as an op with a structured-cloneable view, and refuses empty input", async () => {
    const r = await ops.inspect.run("abc", {}, ctx);
    expect(r.ok && structuredClone(r.view)).toBeTruthy();
    expect((await ops.inspect.run("", {}, ctx)).ok).toBe(false);
  });
});

describe("unicode detector", () => {
  const t = (s: string) => detectors[0].test(s);
  it("speaks up only for hidden characters, never certain", () => {
    expect(t("user\u200Bname")).toEqual({ summary: "Text with 1 invisible character", certain: false });
    expect(t("a\u202Eb\u2066c")).toEqual({ summary: "Text with 2 bidirectional controls", certain: false });
    expect(t("plain text, café, 😀")).toBeNull();
  });
});

describe("stripHidden", () => {
  it("removes hidden characters but keeps emoji joiners, flag tags and ZWNJ inside words", async () => {
    const { stripHidden } = await import("../../src/ops/unicode");
    expect(stripHidden("us\u200Ber\u202Ename\uFEFF")).toBe("username");
    expect(stripHidden("👩\u200D💻 a\u200Db")).toBe("👩\u200D💻 ab");
    const england = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
    expect(stripHidden(england)).toBe(england);
    expect(stripHidden("ok\u{E0068}\u{E0069}")).toBe("ok");
    expect(stripHidden("می\u200Cخواهم x\u200C")).toBe("می\u200Cخواهم x");
  });
  it("handles a large flagged input with bounded output", () => {
    const v = inspect("\u200B".repeat(200_000));
    expect(v.warnings[0].text).toContain("200000 × U+200B");
  });
});
