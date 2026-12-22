import { describe, expect, it } from "vitest";
import { ops, regexEscape } from "../../src/ops/escape";

const ctx = { signal: new AbortController().signal, progress() {} };
const esc = async (target: string, s: string, o = {}) => {
  const r = await ops.escape.run(s, { target, ...o }, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r.out as string;
};
const un = (target: string, s: string) => ops.unescape.run(s, { target }, ctx);
const unText = async (target: string, s: string) => {
  const r = await un(target, s);
  if (!r.ok) throw new Error(r.error.message);
  return r.out as string;
};

const SAMPLES = ["", "plain", 'say "hi"\n\ttab', "it's a `tick` ${x}", "back\\slash", "\u0000\u0001\u007f", "e\u0301 é 😀 \u2028", "\uFEFFbom\r\nCRLF"];

describe("escape round trips", () => {
  for (const target of ["json", "js", "html", "shell", "regex", "sql", "csv"]) {
    it(`${target}: unescape(escape(s)) === s`, async () => {
      for (const s of SAMPLES) {
        if ((target === "shell" || target === "sql") && s.includes("\0")) continue;
        const e = await esc(target, s);
        expect(await unText(target, target === "json" ? `"${e}"` : e)).toBe(s);
      }
    });
  }
});

describe("escape targets", () => {
  it("json and js", async () => {
    expect(await esc("json", 'a"b\\c\n\u0001')).toBe('a\\"b\\\\c\\n\\u0001');
    expect(await esc("json", "é😀", { ascii: true })).toBe("\\u00e9\\ud83d\\ude00");
    expect(await esc("js", "it's `x` ${y}\u2028\u00001")).toBe("it\\'s \\`x\\` \\${y}\\u2028\\x001");
    expect(await esc("js", "é😀", { ascii: true })).toBe("\\u00E9\\u{1F600}");
  });
  it("html", async () => {
    expect(await esc("html", `<a href="x">Tom & 'Jerry'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;");
    expect(await unText("html", "&eacute;&#233;&#xE9;&copy;&nbsp;&bogus; &amp")).toBe("ééé©\u00a0&bogus; &");
  });
  it("shell quotes like shlex.quote", async () => {
    expect(await esc("shell", "")).toBe("''");
    expect(await esc("shell", "safe/path-1.txt")).toBe("safe/path-1.txt");
    expect(await esc("shell", "it's $HOME")).toBe(`'it'"'"'s $HOME'`);
    expect(await unText("shell", `'a b' "c \\"d\\"" e\\ f`)).toBe('a b\nc "d"\ne f');
  });
  it("regex matches RegExp.escape", async () => {
    const native = (RegExp as unknown as { escape: (s: string) => string }).escape;
    for (const s of ["a.b*c", "1+1=2", "x-y,z", " \t\n", "path/to(1)", "😀\uD800", "foo bar"]) {
      expect(regexEscape(s)).toBe(native(s));
      expect(new RegExp(`^${regexEscape(s)}$`, "u").test(s) || /[\uD800-\uDFFF]/.test(s)).toBe(true);
    }
    expect(await unText("regex", "\\x31\\+1\\x3d2")).toBe("1+1=2");
  });
  it("sql and csv", async () => {
    expect(await esc("sql", "O'Brien")).toBe("'O''Brien'");
    expect(await unText("sql", "'O''Brien'")).toBe("O'Brien");
    expect(await esc("csv", "plain")).toBe("plain");
    expect(await esc("csv", 'a,"b"')).toBe('"a,""b"""');
    const r = await ops.escape.run("=SUM(A1)", { target: "csv" }, ctx);
    expect(r.ok && r.warnings?.[0]).toContain("formula");
  });
});

describe("unescape errors", () => {
  it("say what and where", async () => {
    const a = await un("json", '"bad \\x41"');
    expect(!a.ok && a.error).toMatchObject({ message: "\\x is not a JSON escape", line: 1, column: 6 });
    const b = await un("json", "a\\u12");
    expect(!b.ok && b.error.message).toBe("\\u needs four hex digits");
    const c = await un("shell", "'open");
    expect(!c.ok && c.error.message).toBe("A single quote is never closed");
    const d = await un("sql", "'a' b");
    expect(!d.ok && d.error.message).toBe("Text after the closing '");
    const e = await un("js", "x\\");
    expect(!e.ok && e.error.message).toBe("The text ends with a lone backslash");
    const f = await un("json", 'a"b');
    expect(!f.ok && f.error.message).toBe("An unescaped double quote inside a JSON string");
  });
  it("refuse NUL for shell and SQL", async () => {
    expect((await ops.escape.run("a\0b", { target: "shell" }, ctx)).ok).toBe(false);
    expect((await ops.escape.run("a\0b", { target: "sql" }, ctx)).ok).toBe(false);
  });
});

describe("review fixes", () => {
  it("leaves Object.prototype names alone and rejects short \\x in regex", async () => {
    expect(await unText("html", "&constructor; &toString;")).toBe("&constructor; &toString;");
    const r = await un("regex", "a\\x4");
    expect(!r.ok && r.error.message).toBe("\\x needs two hex digits");
  });
});
