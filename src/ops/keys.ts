import type { Op, Opts, Result } from "../core/types";
import { fail, ok } from "../core/types";
import { fromBase64, toBase64, utf8 } from "../core/bytes";
import { SSH_CURVE, concat, describeJwk, publicJwk, sshFingerprint, sshMpint, sshPublicBlob, sshPublicLine, sshString, thumbprint, tidy, toPem, u32, type Jwk } from "./jwk";

// Key pairs from WebCrypto, written as PKCS#8 / SPKI PEM, JWK, or OpenSSH's own formats.

const ALGS: Record<string, { label: string; params: RsaHashedKeyGenParams | EcKeyGenParams | Algorithm; usages: KeyUsage[] }> = {
  "rsa-2048": { label: "RSA 2048", params: { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, usages: ["sign", "verify"] },
  "rsa-3072": { label: "RSA 3072", params: { name: "RSASSA-PKCS1-v1_5", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, usages: ["sign", "verify"] },
  "rsa-4096": { label: "RSA 4096", params: { name: "RSASSA-PKCS1-v1_5", modulusLength: 4096, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, usages: ["sign", "verify"] },
  p256: { label: "P-256", params: { name: "ECDSA", namedCurve: "P-256" }, usages: ["sign", "verify"] },
  p384: { label: "P-384", params: { name: "ECDSA", namedCurve: "P-384" }, usages: ["sign", "verify"] },
  ed25519: { label: "Ed25519", params: { name: "Ed25519" }, usages: ["sign", "verify"] },
  x25519: { label: "X25519", params: { name: "X25519" }, usages: ["deriveBits"] },
};

const lines70 = (label: string, d: Uint8Array) => `-----BEGIN ${label}-----\n${toBase64(d).replace(/.{70}(?=.)/g, "$&\n")}\n-----END ${label}-----\n`;

/** OpenSSH's unencrypted private key format (PROTOCOL.key in the OpenSSH sources). */
export function opensshPrivate(j: Jwk, comment: string): string {
  const pub = sshPublicBlob(publicJwk(j));
  if (!pub) throw new Error(`OpenSSH has no format for ${describeJwk(j)}`);
  const b = (k: string) => fromBase64(String(j[k]));
  let key: Uint8Array;
  if (j.kty === "RSA") key = concat(sshString("ssh-rsa"), sshMpint(b("n")), sshMpint(b("e")), sshMpint(b("d")), sshMpint(b("qi")), sshMpint(b("p")), sshMpint(b("q")));
  else if (j.kty === "EC") key = concat(sshString(pub.type), sshString(SSH_CURVE[j.crv!]), sshString(concat(new Uint8Array([4]), b("x"), b("y"))), sshMpint(b("d")));
  else key = concat(sshString("ssh-ed25519"), sshString(b("x")), sshString(concat(b("d"), b("x"))));
  const check = crypto.getRandomValues(new Uint8Array(4));
  let body = concat(check, check, key, sshString(comment));
  const pad: number[] = [];
  for (let i = 1; (body.length + pad.length) % 8; i++) pad.push(i);
  body = concat(body, new Uint8Array(pad));
  const blob = concat(utf8("openssh-key-v1\0"), sshString("none"), sshString("none"), sshString(""), u32(1), sshString(pub.blob), sshString(body));
  return lines70("OPENSSH PRIVATE KEY", blob);
}

async function generate(o: Opts): Promise<Result> {
  const id = String(o.algorithm ?? "ed25519");
  const a = ALGS[id];
  if (!a) return fail(`Unknown key type “${id}”.`);
  const comment = String(o.comment ?? "").trim();
  if (/[\r\n]/.test(comment)) return fail("The comment must be one line.");
  const format = String(o.format ?? "pem");
  if (format === "openssh" && id === "x25519") return fail("OpenSSH has no X25519 key type. Choose PEM or JWK for X25519.");
  let pair: CryptoKeyPair;
  try {
    pair = (await crypto.subtle.generateKey(a.params, true, a.usages)) as CryptoKeyPair;
  } catch (e) {
    return fail(`This browser could not generate a ${a.label} key: ${(e as Error).message}`, { hint: "Ed25519 and X25519 need a current browser (Chrome 137, Firefox 129, Safari 17 or later)." });
  }
  const priv = tidy((await crypto.subtle.exportKey("jwk", pair.privateKey)) as Record<string, unknown>);
  const pub = publicJwk(priv);
  const kid = await thumbprint(pub);
  const ssh = sshPublicBlob(pub);
  const stats: [string, string][] = [["Key", `${a.label}`], ["JWK thumbprint", kid]];
  if (ssh) stats.push(["OpenSSH fingerprint", await sshFingerprint(ssh.blob)]);
  const notes: string[] = [];
  const warnings = ["The private key is in the output. Copy it somewhere only you can read, then clear this page. Collet does not keep it."];
  if (id.startsWith("rsa")) notes.push("The key is generated for signing (RS256). The same RSA key can be imported for RSA-OAEP encryption.");
  if (id === "x25519") notes.push("X25519 keys are for key agreement (ECDH), not signatures.");

  let out: string;
  if (format === "jwk") {
    out = JSON.stringify({ private: { ...priv, kid }, public: { ...pub, kid } }, null, 2);
  } else if (format === "openssh") {
    out = `${opensshPrivate(priv, comment)}\n${sshPublicLine(pub, comment)}\n`;
    warnings.push("The private key is not protected by a passphrase. Add one with: ssh-keygen -p -f <file>");
  } else {
    const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
    const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
    const line = sshPublicLine(pub, comment);
    out = `${toPem("PRIVATE KEY", pkcs8)}\n${toPem("PUBLIC KEY", spki)}${line ? `\n${line}\n` : ""}`;
  }
  return ok(out, { lang: format === "jwk" ? "json" : undefined, stats, notes, warnings, filename: format === "jwk" ? "keypair.jwk.json" : format === "openssh" ? `id_${id.replace(/-\d+$/, "").replace(/^p(\d+)$/, "ecdsa")}` : "keypair.pem" });
}

export const ops: Record<string, Op> = {
  generate: { label: "Generate a key pair", in: "none", out: "text", cost: "run", run: (_i, o) => generate(o) },
};
