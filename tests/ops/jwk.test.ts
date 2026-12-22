import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ops, fromOpenSsh, sshPublicLine } from "../../src/ops/jwk";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = (op: string, s: string, o = {}) => ops[op].run(s, o, ctx);

// RFC 7638 section 3.1
const RFC7638 = {
  kty: "RSA",
  n: "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw",
  e: "AQAB",
  alg: "RS256",
  kid: "2011-04-29",
};

const EC_PUB = `-----BEGIN PUBLIC KEY-----
MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEEyEoLMvBRu8LicUC+iHH+FG4wBZb
8hlLts2EGtcOIdgAvY8dNzqd5rWw7PO+4dJF0uiCSfsH4xqT3WazQEwW0A==
-----END PUBLIC KEY-----`;

describe("jwk.thumbprint", () => {
  it("matches the RFC 7638 example", async () => {
    const r = await run("thumbprint", JSON.stringify(RFC7638));
    expect(r.ok && r.out).toBe("NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs");
  });
  it("is the same for the key's PEM form", async () => {
    const pem = await run("convert", JSON.stringify(RFC7638));
    expect(pem.ok && pem.out).toContain("-----BEGIN PUBLIC KEY-----");
    const r = await run("thumbprint", pem.ok ? String(pem.out) : "");
    expect(r.ok && r.out).toBe("NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs");
  });
});

describe("jwk.convert", () => {
  it("turns an EC SPKI PEM into a JWK and back to the same PEM", async () => {
    const r = await run("convert", EC_PUB);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const j = JSON.parse(String(r.out));
    expect(j).toMatchObject({ kty: "EC", crv: "P-256" });
    expect(Object.keys(j)).toEqual(["kty", "crv", "x", "y"]);
    expect(r.stats?.[0]).toEqual(["Key", "EC P-256 public key"]);
    const back = await run("convert", String(r.out));
    expect(back.ok && String(back.out).trim()).toBe(EC_PUB);
  });

  it("notes the JWK members PEM drops and adds kid on request", async () => {
    const r = await run("convert", JSON.stringify(RFC7638));
    expect(r.ok && r.warnings?.join(" ")).toContain("alg, kid");
    const k = await run("convert", EC_PUB, { kid: true });
    expect(k.ok && JSON.parse(String(k.out)).kid).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("re-wraps PKCS#1 RSA and SEC1 EC private keys", async () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "pkcs1", format: "pem" } });
    expect(rsa.privateKey).toContain("BEGIN RSA PRIVATE KEY");
    const a = await run("convert", rsa.privateKey);
    expect(a.ok && JSON.parse(String(a.out))).toMatchObject({ kty: "RSA", e: "AQAB" });
    expect(a.ok && a.notes?.join(" ")).toContain("PKCS#1");
    const pub = await run("convert", rsa.publicKey);
    expect(pub.ok && pub.stats?.[0][1]).toBe("RSA 2048-bit public key");

    const ec = generateKeyPairSync("ec", { namedCurve: "P-384", privateKeyEncoding: { type: "sec1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const b = await run("convert", ec.privateKey);
    expect(b.ok && JSON.parse(String(b.out))).toMatchObject({ kty: "EC", crv: "P-384" });
    expect(b.ok && JSON.parse(String(b.out)).d).toBeTruthy();
  });

  it("writes PKCS#1 for RSA when asked, round-tripping with Node", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const j = await run("convert", privateKey);
    const back = await run("convert", j.ok ? String(j.out) : "", { pem: "pkcs1" });
    expect(back.ok && back.out).toContain("-----BEGIN RSA PRIVATE KEY-----");
    const again = await run("convert", back.ok ? String(back.out) : "");
    expect(again.ok && again.out).toBe(j.ok && j.out);
  });

  it("reads Ed25519 and X25519 keys and a JWK set", async () => {
    const ed = generateKeyPairSync("ed25519", { privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const x = generateKeyPairSync("x25519", { privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const r = await run("convert", ed.publicKey + x.publicKey);
    expect(r.ok).toBe(true);
    const set = JSON.parse(r.ok ? String(r.out) : "{}");
    expect(set.keys.map((k: { crv: string }) => k.crv)).toEqual(["Ed25519", "X25519"]);
    const pems = await run("convert", JSON.stringify(set));
    expect(pems.ok && String(pems.out).match(/BEGIN PUBLIC KEY/g)?.length).toBe(2);
  });

  it("reads the public key out of a certificate", async () => {
    const cert = `-----BEGIN CERTIFICATE-----
MIIBxjCCAWygAwIBAgIJAP3gVXFpUE2OMAoGCCqGSM49BAMCMEUxCzAJBgNVBAYT
AkdCMRYwFAYDVQQKDA1Db2xsZXQgU2FtcGxlMR4wHAYDVQQDDBVDb2xsZXQgU2Ft
cGxlIFJvb3QgQ0EwHhcNMjYxMjIxMjAyOTEwWhcNMzYxMjE4MjAyOTEwWjBFMQsw
CQYDVQQGEwJHQjEWMBQGA1UECgwNQ29sbGV0IFNhbXBsZTEeMBwGA1UEAwwVQ29s
bGV0IFNhbXBsZSBSb290IENBMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEIAac
0Jl1eA2Ln3Tad1DWv4gUcM1gpNepPjID3ixmF5wShjQuJinTBCrijh8OP32q7sWi
ZAMnaEnVXk80vWJTZ6NFMEMwEgYDVR0TAQH/BAgwBgEB/wIBADAOBgNVHQ8BAf8E
BAMCAQYwHQYDVR0OBBYEFGXy2z9q/yFJ4UBuc6RXpDn6c61zMAoGCCqGSM49BAMC
A0gAMEUCIBQUFz0BXeADdjH7CCvpA+yibOCnlb245hbMlggl3iI0AiEA0xU3gTrT
nvw/uPgUlQ/sq0tKubrP1VH6U3HWI8fEEKM=
-----END CERTIFICATE-----`;
    const r = await run("convert", cert);
    expect(r.ok && JSON.parse(String(r.out))).toMatchObject({ kty: "EC", crv: "P-256" });
  });

  it("explains keys it cannot read", async () => {
    const empty = await run("convert", "  ");
    expect(!empty.ok && empty.error.message).toContain("Paste a key");
    const enc = await run("convert", "-----BEGIN ENCRYPTED PRIVATE KEY-----\nMIIB\n-----END ENCRYPTED PRIVATE KEY-----");
    expect(!enc.ok && enc.error.message).toContain("encrypted");
    const oct = await run("convert", '{"kty":"oct","k":"AyM1SysPpbyDfgZld3umj1qzKObwVMkoqQ-EstJQLr_T"}');
    expect(!oct.ok && oct.error.message).toContain("symmetric");
    const k1 = generateKeyPairSync("ec", { namedCurve: "secp256k1", publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    const s = await run("convert", k1.publicKey);
    expect(!s.ok && s.error.message).toContain("secp256k1");
    const bad = await run("convert", "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKo\n-----END PUBLIC KEY-----");
    expect(!bad.ok && bad.error.message).toMatch(/not valid DER/);
    const json = await run("convert", "{nope");
    expect(!json.ok && json.error.message).toContain("not valid JSON");
  });
});

describe("jwk.public", () => {
  it("derives the public key from a private PEM and adds the OpenSSH line", async () => {
    const ed = generateKeyPairSync("ed25519", { privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const r = await run("public", ed.privateKey);
    expect(r.ok && r.out).toContain(ed.publicKey.trim());
    expect(r.ok && r.out).toMatch(/\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAA/);
  });
  it("drops private members from a JWK and keeps kid", async () => {
    const r = await run("public", JSON.stringify({ kty: "OKP", crv: "Ed25519", x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo", d: "nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A", kid: "a" }));
    expect(r.ok && JSON.parse(String(r.out))).toEqual({ kty: "OKP", crv: "Ed25519", x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo", kid: "a" });
  });
});

describe("OpenSSH public keys", () => {
  it("round-trips RSA, ECDSA and Ed25519 through the OpenSSH encoder and matches Node's export", async () => {
    for (const [type, opts] of [["rsa", { modulusLength: 2048 }], ["ec", { namedCurve: "P-256" }], ["ed25519", {}]] as const) {
      const k = generateKeyPairSync(type as "rsa", { ...(opts as { modulusLength: number }), publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
      const r = await run("convert", k.publicKey);
      const jwk = JSON.parse(r.ok ? String(r.out) : "{}");
      const line = sshPublicLine(jwk)!;
      expect(fromOpenSsh(line)).toEqual(jwk);
      const back = await run("public", line);
      expect(back.ok && back.out).toContain(k.publicKey.trim());
    }
  });
});

describe("jwk detector", () => {
  it("is certain for public JWKs and sets, never for private ones", async () => {
    const { detectors } = await import("../../src/detect/jwk");
    const d = detectors[0];
    expect(d.test(JSON.stringify(RFC7638))).toEqual({ summary: "JWK, RSA public key", certain: true });
    expect(d.test(JSON.stringify({ keys: [RFC7638, RFC7638] }))).toEqual({ summary: "JWK set with 2 keys", certain: true });
    expect(d.test('{"kty":"EC","crv":"P-256","x":"a","y":"b","d":"c"}')).toEqual({ summary: "JWK, EC P-256 private key", certain: false });
    expect(d.test('{"keys":[]}')).toBeNull();
    expect(d.test('{"name":"kty"}')).toBeNull();
  });
});
