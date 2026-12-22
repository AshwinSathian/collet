import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ops } from "../../src/ops/hash";
import { detectors } from "../../src/detect/hash";

const ctx = { signal: new AbortController().signal, progress() {} };
const lines = (out: unknown) => Object.fromEntries(String(out).split("\n").map((l) => l.split(/\s+/) as [string, string]));

// FIPS 180 / FIPS 202 "abc" vectors and the BLAKE3 reference implementation
const ABC = {
  MD5: "900150983cd24fb0d6963f7d28e17f72",
  "SHA-1": "a9993e364706816aba3e25717850c26c9cd0d89d",
  "SHA-256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  "SHA-384": "cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed8086072ba1e7cc2358baeca134c825a7",
  "SHA-512": "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
  "SHA3-256": "3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532",
  "SHA3-512": "b751850b1a57168a5693cd924b6b096e08f621827444f70d884f5d0240d2712e10e116e9192af3c91a7ec57647e3934057340b4cf408d5a56592f8274eec53f0",
  BLAKE3: "6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85",
};

describe("hash.digest", () => {
  it("gives every digest of abc", async () => {
    const r = await ops.digestFile.run("abc", {}, ctx);
    expect(r.ok && lines(r.out)).toEqual(ABC);
  });
  it("streams a Blob in chunks with progress and gets the same answer", async () => {
    const big = new Uint8Array(9 * 1024 * 1024).fill(97);
    const seen: number[] = [];
    const a = await ops.digestFile.run(new Blob([big]), {}, { ...ctx, progress: (f: number) => seen.push(f) });
    const b = await ops.digestFile.run(big, {}, ctx);
    expect(a.ok && a.out).toBe(b.ok && b.out);
    expect(seen).toEqual([4 / 9, 8 / 9, 1]);
  });
  it("finds which algorithm an expected digest matches, in any case or form", async () => {
    const up = await ops.digestFile.run("abc", { expected: ABC["SHA-256"].toUpperCase() }, ctx);
    expect(up.ok && up.stats).toContainEqual(["Expected digest", "matches SHA-256 (hex)"]);
    const sri = await ops.digestFile.run("abc", { expected: "sha384-ywB1P0WjXou1oD1pmsZQBycsMqsO3tFjGotgWkP/W+2AhgcroefMI1i67KE0yCWn" }, ctx);
    expect(sri.ok && sri.stats).toContainEqual(["Expected digest", "matches SHA-384 (Base64)"]);
    const sum = await ops.digestFile.run("abc", { expected: `${ABC.MD5}  file.txt` }, ctx);
    expect(sum.ok && sum.stats).toContainEqual(["Expected digest", "matches MD5 (hex)"]);
    const miss = await ops.digestFile.run("abc\n", { expected: ABC["SHA-256"] }, ctx);
    expect(miss.ok && miss.warnings?.join(" ")).toContain("matches none of these. Its length fits SHA-256");
    expect(miss.ok && miss.notes?.join(" ")).toContain("ends with a line break");
  });
  it("hashes empty input and says so", async () => {
    const r = await ops.digestFile.run("", {}, ctx);
    expect(r.ok && lines(r.out)["SHA-256"]).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(r.ok && r.notes?.[0]).toContain("empty");
  });
  it("encodes UTF-8 and offers Base64 output", async () => {
    const r = await ops.digestFile.run("é", { enc: "base64" }, ctx);
    expect(r.ok && lines(r.out)["SHA-256"]).toBe(createHash("sha256").update("é", "utf8").digest("base64"));
  });
});

describe("hash.hmac", () => {
  it("matches RFC 4231 test cases 1 and 2", async () => {
    const t1 = await ops.hmacFile.run("Hi There", { key: "0b".repeat(20), keyEnc: "hex" }, ctx);
    expect(t1.ok && lines(t1.out)["HMAC-SHA-256"]).toBe("b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
    const t2 = await ops.hmacFile.run("what do ya want for nothing?", { key: "Jefe" }, ctx);
    expect(t2.ok && lines(t2.out)["HMAC-SHA-512"]).toBe("164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea2505549758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737");
    expect(t2.ok && lines(t2.out).BLAKE3).toBeUndefined();
  });
  it("needs a key and rejects a malformed one", async () => {
    expect(await ops.hmacFile.run("x", {}, ctx)).toMatchObject({ ok: false, error: { message: expect.stringContaining("HMAC key") } });
    expect(await ops.hmacFile.run("x", { key: "zz", keyEnc: "hex" }, ctx)).toMatchObject({ ok: false, error: { message: expect.stringContaining("not valid hex") } });
  });
});

describe("hash detector", () => {
  it("is never certain and names the likely algorithm", () => {
    expect(detectors[0].test(ABC["SHA-256"])).toEqual({ summary: "Looks like a SHA-256 digest", certain: false });
    expect(detectors[0].test("1".repeat(32))).toBeNull();
    expect(detectors[0].test("abc")).toBeNull();
  });
});
