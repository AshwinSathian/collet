import { createHmac, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ops } from "../../src/ops/jwt";
import { detectors } from "../../src/detect/jwt";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = (op: string, s: string, o: Record<string, string | boolean> = {}) => ops[op].run(s, o, ctx);

// RFC 7515 appendix A.1 (HS256) and its JWK key
const A1 = "eyJ0eXAiOiJKV1QiLA0KICJhbGciOiJIUzI1NiJ9.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const A1_KEY = '{"kty":"oct","k":"AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T-1qS0gZH75aKtMN3Yj0iPS4hcgUuTwjAzZr1Z9CAow"}';
// RFC 7519 section 6.1: an unsecured JWT
const UNSECURED = "eyJhbGciOiJub25lIn0.eyJpc3MiOiJqb2UiLA0KICJleHAiOjEzMDA4MTkzODAsDQogImh0dHA6Ly9leGFtcGxlLmNvbS9pc19yb290Ijp0cnVlfQ.";
const JWTIO = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";

describe("jwt.decode", () => {
  it("decodes the RFC 7515 A.1 token and reports expiry in UTC", async () => {
    const r = await run("decode", A1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.out).toContain('"iss": "joe"');
    expect(r.out).toContain("//   2011-03-22T18:43:00Z");
    expect(r.out).toMatch(/^\/\/ exp: expired \d+ years ago$/m);
    expect(r.warnings?.join(" ")).toMatch(/^Expired \d+ years ago\./);
    expect(r.stats?.[0]).toEqual(["Algorithm", "HS256"]);
  });
  it("warns about alg none and accepts a Bearer prefix", async () => {
    const r = await run("decode", `Bearer ${UNSECURED}`);
    expect(r.ok && r.warnings?.[0]).toContain("unsigned");
  });
  it("shows only the payload when asked", async () => {
    const r = await run("decode", JWTIO, { part: "payload" });
    expect(r.ok && r.out).toBe('{\n  "sub": "1234567890",\n  "name": "John Doe",\n  "iat": 1516239022\n}\n');
  });
  it("notes a token that is not valid yet and a time in milliseconds", async () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const future = Math.floor(Date.now() / 1000) + 3 * 3600 + 60;
    const t = `${enc({ alg: "HS256" })}.${enc({ nbf: future, exp: Date.now() })}.abc`;
    const r = await run("decode", t);
    const notes = r.ok ? r.warnings!.join(" ") : "";
    expect(notes).toContain("Not valid yet: becomes valid in 3 hours");
    expect(notes).toContain("looks like milliseconds");
  });
  it("names the problem with broken input", async () => {
    expect(await run("decode", "")).toMatchObject({ ok: false, error: { message: expect.stringContaining("Paste a JWT") } });
    expect(await run("decode", "a.b")).toMatchObject({ ok: false, error: { message: "A JWT has three parts separated by dots; this has 2." } });
    expect(await run("decode", "a.b.c.d.e")).toMatchObject({ ok: false, error: { message: expect.stringContaining("JWE") } });
    expect(await run("decode", "eyJ+.b.c")).toMatchObject({ ok: false, error: { message: expect.stringContaining("“+” at position 4") } });
    expect(await run("decode", "bm90IGpzb24.e30.")).toMatchObject({ ok: false, error: { message: expect.stringContaining("not Base64url-encoded JSON") } });
  });
});

describe("jwt.verify", () => {
  it("verifies RFC 7515 A.1 with its JWK", async () => {
    const r = await run("verify", A1, { key: A1_KEY });
    expect(r.ok && r.out).toContain("Signature valid (HS256, checked with a 64-byte secret), but see the notes");
  });
  it("verifies the jwt.io example with its text secret and flags the short key", async () => {
    const r = await run("verify", JWTIO, { key: "your-256-bit-secret" });
    expect(r.ok && r.out).toContain("// Signature valid (HS256");
    expect(r.ok && r.warnings?.[0]).toContain("The secret is 19 bytes. RFC 7518 requires at least 32 bytes");
  });
  it("rejects a wrong secret, alg none and an empty key", async () => {
    expect(await run("verify", JWTIO, { key: "wrong" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("does not match") } });
    expect(await run("verify", UNSECURED, { key: "x" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("none") } });
    expect(await run("verify", JWTIO, { key: "" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("Paste the key") } });
  });
  it("refuses a public key for an HS token (algorithm confusion)", async () => {
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256", publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    const r = await run("verify", JWTIO, { key: publicKey });
    expect(!r.ok && r.error.message).toContain("algorithm confusion");
  });
});

describe("jwt.sign then verify", () => {
  for (const [alg, type, opts] of [
    ["RS256", "rsa", { modulusLength: 2048 }],
    ["PS384", "rsa", { modulusLength: 2048 }],
    ["ES256", "ec", { namedCurve: "P-256" }],
    ["EdDSA", "ed25519", {}],
  ] as const) {
    it(`${alg} with PEM keys, a JWK set and PKCS#1`, async () => {
      const pkcs1 = type === "rsa";
      const k = generateKeyPairSync(type as "rsa", { ...(opts as { modulusLength: number }), publicKeyEncoding: { type: pkcs1 ? "pkcs1" : "spki", format: "pem" }, privateKeyEncoding: { type: pkcs1 ? "pkcs1" : "pkcs8", format: "pem" } } as never) as unknown as { publicKey: string; privateKey: string };
      const s = await run("sign", '{"sub":"ada","exp":4102444800}', { alg, key: k.privateKey, kid: "k1" });
      expect(s.ok).toBe(true);
      const token = s.ok ? String(s.out) : "";
      const v = await run("verify", token, { key: k.publicKey });
      expect(v.ok && v.out).toContain(`Signature valid (${alg}`);
      const fromPrivate = await run("verify", token, { key: k.privateKey });
      expect(fromPrivate.ok && fromPrivate.notes?.[0]).toContain("public half");
    });
  }
  it("verifies against a JWKS by kid", async () => {
    const a = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const b = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = (k: typeof a.publicKey, kid: string) => ({ ...k.export({ format: "jwk" }), kid });
    const pkcs8 = b.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    const s = await run("sign", '{"sub":"x"}', { alg: "ES256", key: pkcs8, kid: "b" });
    const jwks = JSON.stringify({ keys: [jwk(a.publicKey, "a"), jwk(b.publicKey, "b")] });
    const v = await run("verify", s.ok ? String(s.out) : "", { key: jwks });
    expect(v.ok && v.out).toContain("checked with the JWK set (2 keys)");
  });
  it("signs HS256 with a hex secret and notes a missing exp", async () => {
    const s = await run("sign", '{"a":1}', { alg: "HS256", key: "0b".repeat(32), secretEnc: "hex" });
    expect(s.ok && s.warnings).toContain("The payload has no “exp”, so this token never expires.");
    const v = await run("verify", s.ok ? String(s.out) : "", { key: "0b".repeat(32), secretEnc: "hex" });
    expect(v.ok).toBe(true);
  });
  it("explains bad sign input", async () => {
    expect(await run("sign", "[1]", { alg: "HS256", key: "k" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("JSON object") } });
    expect(await run("sign", "{x", { alg: "HS256", key: "k" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("not valid JSON") } });
    const { publicKey } = generateKeyPairSync("ed25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    expect(await run("sign", "{}", { alg: "EdDSA", key: publicKey })).toMatchObject({ ok: false, error: { message: expect.stringContaining("needs a private key") } });
  });
});

describe("jwt detector", () => {
  const d = detectors[0];
  it("is certain for a JWT and gives alg and expiry", () => {
    expect(d.test(A1)).toEqual({ summary: expect.stringMatching(/^JWT, HS256, expired \d+ years ago$/), certain: true });
  });
  it("ignores look-alikes", () => {
    expect(d.test("eyJhbGciOi.x")).toBeNull();
    expect(d.test("eyJub3QiOiJhbGcifQ.e30.x")).toBeNull();
    expect(d.test("hello world")).toBeNull();
  });
});

describe("jwt edge cases", () => {
  it("decodes a token whose signature was cut short", async () => {
    const r = await run("decode", JWTIO.slice(0, JWTIO.lastIndexOf(".") + 2));
    expect(r.ok && r.warnings?.join(" ")).toContain("cut short");
  });
  it("reports a broken JSON key instead of crashing, in verify and sign", async () => {
    expect(await run("verify", A1.replace("HS256", "RS256"), { key: "{nope" })).toMatchObject({ ok: false });
    const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const es = `${enc({ alg: "ES256" })}.${enc({})}.AAAA`;
    expect(await run("verify", es, { key: "{nope" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("not valid JSON") } });
    expect(await run("sign", "{}", { alg: "ES256", key: "{nope" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("not valid JSON") } });
    const set = JSON.stringify({ keys: [{ kty: "oct", k: "AAAA" }, { ...publicKey.export({ format: "jwk" }), kid: "x" }] });
    expect(await run("verify", es, { key: set })).toMatchObject({ ok: false, error: { message: expect.stringContaining("does not match") } });
  });
});

describe("algorithm confusion", () => {
  const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
  const forged = (secret: string) => {
    const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const p = b64u(JSON.stringify({ sub: "admin" }));
    return `${h}.${p}.${b64u(createHmac("sha256", secret).update(`${h}.${p}`).digest())}`;
  };
  const { publicKey } = generateKeyPairSync("ed25519");
  const x = Buffer.from((publicKey.export({ format: "jwk" }) as { x: string }).x, "base64url");
  const sshLine = `ssh-ed25519 ${Buffer.concat([Buffer.from([0, 0, 0, 11]), Buffer.from("ssh-ed25519"), Buffer.from([0, 0, 0, 32]), x]).toString("base64")} me@host`;
  const labelled = "Public key:\n" + (publicKey.export({ format: "pem", type: "spki" }) as string);
  for (const [name, key] of [["an OpenSSH public key line", sshLine], ["a PEM block after a label", labelled]]) {
    it(`refuses ${name} as an HS secret`, async () => {
      const r = await run("verify", forged(key), { key });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.message).toContain("algorithm confusion");
    });
  }
});
