import { describe as group, expect, it } from "vitest";
import { contrast, describe, forms, mapToSrgb, NAMED, parseColour } from "../../src/ops/color";
import { detectors } from "../../src/detect/color";

const out = (s: string, bg = "") => {
  const r = describe(s, bg);
  if (!r.ok) throw new Error(r.error.message);
  return r.out as string;
};
const line = (s: string, key: string) => out(s).split("\n").find((l) => l.startsWith(key + " "))!.slice(12);

group("color parsing", () => {
  it("reads every syntax to the same colour", () => {
    for (const s of ["#663399", "#639", "rebeccapurple", "rgb(102 51 153)", "rgb(102, 51, 153)", "rgba(102,51,153,1)", "rgb(40% 20% 60%)", "hsl(270 50% 40%)", "hsl(270deg, 50%, 40%)", "hsl(0.75turn 50% 40%)", "hwb(270 20% 40%)", "color(srgb 0.4 0.2 0.6)"]) {
      expect(line(s, "hex"), s).toBe("#663399");
    }
  });
  it("handles alpha in every place it can be written", () => {
    expect(line("#ff000080", "rgb")).toBe("rgb(255 0 0 / 0.502)");
    expect(line("rgb(255 0 0 / 50%)", "hex")).toBe("#ff000080");
    expect(line("hsla(0, 100%, 50%, .25)", "hex")).toBe("#ff000040");
    expect(line("transparent", "hex")).toBe("#00000000");
  });
  it("names the problem in bad input", () => {
    const e = (s: string) => {
      const r = describe(s, "");
      return r.ok ? "" : r.error.message;
    };
    expect(e("rgb(1,2)")).toBe("rgb() needs 3 values before the alpha, found 2");
    expect(e("#12345")).toBe("A hex colour has 3, 4, 6 or 8 hex digits after #");
    expect(e("rgb(1 2 x)")).toBe("“x” is not a number in rgb()");
    expect(e("blurple")).toBe("“blurple” is not a colour this tool reads");
    expect(e("rgb(calc(1) 2 3)")).toContain("calc()");
    expect(e("color(rec2020 1 0 0)")).toContain("not supported here");
    expect(e("")).toContain("Type a colour");
  });
  it("has the 148 CSS named colours", () => {
    expect(Object.keys(NAMED)).toHaveLength(148);
    expect(NAMED.rebeccapurple).toBe("663399");
  });
});

group("color conversions (CSS Color 4 reference values)", () => {
  it("converts sRGB red to every space", () => {
    const o = out("red");
    expect(o).toContain("lab         lab(54.29% 80.8 69.89)");
    expect(o).toContain("lch         lch(54.29% 106.84 40.86)");
    expect(o).toContain("oklab       oklab(62.8% 0.2249 0.1258)");
    expect(o).toContain("oklch       oklch(62.8% 0.2577 29.23)");
    expect(o).toContain("display-p3  color(display-p3 0.9175 0.2003 0.1386)");
    expect(o).toContain("name        red");
  });
  it("round-trips through lab, lch, oklab and oklch", () => {
    for (const s of ["lab(32.39% 38.42 -47.69)", "lch(32.39% 61.24 308.86)", "oklab(44.03% 0.0882 -0.1339)", "oklch(44.03% 0.1603 303.37)", "color(display-p3 0.3737 0.2103 0.5791)"]) {
      expect(line(s, "hex"), s).toBe("#663399");
    }
  });
  it("gray has no hue and white is L 100%", () => {
    expect(line("#777", "hsl")).toBe("hsl(0 0% 46.7%)");
    expect(line("white", "oklch")).toBe("oklch(100% 0 0)");
  });
  it("gamut-maps colours outside sRGB and says so", () => {
    const r = describe("color(display-p3 1 0 0)", "");
    expect(r.ok && r.warnings?.[0]).toContain("Outside sRGB but inside Display P3");
    expect(r.ok && r.out).toContain("oklch(64.86% 0.2995 28.96)");
    const f = forms(parseColour("oklch(70% 0.4 145)"));
    expect(f.inGamut).toBe(false);
    expect(f.srgb.every((c) => c >= 0 && c <= 1)).toBe(true);
    expect(mapToSrgb([1.2, 0.1, 30])).toEqual([1, 1, 1]);
  });
});

group("color contrast (WCAG 2)", () => {
  it("computes known ratios", () => {
    expect(contrast([0, 0, 0], [1, 1, 1])).toBeCloseTo(21, 5);
    expect(out("#777", "#fff")).toContain("Ratio         4.47 : 1");
    expect(out("#767676", "#fff")).toContain("Ratio         4.54 : 1");
  });
  it("reports pass and fail per level and the nearest passing lightness", () => {
    const o = out("#777", "#fff");
    expect(o).toContain("Normal text   AA fail (needs 4.5), AAA fail (needs 7)");
    expect(o).toContain("Large text    AA pass (needs 3), AAA fail (needs 4.5)");
    expect(o).toContain("Nearest AA    #767676");
    expect(o).toMatch(/Nearest AAA   #595959 .* 7\.00 : 1/);
  });
  it("finds a darker shade of the sample on white", () => {
    expect(out("oklch(70% 0.25 145)", "#ffffff")).toContain("Nearest AA    #008a00");
  });
  it("blends translucent colours and reports a bad background", () => {
    const r = describe("rgb(0 0 0 / 50%)", "#ffffff");
    expect(r.ok && r.notes?.[0]).toContain("blended over the background");
    const b = describe("#000", "nope");
    expect(!b.ok && b.error.message).toBe("Background: “nope” is not a colour this tool reads");
  });
  it("says when no lightness can pass", () => {
    expect(out("#808080", "#7f7f7f")).toContain("Nearest AAA   none");
  });
});

group("color detector", () => {
  const d = (s: string) => detectors[0].test(s);
  it("is certain for functions, not for hex", () => {
    expect(d("oklch(70% 0.25 145)")).toMatchObject({ certain: true, summary: "CSS colour, #00c30b" });
    expect(d("#0a6464")).toMatchObject({ certain: false, summary: "Hex colour #0a6464" });
    expect(d("rgb(1 2)")).toBeNull();
    expect(d("#cafe")).toBeNull();
    expect(d("hello")).toBeNull();
  });
});
