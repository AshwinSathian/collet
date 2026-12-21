import { describe, expect, it } from "vitest";
import { fromBase64, fromHex, toBase64, toHex, utf8 } from "../../src/core/bytes";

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
