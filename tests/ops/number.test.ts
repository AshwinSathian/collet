import { describe, expect, it } from "vitest";
import { exactDecimal, inspect, parseBig } from "../../src/ops/number";

const out = (s: string, o = {}) => {
  const r = inspect(s, o);
  if (!r.ok) throw new Error(r.error.message);
  return r.out as string;
};

describe("number: integers", () => {
  it("converts between bases with prefixes and BigInt", () => {
    const o = out("0xff");
    expect(o).toContain("Decimal    255");
    expect(o).toContain("Binary     0b1111_1111");
    expect(o).toContain("Base 36    73");
    expect(out("18446744073709551615")).toContain("Hex        0xffffffffffffffff");
    expect(out("0b1010")).toContain("Decimal    10");
    expect(out("0o777")).toContain("Decimal    511");
    expect(out("1_000_000")).toContain("Decimal    1,000,000");
  });
  it("keeps digits beyond 2^53", () => {
    const r = inspect("9007199254740993", {});
    expect(r.ok && r.out).toContain("0x20000000000001");
    expect(r.ok && r.notes?.[0]).toContain("above 2^53");
  });
  it("reads any base 2 to 36", () => {
    expect(out("zz", { from: "36" })).toContain("Decimal    1,295");
    expect(parseBig("777", 8)).toBe(511n);
    expect(parseBig("128", 8)).toEqual({ at: 2, msg: "“8” is not a base-8 digit" });
  });
  it("shows two's complement for signed and unsigned widths", () => {
    const o = out("-1");
    expect(o).toContain("8-bit  unsigned n/a (negative), signed -1, hex 0xff");
    expect(o).toContain("64-bit  unsigned n/a (negative), signed -1, hex 0xffffffffffffffff");
    const m = out("-129");
    expect(m).toContain(" 8-bit  does not fit");
    expect(m).toContain("16-bit  unsigned n/a (negative), signed -129, hex 0xff7f");
    expect(out("128")).toContain(" 8-bit  unsigned 128, signed -128, hex 0x80");
    expect(out("18446744073709551616")).toContain("64-bit  does not fit");
  });
  it("reads 8 and 16 hex digits as float bits (IEEE 754 known patterns)", () => {
    expect(out("0x3fb999999999999a")).toContain("As float64 bits  0.1000000000000000055511151231257827021181583404541015625");
    expect(out("0x3f800000")).toContain("As float32 bits  1");
    expect(out("0x40490fdb")).toContain("As float32 bits  3.1415927410125732421875");
  });
  it("points at a bad digit", () => {
    const r = inspect("12z4", {});
    expect(!r.ok && r.error).toMatchObject({ message: "“z” is not a base-10 digit", column: 3 });
    const e = inspect("  ", {});
    expect(e.ok).toBe(false);
  });
});

describe("number: IEEE 754", () => {
  it("gives exact stored values", () => {
    expect(exactDecimal(0.1)).toBe("0.1000000000000000055511151231257827021181583404541015625");
    expect(exactDecimal(0.5)).toBe("0.5");
    expect(exactDecimal(-2.5)).toBe("-2.5");
    expect(exactDecimal(2 ** 70)).toBe("1180591620717411303424");
    expect(exactDecimal(Number.MIN_VALUE)).toMatch(/^0\.0{323}494065645841246544176568792868221372365059/);
  });
  it("splits float64 and float32 into sign, exponent and mantissa", () => {
    const o = out("0.1");
    expect(o).toContain("Bits       0 01111111011 1001100110011001100110011001100110011001100110011010");
    expect(o).toContain("Hex        0x3fb999999999999a");
    expect(o).toContain("Exponent   01111111011 = 1019 − 1023 = -4");
    expect(o).toContain("Hex        0x3dcccccd");
    expect(o).toContain("Stored     0.100000001490116119384765625");
    expect(o).toContain("above 0.1 by about 5.55e-18");
    expect(out("-2")).toContain("Hex        -0x2");
    expect(out("-2.0")).toContain("Hex        0xc000000000000000");
  });
  it("handles specials and subnormals", () => {
    expect(out("NaN")).toContain("Hex        0x7ff8000000000000");
    expect(out("-Infinity")).toContain("Hex        0xfff0000000000000");
    expect(out("-0.0")).toContain("Value      -0");
    const s = inspect("5e-324", {});
    expect(s.ok && s.out).toContain("Hex        0x0000000000000001");
    expect(s.ok && s.notes?.join()).toContain("Subnormal");
    const big = inspect("1e400", {});
    expect(big.ok && big.warnings?.join()).toContain("rounds to Infinity");
    expect(out("1.5e3")).toContain("exactly 1.5e3, no rounding");
  });
  it("explains 0.1 + 0.2", () => {
    const r = inspect("0.1 + 0.2", {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.out).toContain("0.1 + 0.2 = 0.30000000000000004 in float64");
    expect(r.out).toContain("Their sum, rounded to a double\n  0.3000000000000000444089209850062616169452667236328125");
    expect(r.out).toContain("The double nearest to 0.3, the exact decimal answer\n  0.299999999999999988897769753748434595763683319091796875");
    expect(r.out).toContain("=== 0.3 is false");
    expect(out("0.5 + 0.25")).toContain("=== 0.75 is true");
    expect(out("0.1 * 3")).toContain("0.30000000000000004");
  });
});
