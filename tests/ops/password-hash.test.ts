import { describe, expect, it } from "vitest";
import { ops } from "../../src/ops/password-hash";
import { detectors } from "../../src/detect/password-hash";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = (op: string, s: string, o: Record<string, string> = {}) => ops[op].run(s, o, ctx);

// Openwall crypt_blowfish test vectors
const BCRYPT: [string, string][] = [
  ["$2a$05$CCCCCCCCCCCCCCCCCCCCC.E5YPO9kmyuRGyh0XouQYb4YMJKvyOeW", "U*U"],
  ["$2a$05$CCCCCCCCCCCCCCCCCCCCC.VGOzA784oUp/Z0DY336zx7pLYAy0lwK", "U*U*"],
  ["$2a$05$XXXXXXXXXXXXXXXXXXXXXOAcXxm9kjPGEMsLznoKqmqw7tc8WCx4a", "U*U*U"],
  ["$2a$05$abcdefghijklmnopqrstuu5s2v8.iXieOjg/.AySBTTZIIVFJeBui", "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789chars after 72 are ignored"],
];
// argon2 reference implementation README: echo -n "password" | ./argon2 somesalt -t 2 -m 16 -p 4 -l 24
const ARGON2I = "$argon2i$v=19$m=65536,t=2,p=4$c29tZXNhbHQ$RdescudvJCsgt3ub+b+dWRWJTmaaJObG";
// RFC 7914 section 12: scrypt("password", "NaCl", N=1024, r=8, p=16, dkLen=64), written in PHC form
const SCRYPT_HEX = "fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640";
const SCRYPT = `$scrypt$ln=10,r=8,p=16$${Buffer.from("NaCl").toString("base64").replace(/=+$/, "")}$${Buffer.from(SCRYPT_HEX, "hex").toString("base64").replace(/=+$/, "")}`;

describe("password-hash.verify", () => {
  for (const [hash, pw] of BCRYPT) {
    it(`bcrypt vector ${pw.slice(0, 12)}`, async () => {
      const r = await run("verify", hash, { password: pw });
      expect(r.ok && r.stats).toEqual([["Result", "match"]]);
    });
  }
  it("says when bcrypt ignored bytes past 72", async () => {
    const r = await run("verify", BCRYPT[3][0], { password: BCRYPT[3][1] });
    expect(r.ok && r.warnings?.join(" ")).toContain("first 72 bytes");
  });
  it("accepts $2b$ and $2y$ spellings of the same hash", async () => {
    for (const p of ["$2b$", "$2y$"]) {
      const r = await run("verify", BCRYPT[0][0].replace("$2a$", p), { password: "U*U" });
      expect(r.ok && r.stats?.[0][1]).toBe("match");
    }
  });
  it("argon2i reference vector", async () => {
    const r = await run("verify", ARGON2I, { password: "password" });
    expect(r.ok && r.out).toMatch(/^Match/);
    expect(r.ok && r.notes?.[0]).toContain("recommend argon2id");
  });
  it("scrypt RFC 7914 vector", async () => {
    const r = await run("verify", SCRYPT, { password: "password" });
    expect(r.ok && r.stats).toEqual([["Result", "match"]]);
    const no = await run("verify", SCRYPT, { password: "Password" });
    expect(no.ok && no.stats).toEqual([["Result", "no match"]]);
  });
  it("reports a wrong password as no match, not an error", async () => {
    const r = await run("verify", BCRYPT[0][0], { password: "nope" });
    expect(r.ok && r.out).toMatch(/^No match/);
  });
  it("asks for a password and refuses formats it cannot check", async () => {
    expect(await run("verify", BCRYPT[0][0])).toMatchObject({ ok: false, error: { message: expect.stringContaining("Type the password") } });
    expect(await run("verify", "$6$saltsalt$abcdefghijklmnop", { password: "x" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("cannot check") } });
  });
});

describe("password-hash.hash", () => {
  it("makes argon2id with OWASP defaults that verifies", async () => {
    const r = await run("hash", "", { algorithm: "argon2id", password: "correct horse" });
    expect(r.ok && r.out).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/);
    const v = await run("verify", r.ok ? String(r.out) : "", { password: "correct horse" });
    expect(v.ok && v.stats?.[0][1]).toBe("match");
  });
  it("makes bcrypt $2b$ at the given cost and scrypt in PHC form", async () => {
    const b = await run("hash", "", { algorithm: "bcrypt", password: "pw", params: "5" });
    expect(b.ok && b.out).toMatch(/^\$2b\$05\$[./A-Za-z0-9]{53}$/);
    expect(b.ok && b.warnings?.[0]).toContain("below the OWASP minimum");
    const s = await run("hash", "", { algorithm: "scrypt", password: "pw", params: "ln=10,r=8,p=1" });
    expect(s.ok && s.out).toMatch(/^\$scrypt\$ln=10,r=8,p=1\$/);
    const v = await run("verify", s.ok ? String(s.out) : "", { password: "pw" });
    expect(v.ok && v.stats?.[0][1]).toBe("match");
  });
  it("rejects bad parameters and an empty password", async () => {
    expect(await run("hash", "", { algorithm: "bcrypt", password: "" })).toMatchObject({ ok: false });
    expect(await run("hash", "", { algorithm: "bcrypt", password: "x", params: "40" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("4 to 20") } });
    expect(await run("hash", "", { algorithm: "argon2id", password: "x", params: "m=fast" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("Parameters") } });
    expect(await run("hash", "", { algorithm: "argon2id", password: "x", params: "m=4194304" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("1 GiB") } });
  });
});

describe("password-hash.decode", () => {
  it("decodes bcrypt cost and salt", async () => {
    const r = await run("decode", BCRYPT[0][0]);
    expect(r.ok && r.out).toMatch(/^Cost +5 \(2\^5 = 32 rounds\)$/m);
    expect(r.ok && r.warnings?.[0]).toContain("below the OWASP minimum of 10");
  });
  it("decodes argon2 parameters", async () => {
    const r = await run("decode", ARGON2I);
    expect(r.ok && r.out).toContain("65,536 KiB (64 MiB)");
    expect(r.ok && r.out).toContain("4 lanes");
    expect(r.ok && r.out).toContain("Hash         24 bytes");
  });
  it("names crypt and PBKDF2 formats it can only decode", async () => {
    const six = await run("decode", "$6$rounds=656000$saltsalt$abcdefghijklmnopqrstuvwxyz");
    expect(six.ok && six.out).toContain("sha512crypt");
    expect(six.ok && six.out).toContain("656000");
    const dj = await run("decode", "pbkdf2_sha256$600000$abc$def=");
    expect(dj.ok && dj.out).toContain("PBKDF2-HMAC-SHA-256 (Django form)");
  });
  it("explains what is wrong with near misses and empty input", async () => {
    expect(await run("decode", "")).toMatchObject({ ok: false, error: { message: expect.stringContaining("Paste a password hash") } });
    expect(await run("decode", "$2b$12$short")).toMatchObject({ ok: false, error: { message: expect.stringContaining("exactly 60") } });
    expect(await run("decode", "hello")).toMatchObject({ ok: false, error: { message: expect.stringContaining("Not a password hash format") } });
  });
});

describe("password-hash detector", () => {
  it("is certain for bcrypt and argon2 strings", () => {
    expect(detectors[0].test(BCRYPT[0][0])).toEqual({ summary: "bcrypt hash ($2a$), cost 5", certain: true });
    expect(detectors[0].test(ARGON2I)).toEqual({ summary: "argon2i hash, 64 MiB, 2 passes", certain: true });
    expect(detectors[0].test("$2b$12$abc")).toBeNull();
  });
});
