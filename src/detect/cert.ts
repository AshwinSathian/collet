import type { Detector } from "./types";
import { fromBase64 } from "../core/bytes";
import { relTime } from "./jwt";

// A small DER reader, shared by the cert, jwk and keys ops. DER only: definite lengths.

export interface Tlv {
  /** 0 universal, 1 application, 2 context, 3 private */
  cls: number;
  cons: boolean;
  tag: number;
  start: number;
  /** Offset of the content. */
  hdr: number;
  end: number;
}

export class DerError extends Error {}

export function tlv(b: Uint8Array, at: number, limit = b.length): Tlv {
  if (at + 2 > limit) throw new DerError(`ASN.1 data ends early at byte ${at}`);
  const first = b[at];
  let tag = first & 31;
  let p = at + 1;
  if (tag === 31) {
    tag = 0;
    let c: number;
    do {
      if (p >= limit || tag > 0xffffff) throw new DerError(`Bad ASN.1 tag at byte ${at}`);
      c = b[p++];
      tag = tag * 128 + (c & 127);
    } while (c & 128);
  }
  if (p >= limit) throw new DerError(`ASN.1 data ends early at byte ${p}`);
  let len = b[p++];
  if (len & 128) {
    const n = len & 127;
    if (n === 0) throw new DerError(`Indefinite length at byte ${at}: this is BER, not DER`);
    if (n > 4) throw new DerError(`ASN.1 length too large at byte ${at}`);
    len = 0;
    for (let i = 0; i < n; i++) {
      if (p >= limit) throw new DerError(`ASN.1 data ends early at byte ${p}`);
      len = len * 256 + b[p++];
    }
  }
  const end = p + len;
  if (end > limit) throw new DerError(`ASN.1 element at byte ${at} claims ${len} bytes but only ${limit - p} remain`);
  return { cls: first >> 6, cons: (first & 32) !== 0, tag, start: at, hdr: p, end };
}

export function kids(b: Uint8Array, t: Tlv): Tlv[] {
  const out: Tlv[] = [];
  for (let p = t.hdr; p < t.end; ) {
    const c = tlv(b, p, t.end);
    out.push(c);
    p = c.end;
  }
  return out;
}

export const content = (b: Uint8Array, t: Tlv) => b.subarray(t.hdr, t.end);
export const whole = (b: Uint8Array, t: Tlv) => b.subarray(t.start, t.end);

/** Reads the outer element and checks nothing follows it. */
export function root(b: Uint8Array): Tlv {
  const t = tlv(b, 0);
  if (t.end !== b.length) throw new DerError(`${b.length - t.end} extra bytes after the ASN.1 data`);
  return t;
}

export function oidString(v: Uint8Array): string {
  const out: number[] = [];
  let n = 0;
  for (const c of v) {
    n = n * 128 + (c & 127);
    if (!(c & 128)) {
      if (out.length === 0) out.push(n < 80 ? Math.floor(n / 40) : 2, n < 80 ? n % 40 : n - 80);
      else out.push(n);
      n = 0;
    }
  }
  return out.join(".");
}

/** UTCTime (23) or GeneralizedTime (24). */
export function derTime(b: Uint8Array, t: Tlv): Date {
  const s = new TextDecoder().decode(content(b, t));
  const m = t.tag === 23 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?Z$/.exec(s) : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\.\d+)?Z$/.exec(s);
  if (!m) throw new DerError(`Unreadable time “${s}”`);
  let y = Number(m[1]);
  if (t.tag === 23) y += y < 50 ? 2000 : 1900;
  return new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)));
}

export interface PemBlock {
  label: string;
  der: Uint8Array;
  /** RFC 1421 headers such as Proc-Type, present on encrypted legacy keys. */
  headers: string[];
  /** Offset of the BEGIN line in the text. */
  at: number;
}

/** Every PEM block in the text. Throws DerError when a block's Base64 is broken. */
export function pemBlocks(text: string): PemBlock[] {
  const out: PemBlock[] = [];
  const re = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const lines = m[2].split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const headers = lines.filter((l) => l.includes(":"));
    const body = lines.filter((l) => !l.includes(":")).join("");
    let der: Uint8Array;
    try {
      der = fromBase64(body);
    } catch (e) {
      throw new DerError(`The ${m[1]} block's Base64 is broken: ${(e as Error).message}`);
    }
    out.push({ label: m[1], der, headers, at: m.index });
  }
  return out;
}

/** Validity of a DER certificate, or null if it does not parse. */
export function certValidity(der: Uint8Array): { notBefore: Date; notAfter: Date } | null {
  try {
    const tbs = kids(der, root(der))[0];
    const k = kids(der, tbs);
    const off = k[0].cls === 2 && k[0].tag === 0 ? 1 : 0;
    const [a, b] = kids(der, k[3 + off]);
    return { notBefore: derTime(der, a), notAfter: derTime(der, b) };
  } catch {
    return null;
  }
}

const LABELS: Record<string, string> = {
  CERTIFICATE: "X.509 certificate",
  "CERTIFICATE REQUEST": "Certificate signing request (CSR)",
  "NEW CERTIFICATE REQUEST": "Certificate signing request (CSR)",
  "PUBLIC KEY": "Public key (SPKI)",
  "RSA PUBLIC KEY": "RSA public key (PKCS#1)",
  "X509 CRL": "Certificate revocation list",
};

export const detectors: Detector[] = [
  {
    id: "pem",
    tool: "cert",
    test(s) {
      const m = /^-----BEGIN ([A-Z0-9 ]+)-----/.exec(s);
      if (!m) return null;
      const label = m[1];
      if (/PRIVATE KEY/.test(label)) return { summary: "Private key in PEM form. It is a secret: think before pasting it anywhere.", certain: false };
      const name = LABELS[label];
      if (!name) return null;
      if (label !== "CERTIFICATE") return { summary: name, certain: true };
      const count = s.match(/-----BEGIN CERTIFICATE-----/g)!.length;
      const head = count > 1 ? `PEM chain of ${count} certificates` : name;
      const end = /-----END CERTIFICATE-----/.exec(s);
      if (!end) return { summary: head, certain: true };
      try {
        const der = fromBase64(s.slice(m[0].length, end.index));
        const v = certValidity(der);
        if (!v) return { summary: head, certain: true };
        const left = (v.notAfter.getTime() - Date.now()) / 1000;
        const when = left > 0 ? `expires ${relTime(left)}` : `expired ${relTime(left)}`;
        return { summary: `${head}, ${count > 1 ? "first " : ""}${when}`, certain: true };
      } catch {
        return { summary: head, certain: true };
      }
    },
  },
];
