import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ops, type CertView } from "../../src/ops/cert";
import { detectors } from "../../src/detect/cert";
import { fromBase64 } from "../../src/core/bytes";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = (s: string | Uint8Array) => ops.inspect.run(s, {}, ctx);

// Made with OpenSSL for these tests: a P-256 root and a leaf it signed.
const LEAF = `-----BEGIN CERTIFICATE-----
MIICLzCCAdagAwIBAgIJANtI5n4R5wwmMAoGCCqGSM49BAMCMEUxCzAJBgNVBAYT
AkdCMRYwFAYDVQQKDA1Db2xsZXQgU2FtcGxlMR4wHAYDVQQDDBVDb2xsZXQgU2Ft
cGxlIFJvb3QgQ0EwHhcNMjYxMjIxMjAyOTEwWhcNMzUwMzA5MjAyOTEwWjA+MQsw
CQYDVQQGEwJHQjEWMBQGA1UECgwNQ29sbGV0IFNhbXBsZTEXMBUGA1UEAwwOY29s
bGV0LmV4YW1wbGUwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAAQTISgsy8FG7wuJ
xQL6Icf4UbjAFlvyGUu2zYQa1w4h2AC9jx03Op3mtbDs877h0kXS6IJJ+wfjGpPd
ZrNATBbQo4G1MIGyMDMGA1UdEQQsMCqCDmNvbGxldC5leGFtcGxlghJ3d3cuY29s
bGV0LmV4YW1wbGWHBMAAAgowDgYDVR0PAQH/BAQDAgeAMB0GA1UdJQQWMBQGCCsG
AQUFBwMBBggrBgEFBQcDAjAMBgNVHRMBAf8EAjAAMB8GA1UdIwQYMBaAFGXy2z9q
/yFJ4UBuc6RXpDn6c61zMB0GA1UdDgQWBBR9zFo7ia4UCzo9rCzmWzfey7AUNzAK
BggqhkjOPQQDAgNHADBEAiAxjMZDeoV/H3IyAKYaODGfY10Q6hzrXmFqwKJFfIfj
WgIgWF9AXZEK1SmXHm8sa6CHtz7wZKLsTAbhZkg3vU1RAeM=
-----END CERTIFICATE-----
`;
const ROOT = `-----BEGIN CERTIFICATE-----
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
-----END CERTIFICATE-----
`;
const CSR = `-----BEGIN CERTIFICATE REQUEST-----
MIH6MIGgAgEAMD4xCzAJBgNVBAYTAkdCMRYwFAYDVQQKDA1Db2xsZXQgU2FtcGxl
MRcwFQYDVQQDDA5jb2xsZXQuZXhhbXBsZTBZMBMGByqGSM49AgEGCCqGSM49AwEH
A0IABBMhKCzLwUbvC4nFAvohx/hRuMAWW/IZS7bNhBrXDiHYAL2PHTc6nea1sOzz
vuHSRdLogkn7B+Mak91ms0BMFtCgADAKBggqhkjOPQQDAgNJADBGAiEAtT1llFoq
mFCb/tmLwQ+Ry39mJLYRnUKvFTUFZa+g+L8CIQDu1had8bTct19a2OWbxHG92Y1l
DR9R4YLzqX8gXPsTIA==
-----END CERTIFICATE REQUEST-----
`;

const view = (r: Awaited<ReturnType<typeof run>>) => (r.ok ? (r.view as CertView) : null);
const field = (v: CertView | null, i: number, k: string) => v?.items[i].fields.find(([a]) => a === k)?.[1];

describe("cert.inspect", () => {
  it("reads a leaf certificate's fields and fingerprints (checked against openssl x509)", async () => {
    const v = view(await run(LEAF));
    expect(v?.items[0].title).toBe("Certificate 1: collet.example");
    expect(field(v, 0, "Subject")).toBe("C=GB, O=Collet Sample, CN=collet.example");
    expect(field(v, 0, "Names (SAN)")).toBe("DNS:collet.example, DNS:www.collet.example, IP:192.0.2.10");
    expect(field(v, 0, "Valid until")).toBe("2035-03-09T20:29:10Z");
    expect(field(v, 0, "Serial number")).toBe("DB:48:E6:7E:11:E7:0C:26");
    expect(field(v, 0, "Signature algorithm")).toBe("ECDSA with SHA-256");
    expect(field(v, 0, "Public key")).toBe("EC P-256");
    expect(field(v, 0, "Key usage")).toBe("digitalSignature (critical)");
    expect(field(v, 0, "Extended key usage")).toBe("TLS server, TLS client");
    expect(field(v, 0, "Basic constraints")).toBe("Not a CA");
    expect(field(v, 0, "SHA-256 fingerprint")).toBe("1B:78:FB:CF:EE:6C:06:F4:96:7E:D0:8F:98:29:F0:77:5E:9A:37:67:78:40:4B:4A:F7:03:CA:DA:E9:79:46:6E");
    expect(field(v, 0, "SHA-1 fingerprint")).toBe("30:E3:C2:37:62:FA:3D:6D:5E:C8:94:8B:21:8D:1B:40:27:BE:57:C4");
    expect(v?.items[0].badge?.tone).toBe("good");
    expect(v?.items[0].badge?.text).toMatch(/^[\d,]+ days left$/);
    expect(v?.items[0].asn1).toContain("OBJECT IDENTIFIER 2.5.29.17 (subjectAltName)");
    expect(v?.items[0].asn1).toContain("OCTET STRING 44 bytes, encapsulates:");
  });

  it("says whether each issuer matches the next subject, without claiming trust", async () => {
    const v = view(await run(LEAF + ROOT));
    expect(v?.items).toHaveLength(2);
    expect(v?.chain).toEqual([{ text: "Certificate 1's issuer matches certificate 2's subject, and the key IDs match.", tone: "good" }]);
    expect(field(v, 1, "Basic constraints")).toBe("CA, path length 0");
    expect(v?.items[1].notes[0]).toContain("self-issued");
    const wrong = view(await run(ROOT + LEAF));
    expect(wrong?.chain[0].tone).toBe("bad");
  });

  it("reads DER bytes and headerless Base64", async () => {
    const der = fromBase64(LEAF.replace(/-----[A-Z ]+-----/g, ""));
    expect(view(await run(der))?.items[0].kind).toBe("Certificate");
    expect(view(await run(LEAF.replace(/-----[A-Z ]+-----/g, "")))?.items[0].kind).toBe("Certificate");
  });

  it("reads a CSR and checks its self-signature", async () => {
    const v = view(await run(CSR));
    expect(v?.items[0].kind).toBe("Certificate signing request");
    expect(field(v, 0, "Self-signature")).toBe("valid (signed by the key it contains)");
    expect(field(v, 0, "Signature algorithm")).toBe("ECDSA with SHA-256");
  });

  it("names keys, including private ones, and RSA sizes", async () => {
    const k = generateKeyPairSync("rsa", { modulusLength: 3072, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    const v = view(await run(k.publicKey + k.privateKey));
    expect(field(v, 0, "Key")).toBe("RSA 3072-bit, exponent 65537");
    expect(v?.items[1].kind).toBe("Private key");
    expect(field(v, 1, "Key")).toBe("RSA 3072-bit");
    expect(v?.items[1].notes[0]).toContain("secret");
  });

  it("explains input it cannot read", async () => {
    expect(await run("")).toMatchObject({ ok: false, error: { message: expect.stringContaining("Paste a certificate") } });
    expect(await run("hello there")).toMatchObject({ ok: false, error: { message: expect.stringContaining("not valid DER") } });
    expect(await run("hello, there")).toMatchObject({ ok: false, error: { message: expect.stringContaining("not PEM") } });
    expect(await run("-----BEGIN CERTIFICATE-----\nMIIBxjCCAWygAwIBAgIJ\n-----END CERTIFICATE-----")).toMatchObject({ ok: false, error: { message: expect.stringContaining("not valid DER") } });
  });

  it("keeps view data structured-clone safe", async () => {
    const r = await run(LEAF + ROOT);
    expect(() => structuredClone(r)).not.toThrow();
  });
});

describe("cert detector", () => {
  const d = detectors[0];
  it("is certain for certificates and gives days left", () => {
    expect(d.test(LEAF.trim())).toEqual({ summary: expect.stringMatching(/^X\.509 certificate, expires in \d+ years$/), certain: true });
    expect(d.test((LEAF + ROOT).trim())?.summary).toMatch(/^PEM chain of 2 certificates, first expires/);
    expect(d.test(CSR.trim())).toEqual({ summary: "Certificate signing request (CSR)", certain: true });
  });
  it("is never certain for a private key", () => {
    expect(d.test("-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----")?.certain).toBe(false);
    expect(d.test("-----BEGIN RSA PRIVATE KEY-----")?.certain).toBe(false);
  });
});

describe("cert hostile input", () => {
  it("stops the ASN.1 tree at 64 levels instead of overflowing the stack", async () => {
    const { asn1Tree } = await import("../../src/ops/cert");
    let der = new Uint8Array([5, 0]);
    for (let i = 0; i < 5000; i++) {
      const len = der.length;
      const head = len < 128 ? [0x30, len] : len < 256 ? [0x30, 0x81, len] : [0x30, 0x82, len >> 8, len & 255];
      const next = new Uint8Array(head.length + len);
      next.set(head);
      next.set(der, head.length);
      der = next;
      if (der.length > 60000) break;
    }
    expect(asn1Tree(der)).toContain("nested more than 64 levels");
  });
});
