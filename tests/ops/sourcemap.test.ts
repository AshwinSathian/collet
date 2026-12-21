import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ops, parseTrace, resolve } from "../../src/ops/sourcemap";

const dir = join(import.meta.dirname, "../fixtures/sourcemap");
const read = (f: string) => readFileSync(join(dir, f), "utf8");
const map = { name: "index-4f2a9c.js.map", text: read("index-4f2a9c.js.map") };
const ctx = { signal: new AbortController().signal, progress() {} };

describe("parseTrace", () => {
  it("reads Chrome frames, with and without a function name, and built-ins", () => {
    const { frames, other } = parseTrace(read("chrome.txt"));
    expect(other).toEqual(["RangeError: Negative quantity for Cups"]);
    expect(frames).toHaveLength(7);
    expect(frames[0]).toMatchObject({ fn: "n", file: "index-4f2a9c.js", line: 1, column: 51 });
    expect(frames[1]).toMatchObject({ fn: "", url: "https://shop.example/assets/index-4f2a9c.js", column: 161 });
    expect(frames[2]).toMatchObject({ fn: "Array.reduce", line: 0 });
  });
  it("reads Firefox and Safari frames", () => {
    const { frames } = parseTrace(read("firefox.txt") + "\nglobal code@https://a.example/x.js?v=2:3:4\n");
    expect(frames).toHaveLength(7);
    expect(frames[1]).toMatchObject({ fn: "c/<", column: 161 });
    expect(frames[6]).toMatchObject({ fn: "global code", file: "x.js", line: 3, column: 4 });
  });
  it("reads Node paths, async and constructor frames", () => {
    const { frames } = parseTrace("    at async Foo.bar (/srv/app/dist/main.js:10:5)\n    at new Thing (C:\\app\\out.js:2:3)");
    expect(frames[0]).toMatchObject({ fn: "Foo.bar", file: "main.js", line: 10, column: 5 });
    expect(frames[1]).toMatchObject({ fn: "new Thing", file: "out.js" });
  });
});

describe("resolve", () => {
  it("maps a real esbuild bundle back to the TypeScript source", async () => {
    const r = await resolve(read("chrome.txt"), [map]);
    const [throwAt, arrow, builtin, cart] = r.frames;
    expect(throwAt).toMatchObject({ ok: true, source: "src/cart.ts", line: 8, column: 27 });
    expect(throwAt.excerpt?.find(([n]) => n === 8)?.[1]).toContain("throw new RangeError");
    expect(arrow).toMatchObject({ ok: true, line: 13, name: "lineTotal" });
    expect(builtin.ok).toBe(false);
    expect(builtin.reason).toContain("built-in");
    expect(cart).toMatchObject({ ok: true, line: 13, column: 16 });
    expect(cart.name).toBeUndefined();
    expect(r.frames[4]).toMatchObject({ line: 17, name: "cartTotal" });
  });
  it("gives the same answer for the Firefox trace", async () => {
    const r = await resolve(read("firefox.txt"), [map]);
    expect(r.frames.map((f) => f.line)).toEqual([8, 13, 13, 17, 21, 24]);
  });
  it("reads an inline data: map from the minified file", async () => {
    const trace = read("chrome.txt").replaceAll("index-4f2a9c.js", "inline.js");
    const r = await resolve(trace, [{ name: "inline.js", text: read("inline.js") }]);
    expect(r.frames[0]).toMatchObject({ ok: true, source: "src/cart.ts", line: 8 });
  });
  it("supports indexed maps with sections", async () => {
    const indexed = JSON.stringify({ version: 3, file: "index-4f2a9c.js", sections: [{ offset: { line: 0, column: 0 }, map: JSON.parse(map.text) }] });
    const r = await resolve(read("chrome.txt"), [{ name: "bundle.map", text: indexed }]);
    expect(r.frames[0]).toMatchObject({ ok: true, line: 8 });
  });
  it("says why a frame is unresolved", async () => {
    const r = await resolve("    at f (https://a.example/other.js:1:5)\n    at g (https://shop.example/assets/index-4f2a9c.js:9:1)", [map, { name: "bad.map", text: "{nope" }]);
    expect(r.frames[0].reason).toContain("No map loaded for other.js");
    expect(r.frames[1].reason).toContain("no mapping at line 9");
    expect(r.problems).toEqual(["bad.map: not valid JSON, so not a source map."]);
  });
  it("follows a sourceMappingURL comment to a loaded map", async () => {
    const js = { name: "app.js", text: "x()\n//# sourceMappingURL=index-4f2a9c.js.map" };
    const r = await resolve("    at n (https://a.example/app.js:1:51)", [js, map]);
    expect(r.frames[0]).toMatchObject({ ok: true, line: 8 });
  });
});

describe("sourcemap.resolve op", () => {
  it("returns a readable trace and stats", async () => {
    const r = await ops.resolve.run(read("chrome.txt"), { files: JSON.stringify([map]) }, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.out).toContain("at lineTotal (src/cart.ts:13:");
      expect(r.stats).toContainEqual(["Resolved", "6 of 7"]);
    }
  });
  it("fails clearly on empty input and on text without frames", async () => {
    const a = await ops.resolve.run("", {}, ctx);
    const b = await ops.resolve.run("just words", {}, ctx);
    expect(!a.ok && a.error.message).toContain("Paste a stack trace");
    expect(!b.ok && b.error.message).toContain("No stack frames found");
  });
  it("still lists frames when no map is loaded", async () => {
    const r = await ops.resolve.run(read("chrome.txt"), {}, ctx);
    expect(r.ok && r.notes?.[0]).toContain("No source maps loaded");
  });
});

describe("sourcemap detector", async () => {
  const { detectors } = await import("../../src/detect/sourcemap");
  const d = detectors[0];
  it("recognises maps and stack traces", () => {
    expect(d.test(map.text.trim())).toEqual({ summary: "Source map, 1 source", certain: true });
    expect(d.test(read("chrome.txt").trim())).toEqual({ summary: "Stack trace, 6 frames", certain: true });
    expect(d.test(read("firefox.txt").trim())?.summary).toBe("Stack trace, 6 frames");
  });
  it("ignores other JSON, one frame and prose", () => {
    expect(d.test('{"version": 3, "name": "pkg"}')).toBeNull();
    expect(d.test("    at f (a.js:1:2)")).toBeNull();
    expect(d.test("Meet me at noon (by the clock)")).toBeNull();
  });
});
