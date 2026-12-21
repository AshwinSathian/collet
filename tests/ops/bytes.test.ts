import { describe, expect, it } from "vitest";
import { EncodingError, fromBase64, fromHex, toBase64, toHex, utf8 } from "../../src/core/bytes";
import { fromBase32, fromBase58, hexdump, ops, toBase32, toBase58 } from "../../src/ops/bytes";

describe("bytes", () => {
  it("round-trips base64 and base64url with and without padding", () => {
    for (const s of ["", "f", "fo", "foo", "foob", "fooba", "foobar", "😀é\u0000\uFFFF"]) {
      const b = utf8(s);
      expect(fromBase64(toBase64(b))).toEqual(b);
      expect(fromBase64(toBase64(b, true))).toEqual(b);
    }
    expect(toBase64(utf8("foobar"))).toBe("Zm9vYmFy");
    expect(toBase64(new Uint8Array([251, 255]), true)).toBe("-_8");
  });
  it("tolerates whitespace and missing padding, rejects junk with its position", () => {
    expect(new TextDecoder().decode(fromBase64("Zm9v\nYmE"))).toBe("fooba");
    expect(() => fromBase64("Zm9v!")).toThrow("“!” is not a Base64 character");
  });
  it("hex", () => {
    expect(toHex(new Uint8Array([0, 255, 16]))).toBe("00ff10");
    expect(fromHex("0x00:ff 10")).toEqual(new Uint8Array([0, 255, 16]));
  });
});

// ---- the bytes tool (src/ops/bytes.ts) ----

const ctx = { signal: new AbortController().signal, progress() {} };
const te = (s: string) => new TextEncoder().encode(s);
const enc = async (s: string | Uint8Array | Blob, o = {}) => {
  const r = await ops.encodeFile.run(s, { format: "dump", charset: "utf-8", ...o }, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r;
};
const dec = (s: string, o = {}) => ops.decode.run(s, { format: "hex", charset: "utf-8", ...o }, ctx);

describe("Base32 (RFC 4648 section 10)", () => {
  const V: [string, string][] = [["", ""], ["f", "MY======"], ["fo", "MZXQ===="], ["foo", "MZXW6==="], ["foob", "MZXW6YQ="], ["fooba", "MZXW6YTB"], ["foobar", "MZXW6YTBOI======"]];
  it("encodes and decodes the vectors", () => {
    for (const [p, b] of V) {
      expect(toBase32(te(p))).toBe(b);
      expect(new TextDecoder().decode(fromBase32(b))).toBe(p);
    }
  });
  it("accepts lower case and missing padding, rejects 0 1 8 9 with a reason", () => {
    expect(new TextDecoder().decode(fromBase32("mzxw6ytboi"))).toBe("foobar");
    expect(() => fromBase32("MZXW1")).toThrow(/no 0, 1, 8 or 9/);
    expect(() => fromBase32("MZXW6Y")).toThrow(/length/);
  });
});

describe("Base58 (Bitcoin alphabet)", () => {
  it("matches known vectors with leading zeros", () => {
    expect(toBase58(te("Hello World!"))).toBe("2NEpo7TZRRrLZSi2U");
    expect(toBase58(new Uint8Array([0, 0, 0x28, 0x7f, 0xb4, 0xcd]))).toBe("11233QC4");
    expect(Array.from(fromBase58("11233QC4"))).toEqual([0, 0, 0x28, 0x7f, 0xb4, 0xcd]);
    expect(toBase58(new Uint8Array())).toBe("");
  });
  it("explains the missing look-alike letters", () => {
    expect(() => fromBase58("abc0")).toThrow(/leaves out 0, O, I and l/);
  });
  it("recognises a Base58Check checksum", async () => {
    // The genesis block address: version 0x00, 20-byte hash, 4-byte checksum.
    const r = await dec("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", { format: "base58" });
    expect(r.ok && r.notes?.[0]).toBe("Valid Base58Check checksum. Version byte 0x00, 20 bytes of payload.");
  });
});

describe("bytes.encode", () => {
  it("prints an xxd-style dump", async () => {
    const r = await enc("Hello, world!\n");
    expect(r.out).toBe("00000000: 4865 6c6c 6f2c 2077 6f72 6c64 210a       Hello, world!.");
    expect(hexdump(new Uint8Array(17)).split("\n")[1]).toBe("00000010: 00                                       .");
  });
  it("hex with separators, binary", async () => {
    expect((await enc("é", { format: "hex", sep: "colon" })).out).toBe("c3:a9");
    expect((await enc("A\n", { format: "binary" })).out).toBe("01000001 00001010");
  });
  it("encodes text in UTF-16 and Latin-1, and points at what Latin-1 cannot hold", async () => {
    expect((await enc("A😀", { format: "hex", charset: "utf-16le" })).out).toBe("41003dd800de");
    expect((await enc("A😀", { format: "hex", charset: "utf-16be" })).out).toBe("0041d83dde00");
    expect((await enc("café", { format: "hex", charset: "latin1" })).out).toBe("636166e9");
    const r = await ops.encodeFile.run("ok\nx€", { format: "hex", charset: "latin1" }, ctx);
    expect(!r.ok && r.error).toMatchObject({ message: "“€” is not in Latin-1 (ISO-8859-1)", line: 2, column: 2 });
  });
  it("takes file bytes as they are", async () => {
    expect((await enc(new Blob([new Uint8Array([0xef, 0xbb, 0xbf, 0x0d, 0x0a])]), { format: "hex" })).out).toBe("efbbbf0d0a");
  });
});

describe("bytes.decode", () => {
  it("reads hex in common spellings and an xxd dump back", async () => {
    for (const s of ["48656c6c6f", "48 65 6C 6C 6F", "0x48, 0x65, 0x6c, 0x6c, 0x6f", "\\x48\\x65\\x6c\\x6c\\x6f", "48:65:6c:6c:6f"]) {
      const r = await dec(s);
      expect(r.ok && r.out).toBe("Hello");
    }
    const dump = (await enc("Hello, world!\nSecond line here.")).out as string;
    const r = await dec(dump, { format: "dump" });
    expect(r.ok && r.out).toBe("Hello, world!\nSecond line here.");
  });
  it("returns binary bytes when they are not text, and text in other charsets", async () => {
    const r = await dec("00ff10");
    expect(r.ok && r.out).toBeInstanceOf(Uint8Array);
    const u = await dec("41003dd800de", { charset: "utf-16le" });
    expect(u.ok && u.out).toBe("A😀");
  });
  it("binary and errors", async () => {
    expect(await dec("01001000 01101001", { format: "binary" })).toMatchObject({ ok: true, out: "Hi" });
    const a = await dec("0100100", { format: "binary" });
    expect(!a.ok && a.error.message).toContain("not a whole number of bytes");
    const b = await dec("4g");
    expect(!b.ok && b.error.message).toBe("“g” is not a hex digit");
    expect((await dec("   ")).ok).toBe(false);
  });
});

describe("review fixes", () => {
  it("reports the right character for Base32 and does not strip 0x inside hex", async () => {
    expect(() => fromBase32("ßA1")).toThrow("“ß” is not a Base32 character");
    const r = await dec("00x1");
    expect(r.ok).toBe(false);
  });
});

describe("error offsets point into the original text", () => {
  it("Base64 padding in the middle", () => {
    try { fromBase64("QU\nJD=\nRA=="); expect.unreachable(); } catch (e) { expect((e as EncodingError).at).toBe(5); }
  });
  it("hex with a prefix and separators", () => {
    try { fromHex("0x0a:0b zz"); expect.unreachable(); } catch (e) { expect((e as EncodingError).at).toBe(8); }
  });
});
