import { toBase64, fromBase64 } from "../core/bytes";
import type { Control } from "../core/tool";

// Share links. State goes in the URL fragment as deflate-raw compressed JSON, Base64url encoded.
// Options marked secret never go in. Input goes in only when the person asks.

export const MAX_LINK = 8192;

export class ShareError extends Error {}

export interface ToolState { v: 1; t: string; m?: string; o?: Record<string, string | number | boolean>; i?: string; s?: string }
export interface PipeState { v: 1; p: { op: string; o?: Record<string, string | number | boolean> }[]; i?: string }

async function pipeThrough(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
  // A writer instead of Blob.stream().pipeThrough(): Firefox logs a failed internal pipe as a console error even when the caller catches it.
  const w = stream.writable.getWriter();
  w.write(data as BufferSource).catch(() => {});
  w.close().catch(() => {});
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function encode(state: ToolState | PipeState): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(state));
  return toBase64(await pipeThrough(json, new CompressionStream("deflate-raw")), true);
}

/** Largest decompressed link Collet reads. A crafted link could otherwise inflate to gigabytes and hang the tab. */
export const MAX_DECODED = 2 * 1024 * 1024;

export async function decode(s: string): Promise<unknown> {
  if (s.length > MAX_LINK * 2) throw new ShareError("This link is too long to be one Collet made.");
  const ds = new DecompressionStream("deflate-raw");
  const w = ds.writable.getWriter();
  w.write(fromBase64(s) as BufferSource).catch(() => {});
  w.close().catch(() => {});
  const reader = ds.readable.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_DECODED) {
      void reader.cancel().catch(() => {});
      throw new ShareError("This link unpacks to more than 2 MB, more than any Collet link holds, so nothing from it was loaded.");
    }
    parts.push(value);
  }
  const json = new Uint8Array(total);
  let at = 0;
  for (const p of parts) (json.set(p, at), (at += p.length));
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
}


/** Keeps only options the tool defines, with values of the right type; drops secrets. Reports what it dropped. */
export function cleanOptions(controls: Control[], o: unknown, dropped: string[]): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!o || typeof o !== "object") return out;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    const c = controls.find((x) => x.id === k);
    if (!c || c.secret) {
      dropped.push(k);
      continue;
    }
    const ok =
      (c.type === "toggle" && typeof v === "boolean") ||
      (c.type === "number" && typeof v === "number" && Number.isFinite(v) && (c.min === undefined || v >= c.min) && (c.max === undefined || v <= c.max)) ||
      (c.type === "select" && typeof v === "string" && !!c.choices?.some(([x]) => x === v)) ||
      ((c.type === "text" || c.type === "textarea") && typeof v === "string" && v.length < 4096);
    if (ok) out[k] = v as string | number | boolean;
    else dropped.push(k);
  }
  return out;
}

/** Parses a tool link fragment and checks it against the tool. */
export async function readToolState(hash: string, tool: { id: string; options: Control[]; modes: { id: string }[]; secondInput?: { secret?: boolean } }) {
  const m = /^#s=([A-Za-z0-9_-]+)$/.exec(hash);
  if (!m) return null;
  let raw: unknown;
  try {
    raw = await decode(m[1]);
  } catch (e) {
    if (e instanceof ShareError) throw e;
    throw new ShareError("This link is damaged or incomplete, so nothing from it was loaded.");
  }
  const st = raw as Partial<ToolState>;
  if (!st || st.v !== 1 || st.t !== tool.id) throw new ShareError("This link was made for a different tool or a newer version of Collet.");
  const dropped: string[] = [];
  const opts = cleanOptions(tool.options, st.o, dropped);
  const mode = typeof st.m === "string" && tool.modes.some((x) => x.id === st.m) ? st.m : undefined;
  return {
    mode,
    opts,
    input: typeof st.i === "string" ? st.i : undefined,
    second: typeof st.s === "string" && !tool.secondInput?.secret ? st.s : undefined,
    dropped,
  };
}
