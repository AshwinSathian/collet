import { EncodingError, fromBase64, fromUtf8, toBase64 } from "../core/bytes";
import type { Op, Result } from "../core/types";
import { asBytes, asText, bytesLabel, fail, lineCol, ok } from "../core/types";

export interface Kind {
  name: string;
  ext: string;
  mime: string;
}

const at = (b: Uint8Array, sig: number[], off = 0) => sig.every((x, i) => b[off + i] === x);
const ascii = (b: Uint8Array, s: string, off = 0) => at(b, Array.from(s, (c) => c.charCodeAt(0)), off);

/** Names a file format from its first bytes, or null. Only formats with a fixed signature. */
export function sniff(b: Uint8Array): Kind | null {
  if (at(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { name: "PNG image", ext: "png", mime: "image/png" };
  if (at(b, [0xff, 0xd8, 0xff])) return { name: "JPEG image", ext: "jpg", mime: "image/jpeg" };
  if (ascii(b, "GIF87a") || ascii(b, "GIF89a")) return { name: "GIF image", ext: "gif", mime: "image/gif" };
  if (ascii(b, "RIFF") && ascii(b, "WEBP", 8)) return { name: "WebP image", ext: "webp", mime: "image/webp" };
  if (ascii(b, "ftypavif", 4)) return { name: "AVIF image", ext: "avif", mime: "image/avif" };
  if (ascii(b, "BM") && b.length > 14) return { name: "BMP image", ext: "bmp", mime: "image/bmp" };
  if (at(b, [0, 0, 1, 0]) && b.length > 6) return { name: "ICO icon", ext: "ico", mime: "image/x-icon" };
  if (ascii(b, "%PDF-")) return { name: "PDF document", ext: "pdf", mime: "application/pdf" };
  if (ascii(b, "PK\x03\x04") || ascii(b, "PK\x05\x06")) return { name: "ZIP archive", ext: "zip", mime: "application/zip" };
  if (at(b, [0x1f, 0x8b, 0x08])) return { name: "gzip data", ext: "gz", mime: "application/gzip" };
  if (at(b, [0x28, 0xb5, 0x2f, 0xfd])) return { name: "zstd data", ext: "zst", mime: "application/zstd" };
  if (ascii(b, "BZh") && b[3] >= 0x31 && b[3] <= 0x39) return { name: "bzip2 data", ext: "bz2", mime: "application/x-bzip2" };
  if (at(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return { name: "7-Zip archive", ext: "7z", mime: "application/x-7z-compressed" };
  if (at(b, [0, 0x61, 0x73, 0x6d])) return { name: "WebAssembly module", ext: "wasm", mime: "application/wasm" };
  if (ascii(b, "wOF2")) return { name: "WOFF2 font", ext: "woff2", mime: "font/woff2" };
  if (ascii(b, "SQLite format 3\0")) return { name: "SQLite database", ext: "sqlite", mime: "application/vnd.sqlite3" };
  return null;
}

/** Bytes as UTF-8 text when every byte decodes and no control characters other than tab, CR and LF appear. */
export function textOf(b: Uint8Array): string | null {
  try {
    const s = fromUtf8(b, true);
    return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s) ? null : s;
  } catch {
    return null;
  }
}

const isJson = (s: string) => {
  const t = s.trim();
  if (!/^[[{]/.test(t)) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
};

/**
 * Shows decoded bytes the way a person wants them: a known file format as bytes to save with its
 * extension, readable UTF-8 as text, anything else as bytes.
 */
export function present(b: Uint8Array, stem: string, notes: string[], stats: [string, string][]): Result {
  const kind = sniff(b);
  if (kind) {
    notes.push(`This is a ${kind.name} (${bytesLabel(b.length)}). Save keeps it as ${stem}.${kind.ext}.`);
    if (kind.ext === "gz" || kind.ext === "zst") notes.push("Open it in the Compress tool to decompress it.");
    return ok(b, { notes, stats, filename: `${stem}.${kind.ext}` });
  }
  const text = textOf(b);
  if (text !== null) {
    const json = isJson(text);
    if (json) notes.push("This is JSON. Paste it into JSON format to check and indent it.");
    if (text.charCodeAt(0) === 0xfeff) notes.push("Starts with a byte order mark (U+FEFF).");
    return ok(text, { lang: json ? "json" : "plain", notes, stats, filename: `${stem}.${json ? "json" : "txt"}` });
  }
  notes.push("Not text in UTF-8 and not a format Collet recognises; shown as bytes.");
  return ok(b, { notes, stats, filename: `${stem}.bin` });
}

function wrap(s: string, width: number) {
  if (!width) return s;
  const lines: string[] = [];
  for (let i = 0; i < s.length; i += width) lines.push(s.slice(i, i + width));
  return lines.join("\n");
}

async function encode(input: Parameters<Op["run"]>[0], o: Record<string, unknown>): Promise<Result> {
  const b = await asBytes(input);
  const url = o.alphabet === "url";
  let s = toBase64(b, url, o.pad !== false);
  const notes: string[] = [];
  const warnings: string[] = [];
  if (o.dataUrl === true) {
    const kind = sniff(b);
    const mime = kind?.mime ?? (textOf(b) !== null ? "text/plain;charset=utf-8" : "application/octet-stream");
    if (url) warnings.push("Data URLs use the standard alphabet; browsers may reject - and _.");
    s = `data:${mime};base64,${s}`;
    if (!kind && mime === "application/octet-stream") notes.push("Unknown file type, so the data URL says application/octet-stream.");
  } else s = wrap(s, Number(o.wrap ?? 0));
  if (!b.length) notes.push("The input is empty, so the output is too.");
  return ok(s, {
    notes,
    warnings,
    stats: [["Input", bytesLabel(b.length)], ["Base64", `${s.length.toLocaleString("en")} characters`]],
    filename: "encoded.b64.txt",
  });
}

async function decode(input: Parameters<Op["run"]>[0]): Promise<Result> {
  const raw = await asText(input);
  let text = raw;
  const notes: string[] = [];
  let offset = 0;
  const data = /^\s*data:([^,;]*)((?:;[^,;=]+=[^,;]*)*)(;base64)?,/i.exec(raw);
  if (data) {
    if (!data[3]) return fail("This data URL is not Base64 (no ;base64 before the comma). Its text is percent-encoded: use URL decode.");
    offset = data[0].length;
    text = raw.slice(offset);
    notes.push(`Data URL with type ${data[1] || "text/plain (none given)"}.`);
  }
  const clean = text.replace(/\s/g, "");
  if (!clean) return fail("The input is empty", { hint: "Paste Base64, such as SGVsbG8=, or a data: URL." });
  let b: Uint8Array;
  try {
    b = fromBase64(text);
  } catch (e) {
    if (e instanceof EncodingError) {
      const pos = e.at === undefined ? {} : lineCol(raw, offset + e.at);
      const hint = /%[0-9A-F]{2}/i.test(clean) ? "It contains %XX sequences: it may be URL-encoded first. Decode it with URL decode, then here." : undefined;
      return fail(e.message, { ...pos, hint });
    }
    throw e;
  }
  if (/[-_]/.test(clean)) notes.push("Uses the URL-safe alphabet (- and _).");
  const body = clean.replace(/=+$/, "");
  if (clean.length % 4 !== 0 && body.length === clean.length) notes.push("Padding (=) was missing; decoded anyway.");
  if (text.trim() !== clean && /\S\s+\S/.test(text)) notes.push("Ignored line breaks and spaces inside the Base64.");
  return present(b, "decoded", notes, [["Decoded", bytesLabel(b.length)]]);
}

export const ops: Record<string, Op> = {
  // The "File" suffix makes the workbench hand files over as bytes, so text files are encoded exactly.
  encodeFile: { label: "Base64 encode", in: "bytes", out: "text", cost: "live", run: encode },
  decode: { label: "Base64 decode", in: "text", out: "bytes", cost: "live", run: (i) => decode(i) },
};
