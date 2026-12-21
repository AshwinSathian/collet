import { describe, expect, it } from "vitest";
import { LANGS, ops } from "../../src/ops/format";
import tool from "../../src/tools/format";

const ctx = { signal: new AbortController().signal, progress() {} };
const fmt = (s: string, o = {}) => ops.format.run(s, { lang: "js", width: 80, indent: "2", semi: true, single: false, dialect: "sql", ...o }, ctx);

describe("format", () => {
  it("formats the sample", async () => {
    const r = await fmt(tool.sample);
    expect(r.ok && r.out).toContain(tool.check);
  });

  it("every language choice has a parser entry", () => {
    for (const [v] of tool.options.find((c) => c.id === "lang")!.choices!) expect(LANGS[v], v).toBeDefined();
  });

  it.each([
    ["ts", "function f(a:number):string{return `${a}`}", 'function f(a: number): string {\n  return `${a}`;\n}\n'],
    ["json", '{"a":1,"b":[1,2]}', '{ "a": 1, "b": [1, 2] }\n'],
    ["css", "a{color:red;margin:0 auto}", "a {\n  color: red;\n  margin: 0 auto;\n}\n"],
    ["scss", "$c:red;a{b{color:$c}}", "$c: red;\na {\n  b {\n    color: $c;\n  }\n}\n"],
    ["html", "<div><p>Zoë 😀</p><script>let a=1</script></div>", "<div>\n  <p>Zoë 😀</p>\n  <script>\n    let a = 1;\n  </script>\n</div>\n"],
    ["markdown", "# T\n* a\n* b", "# T\n\n- a\n- b\n"],
    ["yaml", "a:   1\nb:\n    - x", "a: 1\nb:\n  - x\n"],
    ["graphql", "query{user(id:1){name}}", "query {\n  user(id: 1) {\n    name\n  }\n}\n"],
  ])("formats %s", async (lang, input, want) => {
    const r = await fmt(input, { lang });
    expect(r.ok && r.out).toBe(want);
  });

  it("applies quotes, semicolons, tabs and width", async () => {
    const r = await fmt('const a = "x"', { single: true, semi: false });
    expect(r.ok && r.out).toBe("const a = 'x'\n");
    const t = await fmt("function f(){return 1}", { indent: "tab" });
    expect(t.ok && t.out).toBe("function f() {\n\treturn 1;\n}\n");
  });

  it("formats SQL per dialect in upper case", async () => {
    const r = await fmt("select a,b from t where x=1", { lang: "sql", dialect: "postgresql" });
    expect(r.ok && r.out).toBe("SELECT\n  a,\n  b\nFROM\n  t\nWHERE\n  x = 1");
    const l = await fmt("select `a b` from t", { lang: "sql", dialect: "mysql" });
    expect(l.ok && l.out).toBe("SELECT\n  `a b`\nFROM\n  t");
  });

  it("reports Prettier syntax errors with line and column", async () => {
    const r = await fmt("const a = {\n  b: 1,,\n}");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatchObject({ line: 2, column: 8 });
      expect(r.error.message).toBe("Unexpected token");
    }
    const ts = await fmt("let a: number = 1", { lang: "js" });
    expect(!ts.ok && ts.error.hint).toMatch(/Check the language choice/);
    const css = await fmt("a { color: red;\n  b {", { lang: "css" });
    expect(!css.ok && css.error).toMatchObject({ line: 2, message: "Unclosed block" });
  });

  it("reports SQL errors with line and column", async () => {
    const r = await fmt("select a from b where c=1 $$", { lang: "sql", dialect: "sqlite" });
    expect(!r.ok && r.error).toMatchObject({ line: 1, column: 27, message: 'Unexpected "$$"' });
  });

  it("refuses empty input", async () => {
    const r = await fmt("\n ");
    expect(!r.ok && r.error.message).toBe("The input is empty");
  });
});

describe("deep nesting", () => {
  it("reports nesting Prettier cannot handle instead of throwing", async () => {
    const { ops } = await import("../../src/ops/format");
    const deep = "[".repeat(5000) + "]".repeat(5000);
    const r = await ops.format.run(deep, { lang: "json" }, { signal: new AbortController().signal, progress() {} });
    expect(r.ok).toBe(false);
  });
});
