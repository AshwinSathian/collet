/// <reference lib="webworker" />
import type { Data, Op, Opts, Result } from "../core/types";

const modules = import.meta.glob<{ ops: Record<string, Op> }>("../ops/*.ts");

export type ToWorker = { t: "run"; token: number; op: string; input: Data; opts: Opts };
export type FromWorker = { t: "progress"; token: number; f: number } | { t: "start"; token: number; first: boolean } | { t: "done"; token: number; result: Result };

/** Ops that have finished once in this worker. The first run of an op may download its engine (jq, Prettier plugins). */
const warm = new Set<string>();

async function resolveOp(id: string): Promise<Op> {
  const [mod, key] = id.split(".");
  const load = modules[`../ops/${mod}.ts`];
  if (!load) throw new Error(`Unknown op module ${mod}`);
  const op = (await load()).ops[key];
  if (!op) throw new Error(`Unknown op ${id}`);
  return op;
}

const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const { token, op: id, input, opts } = e.data;
  const ctl = new AbortController();
  let result!: Result;
  let op: Op | null = null;
  try {
    op = await resolveOp(id);
  } catch {
    result = { ok: false, error: { message: "The tool's code failed to load. Check your connection and try again.", hint: "retry" } };
  }
  if (op) {
    post({ t: "start", token, first: !warm.has(id) });
    try {
      result = await op.run(input, opts, { signal: ctl.signal, progress: (f) => post({ t: "progress", token, f }) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // An engine fetched on first use can fail to load too; that is a network problem, not a bug.
      result = /dynamically imported module|Importing a module script failed|Failed to fetch|NetworkError|WebAssembly\.instantiate|wasm/i.test(msg)
        ? { ok: false, error: { message: "Part of this tool failed to load. Check your connection and try again.", hint: "retry" } }
        : { ok: false, error: { message: msg, bug: true } };
    }
  }
  if (op) warm.add(id);
  const transfer = result.ok && result.out instanceof Uint8Array ? [result.out.buffer as ArrayBuffer] : [];
  post({ t: "done", token, result }, transfer);
};
