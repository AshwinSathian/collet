import { describe, expect, it, vi } from "vitest";
import { ops, uniform } from "../../src/ops/random";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = (op: string, s: string, o: Record<string, string | number | boolean> = {}) => ops[op].run(s, o, ctx);

describe("uniform", () => {
  it("rejects the top of the 32-bit range so small alphabets are unbiased", () => {
    // 2^32 % 3 = 1, so 4294967295 must be rejected, and 4294967294 % 3 = 2 accepted
    const spy = vi.spyOn(crypto, "getRandomValues").mockImplementationOnce(((a: Uint32Array) => {
      a.set([4294967295, 4294967294, 0]);
      return a;
    }) as never);
    expect(Array.from(uniform(3, 2))).toEqual([2, 0]);
    spy.mockRestore();
  });
  it("is roughly flat over 62 symbols", () => {
    const counts = new Array(62).fill(0);
    for (const x of uniform(62, 62_000)) counts[x]++;
    // each bucket expects 1000; a chi-square over 61 degrees of freedom is below 120 with overwhelming probability
    const chi = counts.reduce((s, c) => s + (c - 1000) ** 2 / 1000, 0);
    expect(chi).toBeLessThan(120);
  });
});

describe("random.password", () => {
  it("uses the chosen sets and length and reports entropy", async () => {
    const r = await run("password", "", { length: 16, count: 3, lower: true, upper: false, digits: true, symbols: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const lines = String(r.out).split("\n");
    expect(lines).toHaveLength(3);
    for (const l of lines) expect(l).toMatch(/^[a-z0-9]{16}$/);
    expect(r.stats?.[0]).toEqual(["Entropy", "82.7 bits each (strong)"]);
  });
  it("drops look-alike characters on request", async () => {
    const r = await run("password", "", { length: 400, count: 1, lookalike: true });
    expect(r.ok && r.out).not.toMatch(/[Il1O0o|]/);
  });
  it("uses typed characters as the alphabet", async () => {
    const r = await run("password", "01\n1", { length: 64, count: 2 });
    expect(r.ok && r.out).toMatch(/^[01]{64}\n[01]{64}$/);
    expect(r.ok && r.stats?.[0][1]).toBe("64.0 bits each (fair for an online login)");
  });
  it("needs at least two characters", async () => {
    const r = await run("password", "", { lower: false, upper: false, digits: false, symbols: false });
    expect(r).toMatchObject({ ok: false, error: { message: expect.stringContaining("at least one character set") } });
  });
  it("clamps silly lengths", async () => {
    const r = await run("password", "", { length: -5, count: 1 });
    expect(r.ok && String(r.out)).toHaveLength(1);
  });
});

describe("random.token", () => {
  it("encodes the requested bytes", async () => {
    const hex = await run("token", "", { bytes: 16, count: 2, encoding: "hex" });
    expect(hex.ok && hex.out).toMatch(/^[0-9a-f]{32}\n[0-9a-f]{32}$/);
    const url = await run("token", "", { bytes: 32, count: 1, encoding: "base64url" });
    expect(url.ok && url.out).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const b32 = await run("token", "", { bytes: 5, count: 1, encoding: "base32" });
    expect(b32.ok && b32.out).toMatch(/^[A-Z2-7]{8}$/);
    expect(url.ok && url.stats?.[0][1]).toBe("256 bits each (very strong)");
  });
});
