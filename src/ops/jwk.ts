import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { fromBase64, toBase64, utf8 } from "../core/bytes";
import { DerError, content, kids, oidString, pemBlocks, root, whole } from "../detect/cert";

// PEM, JWK and OpenSSH public keys, converted through WebCrypto. Shared with the jwt, keys and cert ops.

export type Jwk = Record<string, unknown> & { kty: string; crv?: string; n?: string; e?: string; x?: string; y?: string; d?: string; k?: string };

/** An expected problem with the key the person gave. Ops turn it into `fail`. */
export class KeyError extends Error {
  constructor(message: string, readonly hint?: string) {
    super(message);
  }
}

// ---- DER writing ----

export function der(tag: number, ...parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const head = len < 128 ? [tag, len] : len < 256 ? [tag, 0x81, len] : len < 65536 ? [tag, 0x82, len >> 8, len & 255] : [tag, 0x83, len >> 16, (len >> 8) & 255, len & 255];
  const out = new Uint8Array(head.length + len);
  out.set(head);
  let at = head.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function oidBytes(oid: string): Uint8Array {
  const n = oid.split(".").map(Number);
  const out: number[] = [];
  for (const v of [n[0] * 40 + n[1], ...n.slice(2)]) {
    const chunk = [v & 127];
    for (let x = Math.floor(v / 128); x > 0; x = Math.floor(x / 128)) chunk.unshift((x & 127) | 128);
    out.push(...chunk);
  }
  return der(0x06, new Uint8Array(out));
}

const NULL = new Uint8Array([5, 0]);
const OID = {
  rsa: "1.2.840.113549.1.1.1",
  pss: "1.2.840.113549.1.1.10",
  ec: "1.2.840.10045.2.1",
  ed25519: "1.3.101.112",
  x25519: "1.3.101.110",
  ed448: "1.3.101.113",
  x448: "1.3.101.111",
};
const CURVES: Record<string, string> = { "1.2.840.10045.3.1.7": "P-256", "1.3.132.0.34": "P-384", "1.3.132.0.35": "P-521" };
const CURVE_OID: Record<string, string> = Object.fromEntries(Object.entries(CURVES).map(([o, c]) => [c, o]));
const OTHER_CURVES: Record<string, string> = { "1.3.132.0.10": "secp256k1", "1.3.36.3.3.2.8.1.1.7": "brainpoolP256r1", "1.3.36.3.3.2.8.1.1.11": "brainpoolP384r1" };

export const toPem = (label: string, d: Uint8Array) => `-----BEGIN ${label}-----\n${toBase64(d).replace(/.{64}(?=.)/g, "$&\n")}\n-----END ${label}-----\n`;
export const b64u = (b: Uint8Array) => toBase64(b, true);

// ---- WebCrypto algorithms ----

interface Alg {
  params: RsaHashedImportParams | EcKeyImportParams | Algorithm;
  priv: KeyUsage[];
  pub: KeyUsage[];
}

const RSA: Alg = { params: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, priv: ["sign"], pub: ["verify"] };
const ec = (namedCurve: string): Alg => ({ params: { name: "ECDSA", namedCurve }, priv: ["sign"], pub: ["verify"] });
const okp = (name: string): Alg => (name.startsWith("X") ? { params: { name }, priv: ["deriveBits"], pub: [] } : { params: { name }, priv: ["sign"], pub: ["verify"] });

function algForOid(b: Uint8Array, algId: ReturnType<typeof root>): { alg: Alg; oid: string } {
  const [o, p] = kids(b, algId);
  const oid = oidString(content(b, o));
  if (oid === OID.rsa || oid === OID.pss) return { alg: RSA, oid };
  if (oid === OID.ec) {
    const curve = p && p.tag === 6 ? oidString(content(b, p)) : "";
    if (CURVES[curve]) return { alg: ec(CURVES[curve]), oid };
    if (OTHER_CURVES[curve]) throw new KeyError(`This is a ${OTHER_CURVES[curve]} key. Browsers' WebCrypto supports only P-256, P-384 and P-521 for EC keys.`);
    if (p && p.tag === 16) throw new KeyError("This EC key spells out its curve parameters instead of naming the curve. Re-export it with a named curve, for example: openssl ec -param_enc named_curve.");
    throw new KeyError(`Unknown EC curve ${curve || "(none given)"}.`);
  }
  const named: Record<string, string> = { [OID.ed25519]: "Ed25519", [OID.x25519]: "X25519", [OID.ed448]: "Ed448", [OID.x448]: "X448" };
  if (named[oid]) return { alg: okp(named[oid]), oid };
  throw new KeyError(`Unsupported key algorithm (OID ${oid}).`);
}

function algForJwk(j: Jwk): Alg {
  if (j.kty === "RSA") return RSA;
  if (j.kty === "EC") {
    if (!j.crv || !CURVE_OID[j.crv]) throw new KeyError(`EC curve “${j.crv ?? "(missing)"}” is not one WebCrypto supports (P-256, P-384, P-521).`);
    return ec(j.crv);
  }
  if (j.kty === "OKP") {
    if (!j.crv || !["Ed25519", "X25519", "Ed448", "X448"].includes(j.crv)) throw new KeyError(`OKP curve “${j.crv ?? "(missing)"}” is not supported.`);
    return okp(j.crv);
  }
  if (j.kty === "oct") throw new KeyError("This is a symmetric (oct) key. It has no PEM form: its secret is the k member, Base64url-encoded.");
  throw new KeyError(`Unknown key type “${j.kty}”.`);
}

const PRIVATE_MEMBERS = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"];
const ORDER = ["kty", "crv", "n", "e", "x", "y", "d", "p", "q", "dp", "dq", "qi"];
export const isPrivateJwk = (j: Jwk) => j.d !== undefined || j.k !== undefined;

/** Members in the usual order; WebCrypto's bookkeeping members (ext, key_ops) dropped. */
export function tidy(j: Record<string, unknown>, keep: Record<string, unknown> = {}): Jwk {
  const out: Record<string, unknown> = {};
  for (const k of ORDER) if (j[k] !== undefined) out[k] = j[k];
  for (const [k, v] of Object.entries(keep)) if (v !== undefined && !(k in out)) out[k] = v;
  return out as Jwk;
}

export function publicJwk(j: Jwk): Jwk {
  if (j.kty === "oct") throw new KeyError("A symmetric (oct) key has no public part.");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(j)) if (!PRIVATE_MEMBERS.includes(k) && k !== "key_ops") out[k] = v;
  return out as Jwk;
}

/** Imports a JWK into WebCrypto, extractable. Members WebCrypto would check against the algorithm are left out. */
export async function importJwk(j: Jwk): Promise<CryptoKey> {
  const alg = algForJwk(j);
  const bare = tidy(j);
  const priv = isPrivateJwk(j);
  try {
    return await crypto.subtle.importKey("jwk", bare as JsonWebKey, alg.params, true, priv ? alg.priv : alg.pub);
  } catch (e) {
    if (j.kty === "RSA" && priv && (!j.p || !j.q)) throw new KeyError("WebCrypto needs all of an RSA private key's members: n, e, d, p, q, dp, dq and qi.");
    throw new KeyError(`The browser could not import this ${describeJwk(j)}: ${(e as Error).message}`);
  }
}

export function bitLength(b: Uint8Array): number {
  let i = 0;
  while (i < b.length && b[i] === 0) i++;
  return i === b.length ? 0 : (b.length - i - 1) * 8 + (32 - Math.clz32(b[i]));
}

export function describeJwk(j: Jwk): string {
  const kind = isPrivateJwk(j) ? "private key" : "public key";
  if (j.kty === "RSA" && typeof j.n === "string") return `RSA ${bitLength(fromBase64(j.n))}-bit ${kind}`;
  if (j.kty === "oct") return `symmetric key (${typeof j.k === "string" ? fromBase64(j.k).length * 8 : "?"} bits)`;
  return `${j.kty === "EC" ? "EC " : ""}${j.crv ?? j.kty} ${kind}`;
}

// ---- PEM and DER to JWK ----

export interface KeyItem {
  jwk: Jwk;
  /** Where it came from, for notes: "PEM PRIVATE KEY", "certificate", "OpenSSH". */
  from: string;
  notes: string[];
  warnings?: string[];
}

function pkcs8(b: Uint8Array): { der: Uint8Array; alg: Alg; warnings: string[] } {
  const k = kids(b, root(b));
  if (k.length < 3 || k[0].tag !== 2 || k[1].tag !== 16 || k[2].tag !== 4) throw new KeyError("This is not a PKCS#8 private key structure.");
  const { alg, oid } = algForOid(b, k[1]);
  if (oid !== OID.pss) return { der: b, alg, warnings: [] };
  const algId = der(0x30, oidBytes(OID.rsa), NULL);
  return { der: der(0x30, whole(b, k[0]), algId, ...k.slice(2).map((t) => whole(b, t))), alg, warnings: ["The key was marked RSASSA-PSS. A JWK has no place for the PSS parameters, so it is shown as a plain RSA key."] };
}

function spki(b: Uint8Array): { der: Uint8Array; alg: Alg; warnings: string[] } {
  const k = kids(b, root(b));
  if (k.length !== 2 || k[0].tag !== 16 || k[1].tag !== 3) throw new KeyError("This is not a SubjectPublicKeyInfo structure.");
  const { alg, oid } = algForOid(b, k[0]);
  if (oid !== OID.pss) return { der: b, alg, warnings: [] };
  return { der: der(0x30, der(0x30, oidBytes(OID.rsa), NULL), whole(b, k[1])), alg, warnings: ["The key was marked RSASSA-PSS. A JWK has no place for the PSS parameters, so it is shown as a plain RSA key."] };
}

/** The SubjectPublicKeyInfo inside a certificate or a CSR. */
export function spkiOf(b: Uint8Array, kind: "cert" | "csr"): Uint8Array {
  const info = kids(b, root(b))[0];
  const k = kids(b, info);
  if (kind === "csr") return whole(b, k[2]);
  const off = k[0].cls === 2 && k[0].tag === 0 ? 1 : 0;
  return whole(b, k[5 + off]);
}

/** PKCS#1 RSAPrivateKey to PKCS#8. */
export const rsaPkcs1ToPkcs8 = (b: Uint8Array) => der(0x30, new Uint8Array([2, 1, 0]), der(0x30, oidBytes(OID.rsa), NULL), der(0x04, b));
/** PKCS#1 RSAPublicKey to SPKI. */
export const rsaPkcs1ToSpki = (b: Uint8Array) => der(0x30, der(0x30, oidBytes(OID.rsa), NULL), der(0x03, new Uint8Array([0]), b));

/** SEC1 ECPrivateKey to PKCS#8. The curve comes from the key's own parameters field. */
export function sec1ToPkcs8(b: Uint8Array): Uint8Array {
  const k = kids(b, root(b));
  const params = k.find((t) => t.cls === 2 && t.tag === 0);
  if (!params) throw new KeyError("This EC PRIVATE KEY does not name its curve, so it cannot be converted on its own.");
  const curve = kids(b, params)[0];
  if (curve.tag !== 6) throw new KeyError("This EC key spells out its curve parameters instead of naming the curve. Re-export it with: openssl ec -param_enc named_curve.");
  return der(0x30, new Uint8Array([2, 1, 0]), der(0x30, oidBytes(OID.ec), whole(b, curve)), der(0x04, b));
}

async function fromPkcs8(b: Uint8Array): Promise<{ jwk: Jwk; notes: string[]; warnings: string[] }> {
  const p = pkcs8(b);
  const key = await crypto.subtle.importKey("pkcs8", p.der as BufferSource, p.alg.params, true, p.alg.priv).catch((e: Error) => {
    throw new KeyError(`The browser could not import this private key: ${e.message}`);
  });
  return { jwk: tidy((await crypto.subtle.exportKey("jwk", key)) as Record<string, unknown>), notes: [], warnings: p.warnings };
}

async function fromSpki(b: Uint8Array): Promise<{ jwk: Jwk; notes: string[]; warnings: string[] }> {
  const p = spki(b);
  const key = await crypto.subtle.importKey("spki", p.der as BufferSource, p.alg.params, true, p.alg.pub).catch((e: Error) => {
    throw new KeyError(`The browser could not import this public key: ${e.message}`);
  });
  return { jwk: tidy((await crypto.subtle.exportKey("jwk", key)) as Record<string, unknown>), notes: [], warnings: p.warnings };
}

const ENCRYPTED_HINT = "Decrypt it first, for example: openssl pkey -in key.pem -out plain.pem";

/** Every key in PEM text, OpenSSH public key lines or a JWK / JWKS. */
export async function readKeys(text: string): Promise<KeyItem[]> {
  const t = text.trim();
  if (!t) throw new KeyError("Paste a key: PEM, JWK, JWK set or an OpenSSH public key line.");
  if (t.startsWith("{")) return readJwkText(t);
  if (/^(ssh-|ecdsa-sha2-)/.test(t)) return t.split(/\r?\n/).filter((l) => l.trim()).map((l) => ({ jwk: fromOpenSsh(l), from: "OpenSSH public key", notes: [] }));
  let blocks;
  try {
    blocks = pemBlocks(t);
  } catch (e) {
    throw new KeyError((e as Error).message);
  }
  if (!blocks.length) throw new KeyError("No PEM block found. A PEM key starts with a line like -----BEGIN PUBLIC KEY-----.");
  const out: KeyItem[] = [];
  for (const blk of blocks) {
    const from = `PEM ${blk.label}`;
    if (blk.headers.some((h) => /ENCRYPTED/i.test(h)) || blk.label === "ENCRYPTED PRIVATE KEY") throw new KeyError("This private key is encrypted with a passphrase.", ENCRYPTED_HINT);
    try {
      switch (blk.label) {
        case "PRIVATE KEY":
          out.push({ ...(await fromPkcs8(blk.der)), from });
          break;
        case "RSA PRIVATE KEY": {
          const r = await fromPkcs8(rsaPkcs1ToPkcs8(blk.der));
          out.push({ ...r, from, notes: ["Read as PKCS#1 (the older RSA-only format) and re-wrapped as PKCS#8."] });
          break;
        }
        case "EC PRIVATE KEY": {
          const r = await fromPkcs8(sec1ToPkcs8(blk.der));
          out.push({ ...r, from, notes: ["Read as SEC1 (the older EC-only format) and re-wrapped as PKCS#8."] });
          break;
        }
        case "PUBLIC KEY":
          out.push({ ...(await fromSpki(blk.der)), from });
          break;
        case "RSA PUBLIC KEY": {
          const r = await fromSpki(rsaPkcs1ToSpki(blk.der));
          out.push({ ...r, from, notes: ["Read as PKCS#1 (the older RSA-only format) and re-wrapped as SPKI."] });
          break;
        }
        case "CERTIFICATE":
          out.push({ ...(await fromSpki(spkiOf(blk.der, "cert"))), from: "certificate" });
          break;
        case "CERTIFICATE REQUEST":
        case "NEW CERTIFICATE REQUEST":
          out.push({ ...(await fromSpki(spkiOf(blk.der, "csr"))), from: "certificate request" });
          break;
        case "EC PARAMETERS":
          break;
        case "OPENSSH PRIVATE KEY":
          throw new KeyError("OpenSSH's own private key format is not read here.", "Convert it to PKCS#8 first: ssh-keygen -p -m PKCS8 -f key (this rewrites the file in place).");
        default:
          throw new KeyError(`A ${blk.label} block is not a key.`);
      }
    } catch (e) {
      if (e instanceof DerError) throw new KeyError(`The ${blk.label} block is not valid DER: ${e.message}`);
      throw e;
    }
  }
  if (!out.length) throw new KeyError("No key found: the text holds only EC PARAMETERS.");
  return out;
}

function readJwkText(t: string): KeyItem[] {
  let v: unknown;
  try {
    v = JSON.parse(t);
  } catch (e) {
    throw new KeyError(`This starts with “{” but is not valid JSON: ${(e as Error).message}`);
  }
  const check = (j: unknown, where: string): Jwk => {
    if (!j || typeof j !== "object" || typeof (j as Jwk).kty !== "string") throw new KeyError(`${where} has no “kty” member, so it is not a JWK.`);
    return j as Jwk;
  };
  const keys = (v as { keys?: unknown }).keys;
  if (Array.isArray(keys)) return keys.map((k, i) => ({ jwk: check(k, `Key ${i + 1} in the set`), from: "JWK set", notes: [] }));
  return [{ jwk: check(v, "The object"), from: "JWK", notes: [] }];
}

// ---- JWK to PEM ----

export async function jwkToPem(j: Jwk, style: "pkcs8" | "pkcs1" = "pkcs8"): Promise<{ pem: string; notes: string[] }> {
  const key = await importJwk(j);
  const priv = isPrivateJwk(j);
  const d = new Uint8Array(await crypto.subtle.exportKey(priv ? "pkcs8" : "spki", key));
  if (style === "pkcs1" && j.kty === "RSA") {
    const k = kids(d, root(d));
    const inner = priv ? content(d, k[2]) : content(d, k[1]).subarray(1);
    return { pem: toPem(priv ? "RSA PRIVATE KEY" : "RSA PUBLIC KEY", inner), notes: [] };
  }
  const notes = style === "pkcs1" ? ["PKCS#1 exists only for RSA keys, so this key is in PKCS#8 / SPKI form."] : [];
  return { pem: toPem(priv ? "PRIVATE KEY" : "PUBLIC KEY", d), notes };
}

// ---- OpenSSH public keys (RFC 4253 section 6.6, RFC 5656 section 3.1, RFC 8709 section 4) ----

export const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
export const sshString = (b: Uint8Array | string) => {
  const v = typeof b === "string" ? utf8(b) : b;
  const out = new Uint8Array(4 + v.length);
  out.set(u32(v.length));
  out.set(v, 4);
  return out;
};
/** RFC 4251 mpint for a non-negative big-endian integer: no leading zeros, plus one if the top bit is set. */
export const sshMpint = (b: Uint8Array) => {
  let i = 0;
  while (i < b.length && b[i] === 0) i++;
  const v = b.subarray(i);
  return sshString(v.length && v[0] & 128 ? new Uint8Array([0, ...v]) : v);
};
export const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

export const SSH_CURVE: Record<string, string> = { "P-256": "nistp256", "P-384": "nistp384", "P-521": "nistp521" };

/** The OpenSSH key type and public blob, or null for keys OpenSSH has no format for. */
export function sshPublicBlob(j: Jwk): { type: string; blob: Uint8Array } | null {
  if (j.kty === "RSA") return { type: "ssh-rsa", blob: concat(sshString("ssh-rsa"), sshMpint(fromBase64(j.e!)), sshMpint(fromBase64(j.n!))) };
  if (j.kty === "EC" && j.crv && SSH_CURVE[j.crv]) {
    const type = `ecdsa-sha2-${SSH_CURVE[j.crv]}`;
    return { type, blob: concat(sshString(type), sshString(SSH_CURVE[j.crv]), sshString(concat(new Uint8Array([4]), fromBase64(j.x!), fromBase64(j.y!)))) };
  }
  if (j.kty === "OKP" && j.crv === "Ed25519") return { type: "ssh-ed25519", blob: concat(sshString("ssh-ed25519"), sshString(fromBase64(j.x!))) };
  return null;
}

export function sshPublicLine(j: Jwk, comment = ""): string | null {
  const k = sshPublicBlob(j);
  return k ? `${k.type} ${toBase64(k.blob)}${comment ? ` ${comment}` : ""}` : null;
}

/** "SHA256:…" as ssh-keygen -l prints it. */
export async function sshFingerprint(blob: Uint8Array): Promise<string> {
  return `SHA256:${toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", blob as BufferSource)), false, false)}`;
}

export function fromOpenSsh(line: string): Jwk {
  const [type, b64] = line.trim().split(/\s+/);
  let blob: Uint8Array;
  try {
    blob = fromBase64(b64 ?? "");
  } catch {
    throw new KeyError("The OpenSSH key's Base64 part is broken.");
  }
  let at = 0;
  const next = () => {
    if (at + 4 > blob.length) throw new KeyError("The OpenSSH key ends early.");
    const n = ((blob[at] << 24) | (blob[at + 1] << 16) | (blob[at + 2] << 8) | blob[at + 3]) >>> 0;
    if (at + 4 + n > blob.length) throw new KeyError("The OpenSSH key ends early.");
    const v = blob.subarray(at + 4, at + 4 + n);
    at += 4 + n;
    return v;
  };
  const strip = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    return b.subarray(i);
  };
  const inner = new TextDecoder().decode(next());
  if (inner !== type) throw new KeyError(`The line says ${type} but the key inside is ${inner}.`);
  if (type === "ssh-rsa") {
    const e = strip(next());
    const n = strip(next());
    return { kty: "RSA", n: b64u(n), e: b64u(e) };
  }
  if (type === "ssh-ed25519") return { kty: "OKP", crv: "Ed25519", x: b64u(next()) };
  const m = /^ecdsa-sha2-nistp(256|384|521)$/.exec(type);
  if (m) {
    next();
    const q = next();
    const size = (q.length - 1) / 2;
    if (q[0] !== 4 || !Number.isInteger(size)) throw new KeyError("Only uncompressed ECDSA points are supported.");
    return { kty: "EC", crv: `P-${m[1]}`, x: b64u(q.subarray(1, 1 + size)), y: b64u(q.subarray(1 + size)) };
  }
  throw new KeyError(`OpenSSH key type ${type} is not supported. Supported: ssh-rsa, ecdsa-sha2-nistp256/384/521, ssh-ed25519.`);
}

// ---- RFC 7638 thumbprint ----

export async function thumbprint(j: Jwk, hash: "sha256" | "sha384" | "sha512" = "sha256"): Promise<string> {
  const { calculateJwkThumbprint } = await import("jose");
  try {
    return await calculateJwkThumbprint(j as never, hash);
  } catch (e) {
    throw new KeyError(`Cannot compute a thumbprint: ${(e as Error).message}`);
  }
}

const MEMBERS: Record<string, string> = { RSA: "e, kty, n", EC: "crv, kty, x, y", OKP: "crv, kty, x", oct: "k, kty" };

// ---- ops ----

async function guard(fn: () => Promise<Result>): Promise<Result> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof KeyError) return fail(e.message, e.hint ? { hint: e.hint } : {});
    throw e;
  }
}

const json = (v: unknown) => JSON.stringify(v, null, 2);
const isJwkInput = (t: string) => t.trim().startsWith("{");

async function convert(text: string, o: Opts): Promise<Result> {
  const items = await readKeys(text);
  const notes = items.flatMap((i) => i.notes);
  const warnings = items.flatMap((i) => i.warnings ?? []);
  const stats: [string, string][] = [];
  if (items.length === 1) stats.push(["Key", describeJwk(items[0].jwk)]);
  else stats.push(["Keys", String(items.length)]);
  if (isJwkInput(text)) {
    const pems: string[] = [];
    for (const it of items) {
      const r = await jwkToPem(it.jwk, o.pem === "pkcs1" ? "pkcs1" : "pkcs8");
      pems.push(r.pem);
      notes.push(...r.notes);
    }
    const dropped = [...new Set(items.flatMap((i) => Object.keys(i.jwk).filter((k) => !ORDER.includes(k))))];
    if (dropped.length) warnings.push(`PEM has no place for ${dropped.join(", ")}; they are not in the output.`);
    if (items.some((i) => isPrivateJwk(i.jwk))) warnings.push("The output holds a private key.");
    return ok(pems.join("\n"), { stats, notes: [...new Set(notes)], warnings: [...new Set(warnings)], filename: items.some((i) => isPrivateJwk(i.jwk)) ? "private-key.pem" : "public-key.pem" });
  }
  const jwks: Jwk[] = [];
  for (const it of items) {
    const tp = await thumbprint(it.jwk);
    jwks.push(o.kid ? tidy(it.jwk, { kid: tp }) : it.jwk);
    if (items.length === 1) stats.push(["Thumbprint (SHA-256)", tp]);
  }
  if (items.some((i) => isPrivateJwk(i.jwk))) warnings.push("The output holds a private key.");
  return ok(json(jwks.length === 1 ? jwks[0] : { keys: jwks }), { lang: "json", stats, notes: [...new Set(notes)], warnings: [...new Set(warnings)], filename: "key.jwk.json" });
}

async function publicOnly(text: string): Promise<Result> {
  const items = await readKeys(text);
  const pubs = items.map((i) => publicJwk(i.jwk));
  const notes = items.flatMap((i) => i.notes);
  const warnings = items.flatMap((i) => i.warnings ?? []);
  if (!items.some((i) => isPrivateJwk(i.jwk))) notes.push("The input already was a public key.");
  if (isJwkInput(text)) return ok(json(pubs.length === 1 ? pubs[0] : { keys: pubs }), { lang: "json", notes, warnings, filename: "public.jwk.json" });
  const pems: string[] = [];
  for (const p of pubs) pems.push((await jwkToPem(p)).pem);
  const ssh = pubs.map((p) => sshPublicLine(p)).filter(Boolean);
  return ok(pems.join("\n") + (ssh.length ? `\n${ssh.join("\n")}\n` : ""), {
    notes: ssh.length ? [...notes, "The last line is the same public key in OpenSSH form."] : notes,
    warnings,
    stats: [["Key", pubs.length === 1 ? describeJwk(pubs[0]) : `${pubs.length} keys`]],
    filename: "public-key.pem",
  });
}

async function thumbprints(text: string, o: Opts): Promise<Result> {
  const items = await readKeys(text);
  const hash = (["sha256", "sha384", "sha512"].includes(String(o.hash)) ? o.hash : "sha256") as "sha256" | "sha384" | "sha512";
  const lines: string[] = [];
  for (const it of items) lines.push(await thumbprint(it.jwk, hash));
  const kty = items[0].jwk.kty;
  return ok(lines.join("\n"), {
    stats: [["Members hashed", MEMBERS[kty] ?? "?"], ["Hash", hash.toUpperCase().replace("SHA", "SHA-")]],
    notes: items.length > 1 ? [`One thumbprint per key, in input order (${items.length} keys).`] : [],
  });
}

export const ops: Record<string, Op> = {
  convert: { label: "Convert between PEM and JWK", in: "text", out: "text", cost: "live", run: async (i, o) => guard(async () => convert(await asText(i), o)) },
  public: { label: "Public key from private key", in: "text", out: "text", cost: "live", run: async (i) => guard(async () => publicOnly(await asText(i))) },
  thumbprint: { label: "RFC 7638 JWK thumbprint", in: "text", out: "text", cost: "live", run: async (i, o) => guard(async () => thumbprints(await asText(i), o)) },
};
