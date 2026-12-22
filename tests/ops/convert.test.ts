import { describe, expect, it } from "vitest";
import { ops, sniff } from "../../src/ops/convert";
import tool from "../../src/tools/convert";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = (s: string, o = {}) => ops.convert.run(s, { from: "auto", to: "json", indent: "2", typed: true, ...o }, ctx);
const out = async (s: string, o = {}) => {
  const r = await run(s, o);
  if (!r.ok) throw new Error(r.error.message);
  return r;
};

describe("sniff", () => {
  it.each([
    ['{"a":1}', "json"],
    ["[1,2]", "json"],
    ['{"a":1}\n{"a":2}\n', "jsonl"],
    ["a: 1\nb:\n  - x\n", "yaml"],
    ["---\nkey: value", "yaml"],
    ['title = "x"\n[owner]\nname = "Tom"', "toml"],
    ['[server]\nhost = "a"\nport = 8080', "toml"],
    ["name,age\nAda,36\nAlan,41", "csv"],
    ["name\tage\nAda\t36", "csv"],
    ['<?xml version="1.0"?><a/>', "xml"],
    ["<root><a>1</a></root>", "xml"],
  ])("%j is %s", (s, f) => expect(sniff(s)).toBe(f));
});

describe("convert", () => {
  it("runs the sample and keeps the big integer", async () => {
    const r = await out(tool.sample);
    expect(r.out).toContain(tool.check);
    expect(r.out).toContain('"path": "/invoices",\n      "timeout": 30');
    expect(r.warnings?.join(" ")).toMatch(/Comments were dropped/);
    expect(r.notes?.join(" ")).toMatch(/alias/);
  });

  it("JSON to YAML keeps big integers and unicode", async () => {
    const r = await out('{"id": 12345678901234567890, "name": "Zoë 😀", "n": null}', { to: "yaml" });
    expect(r.out).toBe('id: 12345678901234567890\nname: Zoë 😀\nn: null\n');
  });

  it("JSON with comments says they were dropped", async () => {
    const r = await out('{"a": 1 // one\n}', { to: "yaml" });
    expect(r.warnings).toContain("1 comment was dropped.");
  });

  it("notes decimals that lose precision", async () => {
    const r = await out('{"x": 0.12345678901234567890123}', { to: "yaml" });
    expect(r.warnings?.[0]).toMatch(/more than 17 significant digits/);
  });

  it("JSON to CSV flattens nested values and empties nulls", async () => {
    const r = await out('[{"id":1,"a":{"city":"Pune"},"tags":["x","y"],"z":null},{"id":2,"q":"he said \\"hi\\", ok"}]', { to: "csv" });
    expect(r.out).toBe('id,a.city,tags.0,tags.1,z,q\n1,Pune,x,y,,\n2,,,,,"he said ""hi"", ok"');
    expect(r.notes?.join(" ")).toMatch(/dotted names/);
    expect(r.warnings?.join(" ")).toMatch(/1 null was written as empty/);
  });

  it("CSV to JSON types safe values only", async () => {
    const r = await out("id,zip,big,ok,price,name\n1,007,12345678901234567890,true,2.50,\"Lovelace, Ada\"");
    expect(r.out).toBe('[\n  {\n    "id": 1,\n    "zip": "007",\n    "big": "12345678901234567890",\n    "ok": true,\n    "price": "2.50",\n    "name": "Lovelace, Ada"\n  }\n]');
    const s = await out("id\n1", { from: "csv", typed: false });
    expect(s.out).toContain('"id": "1"');
  });

  it("TOML to JSON turns dates into strings", async () => {
    const r = await out('title = "TOML"\n# c\n[owner]\ndob = 1979-05-27T07:32:00Z\nday = 1979-05-27');
    expect(r.out).toContain('"dob": "1979-05-27T07:32:00.000Z"');
    expect(r.out).toContain('"day": "1979-05-27"');
    expect(r.warnings?.join(" ")).toMatch(/2 TOML dates became strings/);
  });

  it("JSON to TOML drops nulls, wraps arrays, stringifies huge integers, notes reordering", async () => {
    const r = await out('{"a":{"b":1},"c":2,"d":null,"big":123456789012345678901234}', { to: "toml" });
    expect(r.out).toContain("c = 2");
    expect(r.out).toContain('big = "123456789012345678901234"');
    expect(r.out).toContain("[a]\nb = 1");
    const w = r.warnings!.join(" ");
    expect(w).toMatch(/1 null value was left out/);
    expect(w).toMatch(/outside TOML's 64-bit range/);
    const n = r.notes!.join(" ");
    expect(n).toMatch(/keys moved/);
    const arr = await out("[1,2]", { to: "toml" });
    expect(arr.out).toBe("items = [ 1, 2 ]\n");
  });

  it("XML to JSON uses @ for attributes and #text for text", async () => {
    const r = await out('<?xml version="1.0"?>\n<!-- c -->\n<cat id="1"><item n="a">One</item><item>Two &amp; 3</item></cat>');
    expect(JSON.parse(r.out as string)).toEqual({ cat: { item: [{ "#text": "One", "@n": "a" }, "Two & 3"], "@id": "1" } });
  });

  it("JSON to XML wraps when there is no single root and fixes bad names", async () => {
    const r = await out('{"a":1,"b":{"@x":"y","#text":"t"},"2nd":"z"}', { to: "xml" });
    expect(r.out).toBe('<root>\n  <a>1</a>\n  <b x="y">t</b>\n  <_2nd>z</_2nd>\n</root>');
    expect(r.notes?.join(" ")).toMatch(/wrapped in <root>/);
    expect(r.warnings?.join(" ")).toMatch(/not a valid XML name/);
  });

  it("JSONL both ways", async () => {
    const r = await out('{"a":1}\n\n{"a":12345678901234567890}\n');
    expect(r.out).toBe('[\n  {\n    "a": 1\n  },\n  {\n    "a": 12345678901234567890\n  }\n]');
    const back = await out('[{"a":1},{"b":[1,2]}]', { to: "jsonl" });
    expect(back.out).toBe('{"a":1}\n{"b":[1,2]}');
  });

  it("reports errors with line and column per format", async () => {
    const j = await run('{"a":1,\n"b"}');
    expect(!j.ok && j.error).toMatchObject({ line: 2, message: expect.stringMatching(/^JSON: /) });
    const y = await run("a: [1\nb: 2", { from: "yaml" });
    expect(!y.ok && y.error.line).toBe(2);
    const t = await run("a = \nb = 1", { from: "toml" });
    expect(!t.ok && t.error).toMatchObject({ line: 1, message: expect.stringMatching(/^TOML: /) });
    const x = await run("<a>\n<b></a>");
    expect(!x.ok && x.error).toMatchObject({ line: 2, column: 4 });
    const l = await run('{"a":1}\n{"a":}', { from: "jsonl" });
    expect(!l.ok && l.error).toMatchObject({ line: 2 });
    const e = await run("  ");
    expect(!e.ok && e.error.message).toBe("The input is empty");
  });

  it("refuses a YAML alias bomb instead of expanding it", async () => {
    const bomb = 'a: &a ["x","x","x","x","x","x","x","x","x"]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\nd: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\ne: [*d,*d,*d,*d,*d,*d,*d,*d,*d]';
    const r = await run(bomb, { from: "yaml" });
    expect(r.ok).toBe(false);
  });

  it("several YAML documents become an array", async () => {
    const r = await out("---\na: 1\n---\na: 2\n");
    expect(JSON.parse(r.out as string)).toEqual([{ a: 1 }, { a: 2 }]);
  });
});

describe("registry entries of the data tools", () => {
  it.each(["convert", "jq", "json-schema", "json-diff", "json-viewer", "sql", "format", "diff"])("%s keeps to the prose and description limits", async (id) => {
    const t = (await import(`../../src/tools/${id}.ts`)).default;
    const words = t.prose.split(/\s+/).filter(Boolean).length;
    expect(words, `${id}: ${words} words`).toBeGreaterThanOrEqual(150);
    expect(words, `${id}: ${words} words`).toBeLessThanOrEqual(300);
    expect(t.description.length).toBeLessThanOrEqual(160);
    expect(t.prose).not.toMatch(/\b(safe|secure|100%|seamless|powerful|blazing)\b/i);
  });
});

describe("nothing changes silently", () => {
  const conv = async (s: string, o: Record<string, string>) => {
    const r = await run(s, o);
    if (!r.ok) throw new Error(r.error.message);
    return { out: r.out as string, notes: r.notes ?? [], warnings: r.warnings ?? [] };
  };
  it("keeps __proto__ keys in CSV, TOML and XML output", async () => {
    expect((await conv('[{"__proto__":7,"b":1}]', { from: "json", to: "csv" })).out).toBe("__proto__,b\n7,1");
    expect((await conv('{"__proto__":7,"b":1}', { from: "json", to: "toml" })).out).toContain("__proto__ = 7");
    expect((await conv('{"r":{"__proto__":"x"}}', { from: "json", to: "xml" })).out).toContain("<__proto__>x</__proto__>");
  });
  it("notes numbers JSON cannot hold, duplicate keys, column clashes and renamed CSV headers", async () => {
    expect((await conv('{"x":1e400,"z":1e-400}', { from: "json", to: "json" })).warnings.join(" ")).toMatch(/infinite.*became null[\s\S]*|too small/);
    expect((await conv("x: .inf", { from: "yaml", to: "json" })).warnings.join(" ")).toContain("became null");
    expect((await conv('{"a":1,"a":2}', { from: "json", to: "yaml" })).warnings.join(" ")).toContain("duplicate key");
    expect((await conv('{"a":{"b":1},"a.b":2}', { from: "json", to: "csv" })).warnings.join(" ")).toContain("same column name");
    expect((await conv("a,a,b\n1,2,3", { from: "csv", to: "json" })).warnings.join(" ")).toContain("became “a_1”");
  });
  it("decodes XML character references and refuses names the parser rejects", async () => {
    expect((await conv("<a>&#169;&#x41;</a>", { from: "xml", to: "json" })).out).toContain('"©A"');
    const r = await run("<r><__proto__>1</__proto__></r>", { from: "xml", to: "json" });
    expect(r.ok).toBe(false);
  });
});
