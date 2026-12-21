// Byte encodings that work in browsers and in Node 24, which lacks Uint8Array.fromBase64.

type U8Static = typeof Uint8Array & {
  fromBase64?: (s: string, o?: { alphabet?: "base64" | "base64url"; lastChunkHandling?: "loose" | "strict" }) => Uint8Array;
  fromHex?: (s: string) => Uint8Array;
};
type U8 = Uint8Array & { toBase64?: (o?: { alphabet?: "base64" | "base64url"; omitPadding?: boolean }) => string; toHex?: () => string };

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(b: Uint8Array, url = false, pad = !url): string {
  const u = b as U8;
  if (u.toBase64) return u.toBase64({ alphabet: url ? "base64url" : "base64", omitPadding: !pad });
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < b.length ? B64[n & 63] : "=");
  }
  if (url) s = s.replace(/\+/g, "-").replace(/\//g, "_");
  return pad ? s : s.replace(/=+$/, "");
}

export class EncodingError extends Error {
  constructor(message: string, readonly at?: number) {
    super(message);
  }
}

/**
 * Decodes standard or URL-safe Base64. Whitespace is ignored and missing padding is allowed.
 * Throws EncodingError with the offset of the first character that is not Base64.
 */
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[\s]/g, "");
  const bad = clean.search(/[^A-Za-z0-9+/\-_=]/);
  if (bad >= 0) throw new EncodingError(`“${clean[bad]}” is not a Base64 character`, original(s, bad, /\s/));
  const eq = clean.indexOf("=");
  if (eq >= 0 && /[^=]/.test(clean.slice(eq))) throw new EncodingError("Padding (=) can only appear at the end", original(s, eq, /\s/));
  const body = clean.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/");
  if (body.length % 4 === 1) throw new EncodingError("The length is not valid Base64: one character too many or too few");
  const C = Uint8Array as U8Static;
  if (C.fromBase64) return C.fromBase64(body, { alphabet: "base64", lastChunkHandling: "loose" });
  const out = new Uint8Array(Math.floor((body.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < body.length; i += 4) {
    const n = (B64.indexOf(body[i]) << 18) | (B64.indexOf(body[i + 1]) << 12) | ((B64.indexOf(body[i + 2] ?? "A") & 63) << 6) | (B64.indexOf(body[i + 3] ?? "A") & 63);
    out[o++] = (n >> 16) & 255;
    if (i + 2 < body.length) out[o++] = (n >> 8) & 255;
    if (i + 3 < body.length) out[o++] = n & 255;
  }
  return out.subarray(0, o);
}

export function toHex(b: Uint8Array, sep = ""): string {
  const u = b as U8;
  if (!sep && u.toHex) return u.toHex();
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(sep);
}

/** Maps an index in `s` with `skip` characters removed back to an index in `s`. */
function original(s: string, index: number, skip: RegExp, from = 0): number {
  let seen = -1;
  for (let at = from; at < s.length; at++) if (!skip.test(s[at]) && ++seen === index) return at;
  return s.length;
}

/** Decodes hex, ignoring whitespace, colons and a leading 0x. */
export function fromHex(s: string): Uint8Array {
  const prefix = /^0x/i.test(s) ? 2 : 0;
  const clean = s.slice(prefix).replace(/[\s:]/g, "");
  const bad = clean.search(/[^0-9a-fA-F]/);
  if (bad >= 0) throw new EncodingError(`“${clean[bad]}” is not a hex digit`, original(s, bad, /[\s:]/, prefix));
  if (clean.length % 2) throw new EncodingError("Hex needs an even number of digits");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export const utf8 = (s: string) => new TextEncoder().encode(s);
/** Decodes UTF-8; with `strict`, throws on invalid sequences instead of inserting U+FFFD. */
export const fromUtf8 = (b: Uint8Array, strict = false) => new TextDecoder("utf-8", { fatal: strict }).decode(b);

/** True when bytes decode as UTF-8 and contain no control characters other than tab, CR and LF. */
export function looksLikeText(b: Uint8Array): boolean {
  try {
    const s = fromUtf8(b.subarray(0, 4096), true);
    return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
  } catch {
    return b.length > 4096; // a multi-byte character may be cut at the boundary
  }
}
