import { describe, expect, it } from "vitest";
import { convert, relative, unitFor } from "../../src/ops/time";
import { detectors } from "../../src/detect/time";

const NOW = Date.UTC(2026, 11, 20);
const run = async (s: string, o = {}) => {
  const r = await convert(s, { zones: "America/New_York, Europe/London", ...o }, NOW);
  if (!r.ok) throw new Error(r.error.message);
  return r;
};
const out = async (s: string, o = {}) => (await run(s, o)).out as string;

describe("time: epoch numbers", () => {
  it("chooses the unit by digit count", async () => {
    expect(await out("1766400000")).toContain("ISO 8601 (UTC)   2025-12-22T10:40:00Z");
    expect(await out("1766400000123")).toContain("2025-12-22T10:40:00.123Z");
    expect(await out("1766400000123456")).toContain("2025-12-22T10:40:00.123456Z");
    expect(await out("1766400000123456789")).toContain("2025-12-22T10:40:00.123456789Z");
    expect(unitFor(10).unit).toBe("s");
    expect(unitFor(13).unit).toBe("ms");
  });
  it("says when the digit count is ambiguous and lets Unit override", async () => {
    const r = await run("17664000001");
    expect(r.ok && r.warnings?.[0]).toContain("11 digits: read as seconds");
    expect(await out("17664000001", { unit: "ms" })).toContain("1970-07-24T10:40:00.001Z");
  });
  it("keeps fractions, negatives and every form", async () => {
    const o = await out("1766400000.5");
    expect(o).toContain("Unix seconds     1766400000.5");
    expect(o).toContain("Unix ms          1766400000500");
    expect(o).toContain("RFC 2822         Mon, 22 Dec 2025 10:40:00 +0000");
    expect(await out("-1")).toContain("1969-12-31T23:59:59Z");
    expect(await out("0")).toContain("Thu 1970-01-01 00:00:00");
  });
  it("rejects numbers out of range", async () => {
    const r = await convert("9".repeat(30), {}, NOW);
    expect(!r.ok && r.error.message).toContain("outside the range");
  });
});

describe("time: ISO 8601 and RFC 2822", () => {
  it("parses ISO with Z, offsets and bracketed zones", async () => {
    expect(await out("2026-12-22T10:00:00+05:30")).toContain("2026-12-22T04:30:00Z");
    expect(await out("2026-11-01T01:30-05:00[America/New_York]")).toContain("2026-11-01T06:30:00Z");
    expect(await out("2026-11-01 01:30:00Z")).toContain("2026-11-01T01:30:00Z");
  });
  it("reads a date without an offset as UTC and says so", async () => {
    const r = await run("2026-12-22");
    expect(r.ok && r.out).toContain("2026-12-22T00:00:00Z");
    expect(r.ok && r.notes?.[0]).toContain("No offset given: read as UTC");
  });
  it("parses RFC 2822 with numeric and named zones", async () => {
    expect(await out("Tue, 22 Dec 2026 10:00:00 +0530")).toContain("2026-12-22T04:30:00Z");
    expect(await out("Sun, 06 Nov 1994 08:49:37 GMT")).toContain("1994-11-06T08:49:37Z");
    expect(await out("22 Dec 26 10:00 EST")).toContain("2026-12-22T15:00:00Z");
  });
  it("fails on impossible dates and on text", async () => {
    const a = await convert("2026-02-30", {}, NOW);
    expect(!a.ok && a.error.message).toBe("That date or time does not exist, or a part of it is out of range");
    const b = await convert("next tuesday", {}, NOW);
    expect(!b.ok && b.error.message).toBe("Not a timestamp, ISO 8601 or RFC 2822 date");
    const c = await convert("Tue, 22 Foo 2026 10:00:00 +0000", {}, NOW);
    expect(!c.ok && c.error.message).toContain("not a month name");
  });
});

describe("time: zones and daylight saving", () => {
  it("shows now for empty input", async () => {
    const o = await out("");
    expect(o.startsWith("Now")).toBe(true);
    expect(o).toContain("2026-12-20T00:00:00Z");
  });
  it("finds America/New_York changes on 2026-03-08 and 2026-11-01", async () => {
    const winter = await out("2026-01-15T12:00:00Z");
    expect(winter).toContain("America/New_York");
    expect(winter).toContain("Thu 2026-01-15 07:00:00 EST");
    expect(winter).toContain("next change Sun 2026-03-08 02:00 → 03:00 (+1 h)");
    const summer = await out("2026-07-01T12:00:00Z");
    expect(summer).toContain("next change Sun 2026-11-01 02:00 → 01:00 (−1 h)");
  });
  it("finds Europe/London changes on 2026-03-29 and 2026-10-25", async () => {
    expect(await out("2026-01-15T12:00:00Z")).toContain("next change Sun 2026-03-29 01:00 → 02:00 (+1 h)");
    expect(await out("2026-07-01T12:00:00Z")).toContain("next change Sun 2026-10-25 02:00 → 01:00 (−1 h)");
  });
  it("handles half-hour changes and zones without DST", async () => {
    const o = await out("2026-01-15T12:00:00Z", { zones: "Australia/Lord_Howe, Asia/Kolkata" });
    expect(o).toContain("02:00 → 01:30 (−30 min)");
    expect(o).toMatch(/Asia\/Kolkata\s+Thu 2026-01-15 17:30:00\s+\+05:30\n  no daylight-saving changes ahead/);
  });
  it("names unknown zones and suggests a close one", async () => {
    const r = await run("0", { zones: "London, Mars/Olympus" });
    expect(r.ok && r.warnings).toEqual([
      "“London” is not a time zone this browser knows. Did you mean Europe/London?",
      "“Mars/Olympus” is not a time zone this browser knows. Zone names look like Europe/London or America/New_York.",
    ]);
  });
  it("says relative time in words", () => {
    expect(relative(0, 3 * 86400_000)).toBe("in 3 days");
    expect(relative(7200_000, 0)).toBe("2 hours ago");
  });
});

describe("time detector", () => {
  const d = (s: string) => detectors[0].test(s);
  it("offers 10 and 13 digit numbers in 1990–2100, never certain", () => {
    expect(d("1766400000")).toEqual({ summary: "Unix time in seconds, 2025-12-22 10:40 UTC", certain: false });
    expect(d("1766400000000")?.summary).toContain("milliseconds");
    expect(d("0123456789")).toBeNull();
    expect(d("9999999999")).toBeNull();
    expect(d("12345")).toBeNull();
  });
});
