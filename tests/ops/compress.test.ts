import { createRequire } from "node:module";
import { gzipSync, brotliCompressSync, deflateRawSync, deflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { detectFormat, ops, zstdContentSize } from "../../src/ops/compress";
import { detectors } from "../../src/detect/compress";

// brotli-wasm's ESM entry fetches its .wasm by URL, which Node cannot do; its CommonJS entry loads from disk.
vi.mock("brotli-wasm", () => {
  const m = createRequire(import.meta.url)("brotli-wasm");
  return { ...m, default: Promise.resolve(m) };
});

const ctx = { signal: new AbortController().signal, progress() {} };
const te = (s: string) => new TextEncoder().encode(s);
const TEXT = "Collet compresses this line. ".repeat(200) + "é😀\r\n";

const compress = async (input: string | Uint8Array | Blob, algo: string, o = {}) => {
  const r = await ops.compressFile.run(input, { algo, level: "default", output: "bytes", ...o }, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r;
};
const decompress = (input: string | Uint8Array | Blob, from = "auto") => ops.decompressFile.run(input, { from }, ctx);

describe("compress round trips", () => {
  for (const algo of ["gzip", "deflate", "deflate-raw", "brotli", "zstd"]) {
    it(algo, async () => {
      const c = await compress(TEXT, algo);
      expect(c.out).toBeInstanceOf(Uint8Array);
      expect((c.out as Uint8Array).length).toBeLessThan(TEXT.length / 10);
      expect(c.stats?.find(([k]) => k === "Ratio")?.[1]).toMatch(/× smaller/);
      const d = await decompress(c.out as Uint8Array, algo === "deflate-raw" || algo === "brotli" ? algo : "auto");
      expect(d.ok && d.out).toBe(TEXT);
    });
  }
  it("round-trips an empty input and a Blob of binary bytes", async () => {
    const bin = new Uint8Array(4096).map((_, i) => (i * 7919) & 255);
    for (const algo of ["gzip", "zstd", "brotli"]) {
      const c = await compress(new Blob([bin]), algo);
      const d = await decompress(c.out as Uint8Array, algo === "brotli" ? "brotli" : "auto");
      expect(d.ok && d.out).toEqual(bin);
    }
    const e = await compress("", "gzip");
    expect((await decompress(e.out as Uint8Array)).ok).toBe(true);
  });
});

describe("decompress", () => {
  it("reads data made by zlib, and Base64 text", async () => {
    expect((await decompress(gzipSync(TEXT))).ok).toBe(true);
    expect((await decompress(deflateSync(TEXT))).ok).toBe(true);
    expect(await decompress(deflateRawSync(TEXT), "deflate-raw")).toMatchObject({ ok: true, out: TEXT });
    expect(await decompress(new Uint8Array(brotliCompressSync(TEXT)), "brotli")).toMatchObject({ ok: true, out: TEXT });
    const b64 = gzipSync("hello from base64").toString("base64");
    const r = await decompress(b64);
    expect(r).toMatchObject({ ok: true, out: "hello from base64" });
    expect(r.ok && r.notes).toEqual(["Read the input as Base64.", "Detected gzip."]);
  });
  it("gives Base64 output when asked", async () => {
    const r = await compress("hello", "gzip", { output: "base64" });
    expect(r.out).toMatch(/^H4sI/);
  });
  it("explains unknown, damaged and mismatched input", async () => {
    const a = await decompress(te("just text, not compressed"));
    expect(!a.ok && a.error.message).toContain("format is unknown");
    const cut = gzipSync(TEXT).subarray(0, 40);
    const b = await decompress(cut);
    expect(!b.ok && b.error.message).toBe("This is not valid gzip data, or it is cut short.");
    const c = await decompress(gzipSync(TEXT), "zstd");
    expect(!c.ok && c.error.hint).toBe("It starts like gzip: choose Auto or gzip.");
    const d = await decompress(te("not brotli at all"), "brotli");
    expect(d.ok).toBe(false);
    expect((await decompress(new Uint8Array())).ok).toBe(false);
  });
  it("stops a zstd frame that declares more than the limit", async () => {
    // Frame header: magic, FHD with an 8-byte content size, window byte, size 1 GB.
    const bomb = new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0xc0, 0x00, 0, 0, 0, 0x40, 0, 0, 0, 0, 1, 2, 3]);
    expect(zstdContentSize(bomb)).toBe(0x40000000);
    const r = await decompress(bomb);
    expect(!r.ok && r.error.message).toContain("passed 64.0 MB");
  });
  it("names a decompressed file by its type", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    const r = await decompress(gzipSync(png));
    expect(r.ok && r.filename).toBe("decompressed.png");
  });
});

describe("format detection", () => {
  it("finds gzip, zstd and zlib headers", () => {
    expect(detectFormat(gzipSync("x"))).toBe("gzip");
    expect(detectFormat(deflateSync("x"))).toBe("deflate");
    expect(detectFormat(te("{}"))).toBeNull();
  });
  it("the detector is certain for Base64 gzip only", () => {
    const t = (s: string) => detectors[0].test(s);
    expect(t(gzipSync(TEXT).toString("base64"))).toMatchObject({ certain: true });
    expect(t("H4sIAAAA")).toBeNull();
    expect(t("SGVsbG8gd29ybGQgaGVsbG8gd29ybGQ=")).toBeNull();
  });
});
