import type { Ctx, Data, Op, Opts, Result } from "../core/types";
import { bytesLabel, fail, ok } from "../core/types";
import { EncodingError, fromBase64, fromHex, toBase64, toHex, utf8 } from "../core/bytes";

type Hasher = { init(): unknown; update(d: Uint8Array): unknown; digest(t: "binary"): Uint8Array };

const CHUNK = 4 * 1024 * 1024;

async function hashers(hmacKey: Uint8Array | null): Promise<[string, Hasher][]> {
  const h = await import("hash-wasm");
  const make: [string, () => ReturnType<typeof h.createMD5>][] = [
    ["MD5", () => h.createMD5()],
    ["SHA-1", () => h.createSHA1()],
    ["SHA-256", () => h.createSHA256()],
    ["SHA-384", () => h.createSHA384()],
    ["SHA-512", () => h.createSHA512()],
    ["SHA3-256", () => h.createSHA3(256)],
    ["SHA3-512", () => h.createSHA3(512)],
    ["BLAKE3", () => h.createBLAKE3()],
  ];
  const out: [string, Hasher][] = [];
  for (const [name, f] of make) {
    if (hmacKey && name === "BLAKE3") continue; // BLAKE3 has its own keyed mode instead of HMAC
    const hasher = hmacKey ? await h.createHMAC(f(), hmacKey) : await f();
    hasher.init();
    out.push([name, hasher as unknown as Hasher]);
  }
  return out;
}

/** Feeds the input to every hasher, a chunk at a time for a Blob. */
async function feed(input: Data, hs: [string, Hasher][], ctx: Ctx): Promise<number> {
  if (!(input instanceof Blob)) {
    const b = typeof input === "string" ? utf8(input) : input;
    for (const [, x] of hs) x.update(b);
    return b.length;
  }
  for (let at = 0; at < input.size; at += CHUNK) {
    if (ctx.signal.aborted) throw new DOMException("Cancelled", "AbortError");
    const b = new Uint8Array(await input.slice(at, at + CHUNK).arrayBuffer());
    for (const [, x] of hs) x.update(b);
    ctx.progress(Math.min(1, (at + b.length) / input.size));
  }
  return input.size;
}

function keyBytes(s: string, enc: unknown): Uint8Array {
  if (enc === "hex") return fromHex(s.trim());
  if (enc === "base64") return fromBase64(s.trim());
  return utf8(s);
}

/** Normalises a pasted digest: drops "sha256:", "sha256-" (SRI) and "SHA256(file)= " prefixes and whitespace. */
function cleanExpected(s: string): string {
  let t = s.trim();
  t = t.replace(/^[A-Za-z0-9-]+\s*\([^)]*\)\s*=\s*/, ""); // openssl dgst / BSD style
  t = t.replace(/^(md5|sha-?1|sha-?256|sha-?384|sha-?512|sha3-?256|sha3-?512|blake3)[:-]/i, "");
  t = t.split(/\s+/)[0] ?? ""; // sha256sum style: digest then file name
  return t;
}

function matches(expected: string, d: Uint8Array): string | null {
  if (/^[0-9a-fA-F]+$/.test(expected) && expected.toLowerCase() === toHex(d)) return "hex";
  const b64 = toBase64(d, false, false);
  const plain = expected.replace(/=+$/, "");
  if (plain === b64) return "Base64";
  if (plain === toBase64(d, true, false)) return "Base64url";
  return null;
}

async function digests(input: Data, o: Opts, ctx: Ctx, hmac: boolean): Promise<Result> {
  const empty = typeof input === "string" ? input === "" : input instanceof Blob ? input.size === 0 : input.length === 0;
  let key: Uint8Array | null = null;
  if (hmac) {
    const k = String(o.key ?? "");
    if (!k) return fail("Type the HMAC key in the Key field.");
    try {
      key = keyBytes(k, o.keyEnc);
    } catch (e) {
      return fail(`The key is not valid ${o.keyEnc === "hex" ? "hex" : "Base64"}: ${(e as EncodingError).message}`);
    }
  }
  const hs = await hashers(key);
  const size = await feed(input, hs, ctx);
  const enc = String(o.enc ?? "hex");
  const results = hs.map(([name, x]) => [name, x.digest("binary")] as const);
  const show = (d: Uint8Array) => (enc === "base64" ? toBase64(d) : enc === "HEX" ? toHex(d).toUpperCase() : toHex(d));
  const width = Math.max(...results.map(([n]) => n.length)) + 2;
  const prefix = hmac ? "HMAC-" : "";
  const out = results.map(([n, d]) => `${(prefix + n).padEnd(width + prefix.length)}${show(d)}`).join("\n");

  const notes: string[] = [];
  const warnings: string[] = [];
  const stats: [string, string][] = [["Input", `${bytesLabel(size)}${typeof input === "string" ? " of UTF-8 text" : ""}`]];
  if (empty) notes.push("The input is empty: these are the digests of zero bytes.");
  if (typeof input === "string" && input.endsWith("\n")) notes.push("The text ends with a line break, which is hashed too. echo adds one; printf does not.");
  if (hmac) notes.push("BLAKE3 is left out: it has its own keyed mode and is not used with HMAC.");

  const expectedRaw = String(o.expected ?? "").trim();
  if (expectedRaw) {
    const expected = cleanExpected(expectedRaw);
    const hit = results.map(([n, d]) => [n, matches(expected, d)] as const).find(([, m]) => m);
    if (hit) stats.push(["Expected digest", `matches ${prefix}${hit[0]} (${hit[1]})`]);
    else {
      const sizes: Record<number, string> = { 32: "MD5", 40: "SHA-1", 64: "SHA-256, SHA3-256 or BLAKE3", 96: "SHA-384", 128: "SHA-512 or SHA3-512" };
      const guess = /^[0-9a-fA-F]+$/.test(expected) && sizes[expected.length] ? ` Its length fits ${sizes[expected.length]}.` : "";
      warnings.push(`The expected digest matches none of these.${guess} Check that you hashed the same bytes (line endings, a trailing newline, text versus file).`);
    }
  }
  return ok(out, { notes, warnings, stats, filename: hmac ? "hmac.txt" : "digests.txt" });
}

// Op ids end in "File" so the workbench hands an opened file over as a Blob instead of reading it as
// text: decoding as UTF-8 would drop a byte-order mark and change the digest.
export const ops: Record<string, Op> = {
  digestFile: { label: "Hash with every algorithm", in: "bytes", out: "text", cost: "live", stream: true, run: (i, o, c) => digests(i, o, c, false) },
  hmacFile: { label: "HMAC with every algorithm", in: "bytes", out: "text", cost: "live", stream: true, run: (i, o, c) => digests(i, o, c, true) },
};
