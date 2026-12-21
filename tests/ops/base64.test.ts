import { describe, expect, it } from "vitest";
import { ops, sniff } from "../../src/ops/base64";
import { detectors } from "../../src/detect/base64";

const ctx = { signal: new AbortController().signal, progress() {} };
const enc = (s: string | Uint8Array | Blob, o = {}) => ops.encodeFile.run(s, o, ctx);
const dec = (s: string | Blob) => ops.decode.run(s, {}, ctx);
const out = async (p: ReturnType<typeof enc>) => {
  const r = await p;
  if (!r.ok) throw new Error(r.error.message);
  return r;
};

// RFC 4648 section 10
const RFC: [string, string][] = [["", ""], ["f", "Zg=="], ["fo", "Zm8="], ["foo", "Zm9v"], ["foob", "Zm9vYg=="], ["fooba", "Zm9vYmE="], ["foobar", "Zm9vYmFy"]];

describe("base64.encode", () => {
  it("matches the RFC 4648 vectors", async () => {
    for (const [plain, b64] of RFC) expect((await out(enc(plain))).out).toBe(b64);
  });
  it("encodes UTF-8, URL-safe without padding, and wraps lines", async () => {
    expect((await out(enc("✓ é 😀"))).out).toBe("4pyTIMOpIPCfmIA=");
    expect((await out(enc(new Uint8Array([0xfb, 0xff, 0xbf]), { alphabet: "url", pad: false }))).out).toBe("-_-_");
    const long = (await out(enc("x".repeat(100), { wrap: "76" }))).out as string;
    expect(long.split("\n").map((l) => l.length)).toEqual([76, 60]);
  });
  it("encodes file bytes exactly, including a BOM and CRLF", async () => {
    const r = await out(enc(new Blob([new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a])])));
    expect(r.out).toBe("77u/YQ0K");
  });
  it("makes a data URL with the sniffed type", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect((await out(enc(png, { dataUrl: true }))).out).toBe("data:image/png;base64,iVBORw0KGgoAAA==");
    expect((await out(enc("hi", { dataUrl: true }))).out).toBe("data:text/plain;charset=utf-8;base64,aGk=");
  });
});

describe("base64.decode", () => {
  it("matches the RFC 4648 vectors", async () => {
    for (const [plain, b64] of RFC.slice(1)) expect((await out(dec(b64))).out).toBe(plain);
  });
  it("tolerates missing padding, line breaks and the URL-safe alphabet, and says so", async () => {
    const r = await out(dec("Zm9v\nYmE"));
    expect(r.out).toBe("fooba");
    expect(r.notes).toContain("Padding (=) was missing; decoded anyway.");
    const u = await out(dec("-_-_"));
    expect(u.out).toBeInstanceOf(Uint8Array);
    expect(u.notes?.[0]).toBe("Uses the URL-safe alphabet (- and _).");
  });
  it("names JSON and keeps emoji", async () => {
    const r = await out(dec("eyJhIjoi8J+YgCJ9"));
    expect(r.out).toBe('{"a":"😀"}');
    expect(r.lang).toBe("json");
    expect(r.notes?.join(" ")).toContain("This is JSON");
  });
  it("recognises a PNG and offers it with the right extension", async () => {
    const r = await out(dec("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="));
    expect(r.out).toBeInstanceOf(Uint8Array);
    expect(r.filename).toBe("decoded.png");
    expect(r.notes?.join(" ")).toContain("PNG image");
  });
  it("points at a bad character", async () => {
    const r = await dec("Zm9v\nYm*h");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ message: "“*” is not a Base64 character", line: 2, column: 3 });
  });
  it("explains a non-Base64 data URL and empty input", async () => {
    const r = await dec("data:text/plain,hello");
    expect(!r.ok && r.error.message).toContain("not Base64");
    expect((await dec("  \n")).ok).toBe(false);
  });
});

describe("sniff", () => {
  it("knows common signatures and nothing else", () => {
    expect(sniff(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))?.ext).toBe("pdf");
    expect(sniff(new Uint8Array([0x50, 0x4b, 3, 4]))?.ext).toBe("zip");
    expect(sniff(new Uint8Array([0x1f, 0x8b, 8]))?.ext).toBe("gz");
    expect(sniff(new TextEncoder().encode("hello"))).toBeNull();
  });
});

describe("base64 detector", () => {
  const test = (s: string) => detectors[0].test(s);
  it("is certain only for JSON or a known file", () => {
    expect(test("eyJhbGciOiJIUzI1NiJ9eyJhIjoxfQ")).toMatchObject({ certain: false }); // two JSON values in a row
    expect(test(btoa('{"user":"ada","admin":true}'))).toMatchObject({ certain: true, summary: "Base64 of JSON, 27 B" });
    expect(test("iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB")).toMatchObject({ certain: true });
    expect(test(btoa("just some plain words here"))).toMatchObject({ certain: false });
  });
  it("ignores words, hex, short strings and gzip (left to Compress)", () => {
    for (const s of ["HelloWorldFooBar", "deadbeefdeadbeefdeadbeef", "Zm9v", "the quick brown fox", "H4sIAAAAAAAAA8tIzcnJBwCGphA2BQAAAA=="]) expect(test(s)).toBeNull();
  });
});
