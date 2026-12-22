import { JsonError, parse, print } from "../core/jsonast";
import type { Op, Opts, Result } from "../core/types";
import { asText, bytesLabel, fail, lineCol, ok } from "../core/types";

const indentOf = (o: Opts) => (o.indent === "tab" ? "\t" : " ".repeat(Number(o.indent ?? 2)));

export function formatJson(text: string, o: Opts, minify: boolean): Result {
  try {
    const p = parse(text, o.loose !== false);
    const out = print(p.root, { indent: minify ? "" : indentOf(o), sortKeys: o.sort === true });
    const notes: string[] = [];
    const warnings: string[] = [];
    if (p.comments || p.trailingCommas) {
      const parts = [];
      if (p.comments) parts.push(`${p.comments} comment${p.comments > 1 ? "s" : ""}`);
      if (p.trailingCommas) parts.push(`${p.trailingCommas} trailing comma${p.trailingCommas > 1 ? "s" : ""}`);
      (p.comments ? warnings : notes).push(`Removed ${parts.join(" and ")} to make strict JSON.`);
    }
    for (const d of p.duplicates.slice(0, 3)) {
      const { line } = lineCol(text, d.at);
      warnings.push(`Key “${d.key}” appears twice in one object (line ${line}). JSON.parse keeps the last one.`);
    }
    return ok(out, {
      lang: "json",
      notes,
      warnings,
      stats: [
        ["Valid JSON", "yes"],
        ["Depth", String(p.depth)],
        ["Size", bytesLabel(new TextEncoder().encode(out).length)],
      ],
      filename: "formatted.json",
    });
  } catch (e) {
    if (e instanceof JsonError) {
      const { line, column } = lineCol(text, e.at);
      return fail(e.message, { line, column, hint: e.hint });
    }
    throw e;
  }
}

export const ops: Record<string, Op> = {
  format: { label: "Format JSON", in: "text", out: "text", cost: "live", run: async (i, o) => formatJson(await asText(i), o, false) },
  minify: { label: "Minify JSON", in: "text", out: "text", cost: "live", run: async (i, o) => formatJson(await asText(i), o, true) },
};
