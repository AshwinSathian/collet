import type { Op, Result } from "../core/types";
import { asBytes, fail, ok } from "../core/types";
import { fromBase64, fromUtf8, looksLikeText, toBase64, toHex } from "../core/bytes";
import { DerError, content, kids, oidString, pemBlocks, root, tlv, type Tlv } from "../detect/cert";
import { relTime } from "../detect/jwt";
import { bitLength, spkiOf, toPem } from "./jwk";

// Certificates, CSRs and keys, parsed with @peculiar/x509 and a small DER reader for the raw tree.
// Nothing here validates a chain or decides trust: it reports what the bytes say.

export type Tone = "good" | "warn" | "bad";
export interface Item {
  kind: string;
  title: string;
  fields: [string, string][];
  badge?: { text: string; tone: Tone };
  notes: string[];
  asn1: string;
  /** The item alone, as PEM, so one certificate of a chain can be copied. */
  pem?: string;
}
export interface CertView {
  items: Item[];
  chain: { text: string; tone: Tone }[];
}

/** tsyringe, which @peculiar/x509 uses, refuses to load without Reflect metadata. A small store is enough. */
function shimReflect() {
  type R = typeof Reflect & Record<string, unknown>;
  const r = Reflect as R;
  if (typeof r.getMetadata === "function") return;
  const store = new WeakMap<object, Map<unknown, unknown>>();
  const own = (k: unknown, t: object) => store.get(t)?.get(k);
  r.defineMetadata = (k: unknown, v: unknown, t: object) => {
    let m = store.get(t);
    if (!m) store.set(t, (m = new Map()));
    m.set(k, v);
  };
  r.getOwnMetadata = own;
  r.hasOwnMetadata = (k: unknown, t: object) => store.get(t)?.has(k) ?? false;
  r.getMetadata = (k: unknown, t: object) => {
    for (let o: object | null = t; o; o = Object.getPrototypeOf(o)) {
      const v = own(k, o);
      if (v !== undefined) return v;
    }
    return undefined;
  };
  r.hasMetadata = (k: unknown, t: object) => r.getMetadata !== undefined && (r.getMetadata as (k: unknown, t: object) => unknown)(k, t) !== undefined;
  r.metadata = (k: unknown, v: unknown) => (t: object) => (r.defineMetadata as (k: unknown, v: unknown, t: object) => void)(k, v, t);
}

async function x509() {
  shimReflect();
  return import("@peculiar/x509");
}

// ---- names for object identifiers ----

const OIDS: Record<string, string> = {
  "2.5.4.3": "commonName",
  "2.5.4.5": "serialNumber",
  "2.5.4.6": "countryName",
  "2.5.4.7": "localityName",
  "2.5.4.8": "stateOrProvinceName",
  "2.5.4.10": "organizationName",
  "2.5.4.11": "organizationalUnitName",
  "1.2.840.113549.1.9.1": "emailAddress",
  "1.2.840.113549.1.9.14": "extensionRequest",
  "2.5.29.14": "subjectKeyIdentifier",
  "2.5.29.15": "keyUsage",
  "2.5.29.17": "subjectAltName",
  "2.5.29.19": "basicConstraints",
  "2.5.29.31": "cRLDistributionPoints",
  "2.5.29.32": "certificatePolicies",
  "2.5.29.35": "authorityKeyIdentifier",
  "2.5.29.37": "extKeyUsage",
  "1.3.6.1.5.5.7.1.1": "authorityInfoAccess",
  "1.3.6.1.5.5.7.48.1": "ocsp",
  "1.3.6.1.5.5.7.48.2": "caIssuers",
  "1.3.6.1.4.1.11129.2.4.2": "signedCertificateTimestampList",
  "2.23.140.1.2.1": "domainValidated",
  "2.23.140.1.2.2": "organizationValidated",
  "1.2.840.113549.1.1.1": "rsaEncryption",
  "1.2.840.113549.1.1.5": "sha1WithRSAEncryption",
  "1.2.840.113549.1.1.10": "RSASSA-PSS",
  "1.2.840.113549.1.1.11": "sha256WithRSAEncryption",
  "1.2.840.113549.1.1.12": "sha384WithRSAEncryption",
  "1.2.840.113549.1.1.13": "sha512WithRSAEncryption",
  "1.2.840.113549.1.1.4": "md5WithRSAEncryption",
  "1.2.840.10045.2.1": "ecPublicKey",
  "1.2.840.10045.4.1": "ecdsa-with-SHA1",
  "1.2.840.10045.4.3.2": "ecdsa-with-SHA256",
  "1.2.840.10045.4.3.3": "ecdsa-with-SHA384",
  "1.2.840.10045.4.3.4": "ecdsa-with-SHA512",
  "1.2.840.10045.3.1.7": "P-256",
  "1.3.132.0.34": "P-384",
  "1.3.132.0.35": "P-521",
  "1.3.132.0.10": "secp256k1",
  "1.3.101.110": "X25519",
  "1.3.101.111": "X448",
  "1.3.101.112": "Ed25519",
  "1.3.101.113": "Ed448",
  "1.3.6.1.5.5.7.3.1": "serverAuth",
  "1.3.6.1.5.5.7.3.2": "clientAuth",
  "1.3.6.1.5.5.7.3.3": "codeSigning",
  "1.3.6.1.5.5.7.3.4": "emailProtection",
  "1.3.6.1.5.5.7.3.8": "timeStamping",
  "1.3.6.1.5.5.7.3.9": "OCSPSigning",
};

const EKU_NAMES: Record<string, string> = {
  "1.3.6.1.5.5.7.3.1": "TLS server",
  "1.3.6.1.5.5.7.3.2": "TLS client",
  "1.3.6.1.5.5.7.3.3": "Code signing",
  "1.3.6.1.5.5.7.3.4": "Email (S/MIME)",
  "1.3.6.1.5.5.7.3.8": "Time stamping",
  "1.3.6.1.5.5.7.3.9": "OCSP signing",
  "2.5.29.37.0": "Any",
};

const SIG_NAMES: Record<string, string> = {
  "1.2.840.113549.1.1.4": "RSA with MD5 (broken)",
  "1.2.840.113549.1.1.5": "RSA with SHA-1 (weak)",
  "1.2.840.113549.1.1.10": "RSASSA-PSS",
  "1.2.840.113549.1.1.11": "RSA with SHA-256",
  "1.2.840.113549.1.1.12": "RSA with SHA-384",
  "1.2.840.113549.1.1.13": "RSA with SHA-512",
  "1.2.840.10045.4.1": "ECDSA with SHA-1 (weak)",
  "1.2.840.10045.4.3.2": "ECDSA with SHA-256",
  "1.2.840.10045.4.3.3": "ECDSA with SHA-384",
  "1.2.840.10045.4.3.4": "ECDSA with SHA-512",
  "1.3.101.112": "Ed25519",
  "1.3.101.113": "Ed448",
};

const KU = ["digitalSignature", "nonRepudiation", "keyEncipherment", "dataEncipherment", "keyAgreement", "keyCertSign", "cRLSign", "encipherOnly", "decipherOnly"];

// ---- the raw tree ----

const UNIVERSAL: Record<number, string> = {
  1: "BOOLEAN", 2: "INTEGER", 3: "BIT STRING", 4: "OCTET STRING", 5: "NULL", 6: "OBJECT IDENTIFIER", 10: "ENUMERATED",
  12: "UTF8String", 16: "SEQUENCE", 17: "SET", 19: "PrintableString", 20: "T61String", 22: "IA5String",
  23: "UTCTime", 24: "GeneralizedTime", 26: "VisibleString", 30: "BMPString",
};
const MAX_NODES = 4000;

/** True when the bytes are exactly one well-formed DER element, so they can be shown as a subtree. */
function wholeDer(b: Uint8Array): boolean {
  if (b.length < 2 || ![0x30, 0x31, 0x02, 0x04, 0x03, 0x06].includes(b[0])) return false;
  try {
    const t = root(b);
    if (t.cons) kidsDeep(b, t, 0);
    return true;
  } catch {
    return false;
  }
}
function kidsDeep(b: Uint8Array, t: Tlv, depth: number) {
  if (depth > 20) throw new DerError("too deep");
  for (const k of kids(b, t)) if (k.cons) kidsDeep(b, k, depth + 1);
}

export function asn1Tree(b: Uint8Array): string {
  const lines: string[] = [];
  const walk = (buf: Uint8Array, t: Tlv, depth: number) => {
    if (lines.length >= MAX_NODES) return;
    if (depth > 64) {
      lines.push(`${"  ".repeat(depth)}… nested more than 64 levels deep; not shown`);
      return;
    }
    const pad = "  ".repeat(depth);
    const name = t.cls === 0 ? (UNIVERSAL[t.tag] ?? `[UNIVERSAL ${t.tag}]`) : t.cls === 2 ? `[${t.tag}]` : `[${["UNIVERSAL", "APPLICATION", "CONTEXT", "PRIVATE"][t.cls]} ${t.tag}]`;
    const v = content(buf, t);
    if (t.cons) {
      const ks = kids(buf, t);
      lines.push(`${pad}${name} (${ks.length} element${ks.length === 1 ? "" : "s"})`);
      for (const k of ks) walk(buf, k, depth + 1);
      return;
    }
    let value = "";
    if (t.cls === 0) {
      switch (t.tag) {
        case 1: value = v[0] ? "true" : "false"; break;
        case 2: case 10: value = v.length <= 6 ? String(v.reduce((n, x, i) => (i === 0 && x & 128 ? x - 256 : n * 256 + x), 0)) : `${v.length * 8 - (v[0] === 0 ? 8 : 0)} bits, 0x${toHex(v.subarray(0, 16))}${v.length > 16 ? "…" : ""}`; break;
        case 6: { const o = oidString(v); value = OIDS[o] ? `${o} (${OIDS[o]})` : o; break; }
        case 5: value = ""; break;
        case 3: case 4: {
          const inner = t.tag === 3 ? (v[0] === 0 ? v.subarray(1) : null) : v;
          value = `${v.length - (t.tag === 3 ? 1 : 0)} bytes`;
          if (inner && wholeDer(inner)) {
            lines.push(`${pad}${name} ${value}, encapsulates:`);
            walk(inner, tlv(inner, 0), depth + 1);
            return;
          }
          value += `: ${toHex(v.subarray(t.tag === 3 ? 1 : 0, 33))}${v.length > 33 ? "…" : ""}`;
          break;
        }
        case 12: case 19: case 20: case 22: case 23: case 24: case 26: value = `“${fromUtf8(v)}”`; break;
        case 30: { let s = ""; for (let i = 0; i + 1 < v.length; i += 2) s += String.fromCharCode((v[i] << 8) | v[i + 1]); value = `“${s}”`; break; }
        default: value = `${v.length} bytes`;
      }
    } else value = `${v.length} bytes: ${toHex(v.subarray(0, 32))}${v.length > 32 ? "…" : ""}`;
    lines.push(`${pad}${name}${value ? ` ${value}` : ""}`);
  };
  walk(b, root(b), 0);
  if (lines.length >= MAX_NODES) lines.push(`… cut at ${MAX_NODES} lines`);
  return lines.join("\n");
}

// ---- keys ----

/** What a SubjectPublicKeyInfo holds, from its algorithm and key bits. */
export function spkiDescribe(b: Uint8Array): string {
  const [alg, bits] = kids(b, root(b));
  const [o, p] = kids(b, alg);
  const oid = oidString(content(b, o));
  if (oid === "1.2.840.113549.1.1.1" || oid === "1.2.840.113549.1.1.10") {
    const key = content(b, bits).subarray(1);
    const [n, e] = kids(key, root(key));
    const ev = content(key, e);
    return `RSA ${bitLength(content(key, n))}-bit, exponent ${ev.length <= 6 ? ev.reduce((a, x) => a * 256 + x, 0) : "large"}${oid.endsWith(".10") ? " (PSS only)" : ""}`;
  }
  if (oid === "1.2.840.10045.2.1") {
    const curve = p && p.tag === 6 ? oidString(content(b, p)) : "";
    return `EC ${OIDS[curve] ?? (curve || "explicit curve parameters")}`;
  }
  return OIDS[oid] ?? `Unknown algorithm ${oid}`;
}

function pkcs8Describe(b: Uint8Array): string {
  const k = kids(b, root(b));
  const [o, p] = kids(b, k[1]);
  const oid = oidString(content(b, o));
  if (oid === "1.2.840.113549.1.1.1") {
    const inner = content(b, k[2]);
    return `RSA ${bitLength(content(inner, kids(inner, root(inner))[1]))}-bit`;
  }
  if (oid === "1.2.840.10045.2.1") return `EC ${OIDS[p && p.tag === 6 ? oidString(content(b, p)) : ""] ?? "curve"}`;
  return OIDS[oid] ?? `algorithm ${oid}`;
}

const colons = (b: Uint8Array) => toHex(b, ":").toUpperCase();
const sha = async (alg: "SHA-1" | "SHA-256", b: Uint8Array) => new Uint8Array(await crypto.subtle.digest(alg, b as BufferSource));
const iso = (d: Date) => d.toISOString().replace(".000Z", "Z");

function validity(notBefore: Date, notAfter: Date, now: number): Item["badge"] {
  const left = (notAfter.getTime() - now) / 1000;
  if (notBefore.getTime() > now) return { text: `Not valid yet, starts ${relTime((notBefore.getTime() - now) / 1000)}`, tone: "bad" };
  if (left <= 0) return { text: `Expired ${relTime(left)}`, tone: "bad" };
  const days = Math.floor(left / 86400);
  return { text: `${days.toLocaleString("en")} day${days === 1 ? "" : "s"} left`, tone: days <= 30 ? "warn" : "good" };
}

type X = Awaited<ReturnType<typeof x509>>;

async function certItem(x: X, der: Uint8Array, n: number, now: number): Promise<Item & { subjectDer: Uint8Array; issuerDer: Uint8Array; ski?: string; aki?: string }> {
  const c = new x.X509Certificate(der as BufferSource);
  const fields: [string, string][] = [["Subject", c.subject || "(empty)"], ["Issuer", c.issuer || "(empty)"]];
  const notes: string[] = [];
  const san = c.getExtension(x.SubjectAlternativeNameExtension);
  const bc = c.getExtension(x.BasicConstraintsExtension);
  if (san) fields.push(["Names (SAN)", san.names.items.map((g) => `${g.type.toUpperCase()}:${g.value}`).join(", ")]);
  else if (!bc?.ca) notes.push("No subjectAltName: browsers ignore the common name, so this certificate matches no host name for them.");
  fields.push(["Valid from", iso(c.notBefore)], ["Valid until", iso(c.notAfter)]);
  fields.push(["Serial number", colons(fromHex(c.serialNumber))]);
  const sigAlg = kids(der, root(der))[1];
  const sigOid = oidString(content(der, kids(der, sigAlg)[0]));
  fields.push(["Signature algorithm", SIG_NAMES[sigOid] ?? OIDS[sigOid] ?? sigOid]);
  if (/SHA-1|MD5/.test(SIG_NAMES[sigOid] ?? "")) notes.push("Signed with a weak hash. Browsers reject such certificates for TLS.");
  const spki = spkiOf(der, "cert");
  fields.push(["Public key", spkiDescribe(spki)]);
  const ku = c.getExtension(x.KeyUsagesExtension);
  if (ku) fields.push(["Key usage", KU.filter((_, i) => ku.usages & (1 << i)).join(", ") + (ku.critical ? " (critical)" : "")]);
  const eku = c.getExtension(x.ExtendedKeyUsageExtension);
  if (eku) fields.push(["Extended key usage", eku.usages.map((u) => EKU_NAMES[String(u)] ?? String(u)).join(", ")]);
  if (bc) fields.push(["Basic constraints", bc.ca ? `CA${bc.pathLength !== undefined ? `, path length ${bc.pathLength}` : ""}` : "Not a CA"]);
  const ski = c.getExtension(x.SubjectKeyIdentifierExtension)?.keyId;
  const aki = c.getExtension(x.AuthorityKeyIdentifierExtension)?.keyId;
  if (ski) fields.push(["Subject key ID", colons(fromHex(ski))]);
  if (aki) fields.push(["Authority key ID", colons(fromHex(aki))]);
  fields.push(["SHA-256 fingerprint", colons(await sha("SHA-256", der))], ["SHA-1 fingerprint", colons(await sha("SHA-1", der))]);
  fields.push(["SPKI pin (SHA-256)", toBase64(await sha("SHA-256", spki))]);
  const subjectDer = new Uint8Array(c.subjectName.toArrayBuffer());
  const issuerDer = new Uint8Array(c.issuerName.toArrayBuffer());
  if (same(subjectDer, issuerDer)) notes.push("Issuer and subject are the same: this certificate is self-issued, as a root or a self-signed test certificate is.");
  const cn = c.subjectName.getField("CN")[0];
  return {
    kind: "Certificate",
    title: `Certificate ${n}${cn ? `: ${cn}` : ""}`,
    fields,
    badge: validity(c.notBefore, c.notAfter, now),
    notes,
    asn1: asn1Tree(der),
    pem: toPem("CERTIFICATE", der),
    subjectDer,
    issuerDer,
    ski,
    aki,
  };
}

function fromHex(h: string): Uint8Array {
  const s = h.length % 2 ? `0${h}` : h;
  return new Uint8Array(s.match(/../g)?.map((x) => parseInt(x, 16)) ?? []);
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

async function csrItem(x: X, der: Uint8Array): Promise<Item> {
  const c = new x.Pkcs10CertificateRequest(der as BufferSource);
  const fields: [string, string][] = [["Subject", c.subject || "(empty)"]];
  const san = c.getExtension("2.5.29.17");
  if (san) fields.push(["Names (SAN)", new x.SubjectAlternativeNameExtension(san.rawData).names.items.map((g) => `${g.type.toUpperCase()}:${g.value}`).join(", ")]);
  const spki = spkiOf(der, "csr");
  fields.push(["Public key", spkiDescribe(spki)]);
  const sigOid = oidString(content(der, kids(der, kids(der, root(der))[1])[0]));
  fields.push(["Signature algorithm", SIG_NAMES[sigOid] ?? sigOid]);
  let sig = "not checked: this browser cannot use the key type";
  try {
    sig = (await c.verify()) ? "valid (signed by the key it contains)" : "INVALID: the request was altered or is corrupt";
  } catch {
    // unsupported curve or algorithm in WebCrypto
  }
  fields.push(["Self-signature", sig], ["SPKI pin (SHA-256)", toBase64(await sha("SHA-256", spki))]);
  return { kind: "Certificate signing request", title: `Certificate signing request${c.subjectName.getField("CN")[0] ? `: ${c.subjectName.getField("CN")[0]}` : ""}`, fields, notes: [], asn1: asn1Tree(der) };
}

// ---- the op ----

interface Block {
  label: string;
  der: Uint8Array;
}

function blocksOf(input: Uint8Array): Block[] {
  if (!looksLikeText(input)) return [{ label: "DER", der: input }];
  const text = fromUtf8(input);
  if (text.includes("-----BEGIN")) return pemBlocks(text);
  const b64 = text.replace(/\s+/g, "");
  if (!b64) return [];
  if (/^[A-Za-z0-9+/]+=*$/.test(b64)) return [{ label: "DER", der: fromBase64(b64) }];
  throw new DerError("This is not PEM, Base64 or DER. Paste text that starts with -----BEGIN, or open a .crt, .cer, .der or .pem file.");
}

/** Works out what a headerless DER blob is from its shape. */
function guessDer(der: Uint8Array): string {
  const k = kids(der, root(der));
  if (k.length === 3 && k[0].tag === 16) {
    const inner = kids(der, k[0]);
    if (inner.length >= 6) return "CERTIFICATE";
    if (inner.length >= 3 && inner[0].tag === 2) return "CERTIFICATE REQUEST";
  }
  if (k.length === 2 && k[0].tag === 16 && k[1].tag === 3) return "PUBLIC KEY";
  if (k.length >= 3 && k[0].tag === 2 && k[1].tag === 16 && k[2].tag === 4) return "PRIVATE KEY";
  return "ASN.1";
}

async function inspect(input: Uint8Array): Promise<Result> {
  let blocks: Block[];
  try {
    blocks = blocksOf(input);
  } catch (e) {
    return fail((e as Error).message);
  }
  if (!blocks.length) return fail("Paste a certificate, chain, CSR or key in PEM form, or open a DER file.");
  const x = await x509();
  const now = Date.now();
  const items: Item[] = [];
  const certs: Awaited<ReturnType<typeof certItem>>[] = [];
  for (const blk of blocks) {
    let label = blk.label;
    try {
      root(blk.der);
      if (label === "DER") label = guessDer(blk.der);
      if (label === "CERTIFICATE" || label === "TRUSTED CERTIFICATE") {
        const c = await certItem(x, blk.der, certs.length + 1, now);
        certs.push(c);
        const { subjectDer: _s, issuerDer: _i, ski: _k, aki: _a, ...item } = c;
        items.push(item);
      } else if (label === "CERTIFICATE REQUEST" || label === "NEW CERTIFICATE REQUEST") items.push(await csrItem(x, blk.der));
      else if (label === "PUBLIC KEY") {
        items.push({ kind: "Public key", title: "Public key (SPKI)", fields: [["Key", spkiDescribe(blk.der)], ["SPKI pin (SHA-256)", toBase64(await sha("SHA-256", blk.der))]], notes: [], asn1: asn1Tree(blk.der) });
      } else if (label === "PRIVATE KEY") {
        items.push({ kind: "Private key", title: "Private key (PKCS#8)", fields: [["Key", pkcs8Describe(blk.der)]], notes: ["This is a private key. It is a secret: anyone who has it can act as its owner."], asn1: asn1Tree(blk.der) });
      } else if (label === "RSA PRIVATE KEY" || label === "EC PRIVATE KEY" || label === "OPENSSH PRIVATE KEY" || label === "ENCRYPTED PRIVATE KEY") {
        const what = { "RSA PRIVATE KEY": "RSA private key (PKCS#1)", "EC PRIVATE KEY": "EC private key (SEC1)", "OPENSSH PRIVATE KEY": "OpenSSH private key", "ENCRYPTED PRIVATE KEY": "Encrypted private key (PKCS#8)" }[label];
        items.push({ kind: "Private key", title: what, fields: [["Form", what]], notes: ["This is a private key. It is a secret: anyone who has it can act as its owner.", "Use the JWK and PEM tool to convert it or get its public key."], asn1: label === "OPENSSH PRIVATE KEY" ? "OpenSSH keys are not ASN.1." : asn1Tree(blk.der) });
      } else if (label === "RSA PUBLIC KEY") {
        items.push({ kind: "Public key", title: "RSA public key (PKCS#1)", fields: [["Key", `RSA ${bitLength(content(blk.der, kids(blk.der, root(blk.der))[0]))}-bit`]], notes: [], asn1: asn1Tree(blk.der) });
      } else {
        items.push({ kind: label, title: label === "ASN.1" ? "ASN.1 data" : label, fields: [["Type", label === "X509 CRL" ? "Certificate revocation list" : label]], notes: ["Collet shows only the raw structure of this type."], asn1: asn1Tree(blk.der) });
      }
    } catch (e) {
      if (e instanceof DerError) return fail(`The ${label === "DER" ? "input" : `${label} block`} is not valid DER: ${e.message}`, { hint: label === "DER" ? "Paste PEM text that starts with -----BEGIN, or open a .crt, .cer or .der file." : undefined });
      return fail(`Could not read the ${label}: ${(e as Error).message}`);
    }
  }
  const chain: CertView["chain"] = [];
  for (let i = 0; i + 1 < certs.length; i++) {
    const a = certs[i];
    const b = certs[i + 1];
    const names = same(a.issuerDer, b.subjectDer);
    const keys = a.aki && b.ski ? a.aki === b.ski : undefined;
    chain.push(
      names
        ? { text: `Certificate ${i + 1}'s issuer matches certificate ${i + 2}'s subject${keys === true ? ", and the key IDs match" : keys === false ? ", but the key IDs differ: a different key of the same issuer" : ""}.`, tone: keys === false ? "warn" : "good" }
        : { text: `Certificate ${i + 1}'s issuer does not match certificate ${i + 2}'s subject: the order is wrong or a certificate is missing.`, tone: "bad" },
    );
  }
  const summary = items.map((it) => `${it.title}${it.badge ? ` (${it.badge.text})` : ""}`).join("\n");
  const view: CertView = { items, chain };
  return ok(summary, { view, stats: [["Found", items.length === 1 ? items[0].kind : `${items.length} items`]] });
}

export const ops: Record<string, Op> = {
  inspect: { label: "Inspect certificates and keys", in: "bytes", out: "view", cost: "live", run: async (i) => inspect(await asBytes(i)) },
};
