import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";

// Regular expressions in two flavours: the browser's own (JavaScript) and RE2 through re2js,
// which runs in linear time and so cannot be made to hang.

export const MAX_MATCHES = 1000;

export interface Group {
  n: number;
  name?: string;
  start: number;
  end: number;
  text: string | null;
}
export interface Match {
  start: number;
  end: number;
  text: string;
  groups: Group[];
}
export interface RegexView {
  flavor: "js" | "re2";
  matches: Match[];
  total: number;
  truncated: boolean;
  groupCount: number;
  replaced?: string;
  global: boolean;
}

class PatternError extends Error {}

/** Names of capturing groups in order (undefined for unnamed ones), read from the pattern source. */
export function groupNames(src: string): (string | undefined)[] {
  const out: (string | undefined)[] = [];
  let depth = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === "[") depth++;
    else if (c === "]" && depth > 0) depth--;
    else if (c === "(" && depth === 0) {
      if (src[i + 1] !== "?") out.push(undefined);
      else {
        const m = /^\(\?P?<([A-Za-z_$][\w$]*)>/.exec(src.slice(i));
        if (m) out.push(m[1]);
      }
    }
  }
  return out;
}

const cleanJsError = (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e);
  const t = msg.replace(/^Invalid regular expression: (?:\/.*\/[a-z]*: )?/s, "").replace(/^SyntaxError: /, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function checkFlags(flags: string, flavor: string): string[] {
  const warnings: string[] = [];
  const allowed = flavor === "re2" ? "gims" : "dgimsuvy";
  for (const f of flags) {
    if (!"dgimsuvy".includes(f)) throw new PatternError(`“${f}” is not a regular expression flag. JavaScript has d, g, i, m, s, u, v and y`);
    if (flags.indexOf(f) !== flags.lastIndexOf(f)) throw new PatternError(`The ${f} flag is given twice`);
    if (!allowed.includes(f)) warnings.push(`RE2 has no ${f} flag; it was ignored.`);
  }
  if (flags.includes("u") && flags.includes("v")) throw new PatternError("Use either u or v, not both: v is the newer form of u");
  return warnings;
}

type Engine = {
  matches(text: string, global: boolean): { list: Match[]; total: number };
  replace(text: string, repl: string, global: boolean): string;
  groupCount: number;
};

function jsEngine(pattern: string, flags: string): Engine {
  let re: RegExp;
  let user: RegExp;
  try {
    user = new RegExp(pattern, flags);
    re = new RegExp(pattern, [...new Set(flags.replace("g", "") + "dg")].join(""));
  } catch (e) {
    throw new PatternError(cleanJsError(e));
  }
  const names = groupNames(pattern);
  const count = new RegExp(`${pattern}|`, flags.replace(/[gy]/g, "")).exec("")!.length - 1;
  return {
    groupCount: count,
    matches(text, global) {
      const list: Match[] = [];
      let total = 0;
      for (const m of text.matchAll(re)) {
        total++;
        if (list.length < MAX_MATCHES) {
          const ind = (m as RegExpMatchArray & { indices: ([number, number] | undefined)[] }).indices;
          list.push({
            start: m.index!,
            end: m.index! + m[0].length,
            text: m[0],
            groups: Array.from({ length: m.length - 1 }, (_, k) => ({ n: k + 1, name: names.length === count ? names[k] : undefined, start: ind[k + 1]?.[0] ?? -1, end: ind[k + 1]?.[1] ?? -1, text: m[k + 1] ?? null })),
          });
        }
        if (!global) break;
      }
      return { list, total };
    },
    replace: (text, repl) => text.replace(user, repl),
  };
}

async function re2Engine(pattern: string, flags: string): Promise<Engine> {
  const { RE2JS } = await import("re2js");
  let bits = 0;
  if (flags.includes("i")) bits |= RE2JS.CASE_INSENSITIVE;
  if (flags.includes("m")) bits |= RE2JS.MULTILINE;
  if (flags.includes("s")) bits |= RE2JS.DOTALL;
  let re: InstanceType<typeof RE2JS>;
  try {
    re = RE2JS.compile(pattern, bits);
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).replace(/^error parsing regexp: /, "");
    throw new PatternError(msg.charAt(0).toUpperCase() + msg.slice(1) + (/\(\?<?[=!]|\\[1-9]|\\k</.test(pattern) ? ". RE2 has no lookaround or backreferences; that is what keeps it linear" : ""));
  }
  const byIndex: Record<number, string> = {};
  for (const [k, v] of Object.entries(re.namedGroups())) byIndex[v] = k;
  const count = re.groupCount();
  return {
    groupCount: count,
    matches(text, global) {
      const m = re.matcher(text);
      const list: Match[] = [];
      let total = 0;
      while (m.find()) {
        total++;
        if (list.length < MAX_MATCHES) {
          list.push({
            start: m.start(),
            end: m.end(),
            text: m.group() ?? "",
            groups: Array.from({ length: count }, (_, k) => ({ n: k + 1, name: byIndex[k + 1], start: m.start(k + 1), end: m.end(k + 1), text: m.group(k + 1) })),
          });
        }
        if (!global) break;
      }
      return { list, total };
    },
    replace: (text, repl, global) => (global ? re.matcher(text).replaceAll(repl) : re.matcher(text).replaceFirst(repl)),
  };
}

async function engine(o: Opts): Promise<{ e: Engine; warnings: string[]; flags: string; flavor: "js" | "re2" }> {
  const pattern = String(o.pattern ?? "");
  const flags = String(o.flags ?? "").replace(/\s/g, "");
  const flavor = o.flavor === "re2" ? "re2" : "js";
  if (!pattern) throw new PatternError("Type a pattern");
  const warnings = checkFlags(flags, flavor);
  return { e: flavor === "re2" ? await re2Engine(pattern, flags) : jsEngine(pattern, flags), warnings, flags, flavor };
}

export async function test(text: string, o: Opts): Promise<Result> {
  let x: Awaited<ReturnType<typeof engine>>;
  try {
    x = await engine(o);
  } catch (e) {
    if (e instanceof PatternError) return fail(e.message);
    throw e;
  }
  const global = x.flags.includes("g");
  const { list, total } = x.e.matches(text, global);
  const notes: string[] = [];
  const warnings = [...x.warnings];
  if (!global && total) notes.push("Without the g flag only the first match counts. Add g to see every match.");
  if (total > list.length) warnings.push(`Showing the first ${MAX_MATCHES} of ${total.toLocaleString("en-US")} matches.`);
  const repl = o.replacement;
  const view: RegexView = { flavor: x.flavor, matches: list, total, truncated: total > list.length, groupCount: x.e.groupCount, global };
  if (typeof repl === "string" && repl !== "") view.replaced = x.e.replace(text, repl, global);
  const out = list.map((m, i) => `${i + 1}\t${m.start}-${m.end}\t${m.text}${m.groups.map((g) => `\t${g.name ?? g.n}=${g.text ?? ""}`).join("")}`).join("\n");
  return ok(out, { view, notes, warnings, stats: [["Matches", total.toLocaleString("en-US")]] });
}

export async function replace(text: string, o: Opts): Promise<Result> {
  try {
    const x = await engine(o);
    return ok(x.e.replace(text, String(o.replacement ?? ""), x.flags.includes("g")), { warnings: x.warnings });
  } catch (e) {
    if (e instanceof PatternError) return fail(e.message);
    throw e;
  }
}

export const ops: Record<string, Op> = {
  test: { label: "Test a regular expression", in: "text", out: "view", cost: "live", run: async (i, o) => test(await asText(i), o) },
  replace: { label: "Replace with a regular expression", in: "text", out: "text", cost: "live", run: async (i, o) => replace(await asText(i), o) },
};
