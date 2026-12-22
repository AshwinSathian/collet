export type Data = string | Uint8Array | Blob;
export type Opts = Record<string, string | number | boolean>;
export type Lang = "json" | "yaml" | "xml" | "toml" | "csv" | "sql" | "js" | "css" | "html" | "md" | "plain";

export interface OpError {
  message: string;
  line?: number;
  column?: number;
  hint?: string;
  /** Set when the op threw instead of returning an error: a bug in Collet. */
  bug?: boolean;
}

export type Result =
  | {
      ok: true;
      out: string | Uint8Array;
      lang?: Lang;
      /** Facts about the result. */
      notes?: string[];
      /** Notes the reader must not miss: data changed or dropped, a security risk, a result that may be wrong. */
      warnings?: string[];
      stats?: [string, string][];
      view?: unknown;
      filename?: string;
      /** Column-aligned text, such as a hex dump: the output pane scrolls sideways instead of wrapping. */
      nowrap?: boolean;
    }
  | { ok: false; error: OpError };

export type EngineName = "jq" | "sqlite" | "brotli" | "zstd";

export interface Ctx {
  signal: AbortSignal;
  progress(fraction: number): void;
}

export interface Op {
  label: string;
  in: "text" | "bytes" | "none";
  out: "text" | "bytes" | "view";
  cost: "live" | "run";
  stream?: boolean;
  run(input: Data, opts: Opts, ctx: Ctx): Result | Promise<Result>;
}

export const ok = (out: string | Uint8Array, extra: Omit<Extract<Result, { ok: true }>, "ok" | "out"> = {}): Result => ({
  ok: true,
  out,
  ...extra,
});
export const fail = (message: string, extra: Omit<OpError, "message"> = {}): Result => ({
  ok: false,
  error: { message, ...extra },
});

/** Input as text. Bytes are decoded as UTF-8; a Blob is read whole. */
export async function asText(input: Data): Promise<string> {
  if (typeof input === "string") return input;
  if (input instanceof Uint8Array) return new TextDecoder().decode(input);
  return input.text();
}

/** Input as bytes. Text is encoded as UTF-8; a Blob is read whole. */
export async function asBytes(input: Data): Promise<Uint8Array> {
  if (typeof input === "string") return new TextEncoder().encode(input);
  if (input instanceof Uint8Array) return input;
  return new Uint8Array(await input.arrayBuffer());
}

/** 1-based line and column of a UTF-16 offset in text. */
export function lineCol(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let last = -1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      last = i;
    }
  }
  return { line, column: offset - last };
}

export const bytesLabel = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
