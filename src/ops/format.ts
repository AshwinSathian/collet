import type { Lang, Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import type { SqlLanguage } from "sql-formatter";

type Plugin = Promise<object>;
const P = {
  babel: () => import("prettier/plugins/babel") as Plugin,
  estree: () => import("prettier/plugins/estree") as Plugin,
  typescript: () => import("prettier/plugins/typescript") as Plugin,
  postcss: () => import("prettier/plugins/postcss") as Plugin,
  html: () => import("prettier/plugins/html") as Plugin,
  markdown: () => import("prettier/plugins/markdown") as Plugin,
  yaml: () => import("prettier/plugins/yaml") as Plugin,
  graphql: () => import("prettier/plugins/graphql") as Plugin,
};

/** Prettier parser and the plugins it needs, per language choice. */
export const LANGS: Record<string, { name: string; parser: string; plugins: (keyof typeof P)[]; lang: Lang; ext: string }> = {
  js: { name: "JavaScript", parser: "babel", plugins: ["babel", "estree"], lang: "js", ext: "js" },
  ts: { name: "TypeScript", parser: "typescript", plugins: ["typescript", "estree"], lang: "js", ext: "ts" },
  json: { name: "JSON", parser: "json", plugins: ["babel", "estree"], lang: "json", ext: "json" },
  css: { name: "CSS", parser: "css", plugins: ["postcss"], lang: "css", ext: "css" },
  scss: { name: "SCSS", parser: "scss", plugins: ["postcss"], lang: "css", ext: "scss" },
  less: { name: "Less", parser: "less", plugins: ["postcss"], lang: "css", ext: "less" },
  // HTML formats the CSS and JavaScript inside <style> and <script> with their own plugins.
  html: { name: "HTML", parser: "html", plugins: ["html", "postcss", "babel", "estree"], lang: "html", ext: "html" },
  vue: { name: "Vue", parser: "vue", plugins: ["html", "postcss", "babel", "estree", "typescript"], lang: "html", ext: "vue" },
  markdown: { name: "Markdown", parser: "markdown", plugins: ["markdown"], lang: "md", ext: "md" },
  yaml: { name: "YAML", parser: "yaml", plugins: ["yaml"], lang: "yaml", ext: "yaml" },
  graphql: { name: "GraphQL", parser: "graphql", plugins: ["graphql"], lang: "plain", ext: "graphql" },
  sql: { name: "SQL", parser: "", plugins: [], lang: "sql", ext: "sql" },
};

const firstLine = (m: string) => m.split("\n")[0].replace(/\s*\(\d+:\d+\)$/, "").replace(/^(SyntaxError|CssSyntaxError): /, "");

async function prettier(text: string, o: Opts, l: (typeof LANGS)[string]): Promise<Result> {
  const [{ format }, ...plugins] = await Promise.all([import("prettier/standalone"), ...l.plugins.map((p) => P[p]())]);
  try {
    const out = await format(text, {
      parser: l.parser,
      plugins: plugins as never[],
      printWidth: Math.min(Math.max(Number(o.width) || 80, 20), 320),
      tabWidth: o.indent === "4" ? 4 : 2,
      useTabs: o.indent === "tab",
      semi: o.semi !== false,
      singleQuote: o.single === true,
    });
    return ok(out, { lang: l.lang, stats: [["Language", l.name], ["Lines", String(out.split("\n").length - 1)]], filename: `formatted.${l.ext}` });
  } catch (e) {
    const err = e as { message?: string; loc?: { start?: { line: number; column: number } } };
    const at = err.loc?.start;
    if (at || /SyntaxError|Unexpected|Unterminated|expected/i.test(err.message ?? "")) {
      return fail(firstLine(err.message ?? "Syntax error"), { line: at?.line, column: at?.column, hint: `Prettier could not parse this as ${l.name}. Check the language choice.` });
    }
    if (e instanceof RangeError) return fail("The input is nested too deeply for Prettier to format.", { hint: "Prettier works recursively; split the input or reduce the nesting." });
    throw e;
  }
}

async function sql(text: string, o: Opts): Promise<Result> {
  const { format } = await import("sql-formatter");
  const language = String(o.dialect || "sql") as SqlLanguage;
  try {
    const out = format(text, {
      language,
      tabWidth: o.indent === "4" ? 4 : 2,
      useTabs: o.indent === "tab",
      keywordCase: "upper",
      expressionWidth: Math.min(Math.max(Number(o.width) || 80, 20), 320) / 2,
    });
    return ok(out, { lang: "sql", stats: [["Language", "SQL"], ["Dialect", String(o.dialect || "sql")]], filename: "formatted.sql" });
  } catch (e) {
    const m = /^(.*?)(?: at line (\d+) column (\d+))?\.?$/.exec(String((e as Error).message).split("\n")[0]);
    if (/Parse error|Unexpected|Unsupported/i.test(m?.[1] ?? "")) {
      return fail(m![1].replace(/^Parse error: /, "").replace(/^Parse error at token: /, "Unexpected "), {
        line: m![2] ? Number(m![2]) : undefined,
        column: m![3] ? Number(m![3]) : undefined,
        hint: "sql-formatter could not read this statement. Try another dialect; each knows different keywords and quoting.",
      });
    }
    throw e;
  }
}

export async function formatCode(text: string, o: Opts): Promise<Result> {
  if (!text.trim()) return fail("The input is empty", { hint: "Paste code and choose its language." });
  const key = String(o.lang || "js");
  const l = LANGS[key];
  if (!l) return fail(`Unknown language “${key}”`);
  return key === "sql" ? sql(text, o) : prettier(text, o, l);
}

export const ops: Record<string, Op> = {
  format: { label: "Format code", in: "text", out: "text", cost: "live", run: async (i, o) => formatCode(await asText(i), o) },
};
