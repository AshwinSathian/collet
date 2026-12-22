import { EncodingError, fromHex, toHex } from "../core/bytes";
import type { Ctx, Data, Op, Opts, Result } from "../core/types";
import { asBytes, asText, bytesLabel, fail, lineCol, ok } from "../core/types";
import { present } from "./base64";

type Format = "dump" | "hex" | "base32" | "base58" | "binary";
type Charset = "utf-8" | "utf-16le" | "utf-16be" | "latin1";

const DUMP_LIMIT = 8 * 1024 * 1024;
const BASE58_LIMIT = 64 * 1024;

// ---- text encodings ----

function encodeText(s: string, cs: Charset): Uint8Array {
  if (cs === "utf-8") return new TextEncoder().encode(s);
  if (cs === "latin1") {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) {
      const n = s.charCodeAt(i);
      if (n > 0xff) throw new EncodingError(`“${String.fromCodePoint(s.codePointAt(i)!)}” is not in Latin-1 (ISO-8859-1)`, i);
      out[i] = n;
    }
    return out;
  }
  const out = new Uint8Array(s.length * 2);
  const le = cs === "utf-16le";
  for (let i = 0; i < s.length; i++) {
    const n = s.charCodeAt(i);
    out[i * 2 + (le ? 0 : 1)] = n & 0xff;
    out[i * 2 + (le ? 1 : 0)] = n >> 8;
  }
  return out;
}

function decodeText(b: Uint8Array, cs: Charset): string | null {
  if (cs === "latin1") return Array.from(b, (x) => String.fromCharCode(x)).join("");
  try {
    return new TextDecoder(cs, { fatal: true, ignoreBOM: true }).decode(b);
  } catch {
    return null;
  }
}

// ---- xxd ----

export function hexdump(b: Uint8Array): string {
  const rows: string[] = [];
  for (let i = 0; i < b.length; i += 16) {
    const chunk = b.subarray(i, i + 16);
    let hx = "";
    for (let j = 0; j < chunk.length; j++) hx += chunk[j].toString(16).padStart(2, "0") + (j % 2 ? " " : "");
    let asc = "";
    for (const x of chunk) asc += x >= 0x20 && x < 0x7f ? String.fromCharCode(x) : ".";
    rows.push(`${i.toString(16).padStart(8, "0")}: ${hx.padEnd(40)} ${asc}`);
  }
  return rows.join("\n");
}

/** Reads an `xxd` dump back: the offset and the text column are dropped. */
function undump(s: string): string {
  return s
    .split(/\r?\n/)
    .map((l) => {
      const m = /^\s*[0-9a-fA-F]+:\s?(.*)$/.exec(l);
      if (!m) return l;
      return m[1].slice(0, 40).replace(/\s{2,}.*$/, "");
    })
    .join("");
}

// ---- Base32, RFC 4648 section 6 ----

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function toBase32(b: Uint8Array, pad = true): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const x of b) {
    value = (value << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  if (pad) while (out.length % 8) out += "=";
  return out;
}

export function fromBase32(s: string): Uint8Array {
  const raw = s.replace(/\s/g, "").replace(/=+$/, "");
  const bad = raw.search(/[^A-Za-z2-7]/);
  const body = raw.toUpperCase();
  if (bad >= 0) {
    const ch = raw[bad];
    const hint = ch === "0" || ch === "1" || ch === "8" || ch === "9" ? " (Base32 has no 0, 1, 8 or 9; this may be Crockford Base32 or hex)" : "";
    throw new EncodingError(`“${s.replace(/\s/g, "")[bad]}” is not a Base32 character${hint}`, indexIgnoringSpace(s, bad));
  }
  if ([1, 3, 6].includes(body.length % 8)) throw new EncodingError("The length is not valid Base32: a character is missing or extra");
  const out = new Uint8Array(Math.floor((body.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let o = 0;
  for (const ch of body) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out[o++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
    value &= (1 << bits) - 1;
  }
  return out;
}

function indexIgnoringSpace(s: string, n: number) {
  let seen = -1;
  for (let i = 0; i < s.length; i++) if (!/\s/.test(s[i]) && ++seen === n) return i;
  return s.length;
}

// ---- Base58, Bitcoin alphabet ----

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function toBase58(b: Uint8Array): string {
  let zeros = 0;
  while (zeros < b.length && b[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < b.length; i++) {
    let carry = b[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((d) => B58[d]).join("");
}

export function fromBase58(s: string): Uint8Array {
  const clean = s.trim();
  let zeros = 0;
  while (zeros < clean.length && clean[zeros] === "1") zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < clean.length; i++) {
    const v = B58.indexOf(clean[i]);
    if (v < 0) {
      const ch = clean[i];
      const hint = "0OIl".includes(ch) ? " (Base58 leaves out 0, O, I and l because they look alike)" : "";
      throw new EncodingError(`“${ch}” is not a Base58 character${hint}`, s.indexOf(clean) + i);
    }
    let carry = v;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 255;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 255);
      carry >>= 8;
    }
  }
  const out = new Uint8Array(zeros + bytes.length);
  out.set(bytes.reverse(), zeros);
  return out;
}

/** True when the last four bytes are the double SHA-256 checksum of the rest (Base58Check). */
async function base58Check(b: Uint8Array) {
  if (b.length < 5) return false;
  const body = b.subarray(0, b.length - 4);
  const h1 = await crypto.subtle.digest("SHA-256", body as Uint8Array<ArrayBuffer>);
  const h2 = new Uint8Array(await crypto.subtle.digest("SHA-256", h1));
  return h2.subarray(0, 4).every((x, i) => x === b[b.length - 4 + i]);
}

// ---- binary ----

const toBinary = (b: Uint8Array) => Array.from(b, (x) => x.toString(2).padStart(8, "0")).join(" ");

function fromBinary(s: string): Uint8Array {
  const clean = s.replace(/[\s,]/g, "");
  const bad = clean.search(/[^01]/);
  if (bad >= 0) throw new EncodingError(`“${clean[bad]}” is not a binary digit`, s.indexOf(clean[bad]));
  if (clean.length % 8) throw new EncodingError(`${clean.length} bits is not a whole number of bytes: give 8 bits per byte`);
  const out = new Uint8Array(clean.length / 8);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 8, i * 8 + 8), 2);
  return out;
}

// ---- ops ----

async function encode(input: Data, o: Opts, ctx: Ctx): Promise<Result> {
  const fmt = (o.format as Format) ?? "dump";
  const cs = (o.charset as Charset) ?? "utf-8";
  let b: Uint8Array;
  const warnings: string[] = [];
  if (typeof input === "string") {
    try {
      b = encodeText(input, cs);
    } catch (e) {
      if (e instanceof EncodingError) return fail(e.message, { ...lineCol(input, e.at ?? 0), hint: "Choose UTF-8 or UTF-16 for this text." });
      throw e;
    }
  } else b = await asBytes(input);
  const stats: [string, string][] = [["Bytes", b.length.toLocaleString("en")]];
  let out: string;
  switch (fmt) {
    case "dump": {
      const cut = b.length > DUMP_LIMIT;
      if (cut) warnings.push(`Showing the first ${bytesLabel(DUMP_LIMIT)} of ${bytesLabel(b.length)}. Save writes this part only.`);
      out = hexdump(cut ? b.subarray(0, DUMP_LIMIT) : b);
      break;
    }
    case "hex": {
      const sep = o.sep === "space" ? " " : o.sep === "colon" ? ":" : "";
      out = toHex(b, sep);
      break;
    }
    case "base32":
      out = toBase32(b);
      break;
    case "base58":
      if (b.length > BASE58_LIMIT) return fail(`Base58 is limited to ${bytesLabel(BASE58_LIMIT)} here (the input is ${bytesLabel(b.length)}): its cost grows with the square of the length.`);
      out = toBase58(b);
      break;
    case "binary":
      out = toBinary(b);
      break;
  }
  if (ctx.signal.aborted) return fail("Cancelled");
  return ok(out, { warnings, stats, filename: `bytes.${fmt === "dump" ? "hex.txt" : "txt"}`, nowrap: fmt === "dump" });
}

async function decode(input: Data, o: Opts): Promise<Result> {
  const fmt = (o.format as Format) ?? "dump";
  const cs = (o.charset as Charset) ?? "utf-8";
  const s = await asText(input);
  if (!s.trim()) return fail("The input is empty");
  const notes: string[] = [];
  let b: Uint8Array;
  try {
    switch (fmt) {
      case "dump":
      case "hex": {
        const text = /^\s*[0-9a-fA-F]+: /.test(s) ? undump(s) : s.replace(/\\x/gi, "").replace(/(^|[\s,:])0x/gi, "$1").replace(/,/g, " ");
        b = fromHex(text);
        break;
      }
      case "base32":
        b = fromBase32(s);
        break;
      case "base58":
        if (s.length > BASE58_LIMIT * 1.4) return fail(`Base58 is limited to ${bytesLabel(BASE58_LIMIT)} here: its cost grows with the square of the length.`);
        b = fromBase58(s);
        if (await base58Check(b)) notes.push(`Valid Base58Check checksum. Version byte 0x${b[0].toString(16).padStart(2, "0")}, ${b.length - 5} bytes of payload.`);
        break;
      case "binary":
        b = fromBinary(s);
        break;
    }
  } catch (e) {
    if (e instanceof EncodingError) return fail(e.message, e.at === undefined ? {} : lineCol(s, e.at));
    throw e;
  }
  const stats: [string, string][] = [["Bytes", b.length.toLocaleString("en")]];
  if (cs !== "utf-8") {
    const text = decodeText(b, cs);
    if (text !== null && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return ok(text, { notes, stats, filename: "decoded.txt" });
    notes.push(`Not readable as ${cs.toUpperCase()} text.`);
  }
  return present(b, "decoded", notes, stats);
}

export const ops: Record<string, Op> = {
  encodeFile: { label: "To hex, Base32, Base58 or binary", in: "bytes", out: "text", cost: "live", run: encode },
  decode: { label: "From hex, Base32, Base58 or binary", in: "text", out: "bytes", cost: "live", run: decode },
};
