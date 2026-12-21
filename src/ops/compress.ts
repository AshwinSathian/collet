import { EncodingError, fromBase64, toBase64 } from "../core/bytes";
import type { Ctx, Data, Op, Opts, Result } from "../core/types";
import { asBytes, bytesLabel, fail, ok } from "../core/types";
import { present } from "./base64";

type Algo = "gzip" | "deflate" | "deflate-raw" | "brotli" | "zstd";

/** brotli and zstd run in WebAssembly memory, so input and output are capped. */
export const WASM_LIMIT = 64 * 1024 * 1024;
/** gzip and deflate stream, but the result is still held in memory. */
export const STREAM_OUT_LIMIT = 512 * 1024 * 1024;

const EXT: Record<Algo, string> = { gzip: "gz", deflate: "zz", "deflate-raw": "deflate", brotli: "br", zstd: "zst" };
const NAME: Record<Algo, string> = { gzip: "gzip", deflate: "zlib deflate", "deflate-raw": "raw deflate", brotli: "brotli", zstd: "zstd" };
const LEVEL: Record<string, { brotli: number; zstd: number }> = { fast: { brotli: 1, zstd: 1 }, default: { brotli: 6, zstd: 3 }, best: { brotli: 11, zstd: 19 } };

class TooBig extends Error {}

// ---- engines ----

const brotli = () => import("brotli-wasm").then((m) => m.default);
async function zstd() {
  const z = await import("@bokuweb/zstd-wasm");
  await z.init();
  return z;
}

// ---- streams ----

function sourceStream(input: Data): { stream: ReadableStream<Uint8Array<ArrayBuffer>>; size: number } {
  if (input instanceof Blob) return { stream: input.stream(), size: input.size };
  const b = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return { stream: new Blob([b as Uint8Array<ArrayBuffer>]).stream(), size: b.length };
}

/** Pipes through a CompressionStream or DecompressionStream, reporting progress and stopping at a size limit. */
async function pipe(input: Data, ts: CompressionStream | DecompressionStream, ctx: Ctx, limit: number): Promise<Uint8Array> {
  const { stream, size } = sourceStream(input);
  let read = 0;
  let lastReport = 0;
  const counted = stream.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, BufferSource>({
      transform(chunk, c) {
        read += chunk.length;
        if (size && read - lastReport > 1 << 20) {
          lastReport = read;
          ctx.progress(read / size);
        }
        c.enqueue(chunk);
      },
    }),
  );
  const reader = counted.pipeThrough(ts, { signal: ctx.signal }).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new TooBig();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

// ---- zstd frame header (RFC 8878 section 3.1.1.1) ----

/** The decompressed size the first frame declares, or null when it does not say. */
export function zstdContentSize(b: Uint8Array): number | null {
  if (b.length < 6) return null;
  const fhd = b[4];
  const fcsFlag = fhd >> 6;
  const single = (fhd >> 5) & 1;
  const dictBytes = [0, 1, 2, 4][fhd & 3];
  const fcsBytes = [single ? 1 : 0, 2, 4, 8][fcsFlag];
  if (!fcsBytes) return null;
  let p = 5 + (single ? 0 : 1) + dictBytes;
  if (p + fcsBytes > b.length) return null;
  let n = 0;
  for (let i = fcsBytes - 1; i >= 0; i--) n = n * 256 + b[p + i];
  return fcsBytes === 2 ? n + 256 : n;
}

// ---- format detection ----

export function detectFormat(b: Uint8Array): Algo | null {
  if (b[0] === 0x1f && b[1] === 0x8b) return "gzip";
  if (b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd) return "zstd";
  if (b.length > 2 && (b[0] & 0x0f) === 8 && b[0] >> 4 <= 7 && ((b[0] << 8) | b[1]) % 31 === 0) return "deflate";
  return null;
}

/** Text input that is all Base64 is read as Base64, since compressed data is usually pasted that way. */
async function inputBytes(input: Data, notes: string[]): Promise<Uint8Array> {
  if (typeof input !== "string") return asBytes(input);
  const clean = input.replace(/\s/g, "");
  if (clean.length >= 8 && /^[A-Za-z0-9+/_-]+=*$/.test(clean)) {
    try {
      const b = fromBase64(clean);
      notes.push("Read the input as Base64.");
      return b;
    } catch (e) {
      if (!(e instanceof EncodingError)) throw e;
    }
  }
  return new TextEncoder().encode(input);
}

const ratio = (inn: number, out: number): [string, string] => [
  "Ratio",
  inn === 0 ? "n/a" : `${((out / inn) * 100).toFixed(1)}%${out < inn && out > 0 ? ` (${(inn / out).toFixed(1)}× smaller)` : ""}`,
];

// ---- ops ----

async function compress(input: Data, o: Opts, ctx: Ctx): Promise<Result> {
  const algo = (o.algo as Algo) ?? "gzip";
  const level = LEVEL[String(o.level ?? "default")] ?? LEVEL.default;
  const notes: string[] = [];
  const size = input instanceof Blob ? input.size : typeof input === "string" ? new TextEncoder().encode(input).length : input.length;
  let out: Uint8Array;
  if (algo === "brotli" || algo === "zstd") {
    if (size > WASM_LIMIT) return fail(`${NAME[algo]} works in memory here and is limited to ${bytesLabel(WASM_LIMIT)}; the input is ${bytesLabel(size)}.`, { hint: "gzip and deflate stream and have no input limit." });
    const b = await asBytes(input);
    out = algo === "brotli" ? (await brotli()).compress(b, { quality: level.brotli }) : (await zstd()).compress(b, level.zstd);
    notes.push(`${NAME[algo]} ${algo === "brotli" ? "quality" : "level"} ${level[algo]}.`);
  } else {
    out = await pipe(input, new CompressionStream(algo), ctx, Infinity);
    if (o.level !== "default" && o.level !== undefined) notes.push(`The browser's ${NAME[algo]} has no level setting, so Fast and Best give the same result.`);
  }
  const stats: [string, string][] = [["In", bytesLabel(size)], ["Out", bytesLabel(out.length)], ratio(size, out.length)];
  if (out.length >= size && size > 0) notes.push("The output is not smaller: the input is short or already compressed.");
  if (o.output === "base64") return ok(toBase64(out), { notes, stats, filename: `compressed.${EXT[algo]}.b64.txt` });
  return ok(out, { notes, stats, filename: `compressed.${EXT[algo]}` });
}

async function decompress(input: Data, o: Opts, ctx: Ctx): Promise<Result> {
  const notes: string[] = [];
  if (input instanceof Blob && input.size > STREAM_OUT_LIMIT) return fail(`The file is over ${bytesLabel(STREAM_OUT_LIMIT)}, the most Collet holds in memory.`);
  const b = await inputBytes(input, notes);
  if (!b.length) return fail("The input is empty");
  let algo = (o.from as Algo | "auto") ?? "auto";
  if (algo === "auto") {
    const found = detectFormat(b);
    if (!found) return fail("No gzip, zstd or zlib header at the start, so the format is unknown.", { hint: "Brotli and raw deflate have no header: choose one of them under Format." });
    algo = found;
    notes.push(`Detected ${NAME[algo]}.`);
  }
  let out: Uint8Array;
  try {
    if (algo === "brotli") out = await unbrotli(b);
    else if (algo === "zstd") out = await unzstd(b);
    else out = await pipe(b, new DecompressionStream(algo), ctx, STREAM_OUT_LIMIT);
  } catch (e) {
    if (e instanceof TooBig) {
      const limit = algo === "brotli" || algo === "zstd" ? WASM_LIMIT : STREAM_OUT_LIMIT;
      return fail(`The decompressed data passed ${bytesLabel(limit)}, so Collet stopped.`, { hint: algo === "brotli" || algo === "zstd" ? `${NAME[algo]} runs in memory here with a ${bytesLabel(WASM_LIMIT)} limit.` : "Data this large is better handled with a command-line tool." });
    }
    if (ctx.signal.aborted) return fail("Cancelled");
    const kind = detectFormat(b);
    const hint = kind && kind !== algo ? `It starts like ${NAME[kind]}: choose Auto or ${NAME[kind]}.` : "Check that the whole file was copied, and that the format is right.";
    return fail(`This is not valid ${NAME[algo]} data, or it is cut short.`, { hint });
  }
  const stats: [string, string][] = [["In", bytesLabel(b.length)], ["Out", bytesLabel(out.length)], ratio(out.length, b.length)];
  return present(out, "decompressed", notes, stats);
}

async function unbrotli(b: Uint8Array): Promise<Uint8Array> {
  const m = await brotli();
  const ds = new m.DecompressStream();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let offset = 0;
  try {
    for (;;) {
      const r = ds.decompress(b.subarray(offset), 1 << 20);
      offset += r.input_offset;
      total += r.buf.length;
      if (total > WASM_LIMIT) throw new TooBig();
      chunks.push(r.buf);
      const code = r.code;
      r.free();
      if (code === m.BrotliStreamResultCode.ResultSuccess) break;
      if (code === m.BrotliStreamResultCode.NeedsMoreInput) throw new Error("truncated");
    }
  } finally {
    ds.free();
  }
  if (offset < b.length) throw new Error("trailing data");
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

async function unzstd(b: Uint8Array): Promise<Uint8Array> {
  // Checked here because the engine trusts the header: a bad one makes it allocate nonsense sizes.
  if (detectFormat(b) !== "zstd" || b.length < 6 || b[4] & 0x08) throw new Error("not zstd");
  const declared = zstdContentSize(b);
  if (declared !== null && declared > WASM_LIMIT) throw new TooBig();
  if (b.length > WASM_LIMIT) throw new TooBig();
  const z = await zstd();
  if (declared !== null) return z.decompress(b);
  // The frame does not say how big it is: grow the buffer until it fits.
  for (let size = Math.max(1 << 20, b.length * 8); ; size *= 4) {
    try {
      return z.decompress(b, { defaultHeapSize: Math.min(size, WASM_LIMIT) });
    } catch (e) {
      if (size >= WASM_LIMIT) throw e instanceof Error && /-70\b/.test(e.message) ? new TooBig() : e;
      if (!(e instanceof Error && /-70\b/.test(e.message))) throw e;
    }
  }
}

export const ops: Record<string, Op> = {
  // The "File" suffix makes the workbench hand files over as bytes, so text files are compressed exactly.
  compressFile: { label: "Compress", in: "bytes", out: "bytes", cost: "live", stream: true, run: compress },
  decompressFile: { label: "Decompress", in: "bytes", out: "bytes", cost: "live", stream: true, run: decompress },
};
