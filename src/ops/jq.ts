import type { Op, Opts, Result } from "../core/types";
import { asText, bytesLabel, fail, ok } from "../core/types";

type Jq = Awaited<ReturnType<typeof import("jq-wasm").loadJq>>;
let engine: Promise<Jq> | null = null;
const load = () => (engine ??= import("jq-wasm").then((m) => m.loadJq()).catch((e) => ((engine = null), Promise.reject(e))));

/** Turns jq's stderr into a message, and a position when it names one. */
export function jqError(stderr: string, exitCode: number): Result {
  const lines = stderr.trim().split("\n").filter((l) => !/^jq: \d+ compile errors?$/.test(l));
  const first = lines[0] ?? `jq stopped with exit code ${exitCode}`;
  // Compile errors: "jq: error: syntax error, ... at <top-level>, line 1, column 8:" then the filter and a caret.
  const compile = /^jq: error: (.*?)(?: at <top-level>, line (\d+), column (\d+):?|:?)$/.exec(first);
  if (exitCode === 3 && compile) {
    const where = compile[2] ? ` (filter line ${compile[2]}, column ${compile[3]})` : "";
    return fail(`Filter error${where}: ${compile[1]}`, { hint: "The problem is in the filter, not the JSON." });
  }
  const parse = /^jq: parse error: (.*?) at line (\d+), column (\d+)$/.exec(first);
  if (parse) return fail(`The input is not valid JSON: ${parse[1]}`, { line: Number(parse[2]), column: Number(parse[3]) });
  const runtime = /^jq: error \(at [^)]*\): (.*)$/.exec(first);
  if (runtime) return fail(`jq: ${runtime[1]}`, { hint: "The filter is valid but met a value it cannot handle. Add ? after that step to skip such values, or check the input's shape." });
  return fail(first.replace(/^jq: (error: )?/, "jq: "));
}

export const JQ_LIMIT = 16 * 1024 * 1024;
const tooBig = (n: number) => `This input is ${bytesLabel(n)}; jq here takes up to ${bytesLabel(JQ_LIMIT)}.`;

export async function runJq(text: string, o: Opts): Promise<Result> {
  const filter = String(o.filter ?? "").trim() || ".";
  if (!text.trim() && o.slurp !== true) return fail("The input is empty", { hint: "Paste JSON. Several values one after another are fine." });
  const flags: string[] = [];
  if (o.raw === true) flags.push("-r");
  if (o.compact === true) flags.push("-c");
  if (o.slurp === true) flags.push("-s");
  if (o.sort === true) flags.push("-S");
  // jq's WebAssembly build has a fixed memory and aborts at about 20 MB of JSON (measured with scripts/limits.mjs).
  if (text.length > JQ_LIMIT) return fail(tooBig(text.length), { hint: "Filter a smaller part, or query the file with the SQL tool, which reads JSON of any size your browser can hold." });
  const jq = await load();
  let r: ReturnType<Jq["raw"]>;
  try {
    r = jq.raw(text, filter, flags);
  } catch (e) {
    if (!/Aborted|memory/i.test(String(e))) throw e;
    engine = null; // an aborted instance cannot be reused
    return fail("jq ran out of memory on this input.", { hint: "Filter a smaller part, or query the file with the SQL tool." });
  }
  if (r.exitCode !== 0 && !r.stdout) return jqError(r.stderr, r.exitCode);
  const out = r.stdout.replace(/\n$/, "");
  const notes: string[] = [];
  const warnings: string[] = [];
  if (r.exitCode !== 0) warnings.push(`Stopped early: ${r.stderr.trim().split("\n")[0]}`);
  else if (r.stderr.trim()) notes.push(r.stderr.trim().split("\n")[0]);
  if (!out) notes.push("The filter produced no output.");
  return ok(out, {
    lang: o.raw === true ? "plain" : "json",
    notes,
    warnings,
    stats: [["Filter", filter.length > 40 ? `${filter.slice(0, 40)}…` : filter], ["Output", bytesLabel(new TextEncoder().encode(out).length)], ["Engine", jq.version]],
    filename: o.raw === true ? "jq-output.txt" : "jq-output.json",
  });
}

export const ops: Record<string, Op> = {
  run: { label: "Run a jq filter", in: "text", out: "text", cost: "live", run: async (i, o) => runJq(await asText(i), o) },
};
