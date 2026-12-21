import { describe, expect, it } from "vitest";
import { counts, ops, slugify, words, wrap } from "../../src/ops/text";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = async (op: string, s: string, o = {}) => {
  const r = await ops[op].run(s, o, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r;
};
const out = async (op: string, s: string, o = {}) => (await run(op, s, o)).out;

describe("text.case", () => {
  it("splits identifiers the way people read them", () => {
    expect(words("HTTPResponseCode")).toEqual(["HTTP", "Response", "Code"]);
    expect(words("userAccountID")).toEqual(["user", "Account", "ID"]);
    expect(words("base64-encoded value")).toEqual(["base64", "encoded", "value"]);
    expect(words("max_retry_count")).toEqual(["max", "retry", "count"]);
  });
  it("converts each line to each style", async () => {
    const s = "user account ID\nHTTPResponseCode";
    expect(await out("case", s, { style: "camel" })).toBe("userAccountId\nhttpResponseCode");
    expect(await out("case", s, { style: "pascal" })).toBe("UserAccountId\nHttpResponseCode");
    expect(await out("case", s, { style: "snake" })).toBe("user_account_id\nhttp_response_code");
    expect(await out("case", s, { style: "kebab" })).toBe("user-account-id\nhttp-response-code");
    expect(await out("case", s, { style: "constant" })).toBe("USER_ACCOUNT_ID\nHTTP_RESPONSE_CODE");
    expect(await out("case", s, { style: "title" })).toBe("User Account Id\nHttp Response Code");
    expect(await out("case", s, { style: "sentence" })).toBe("User account id\nHttp response code");
    expect(await out("case", "Ça va", { style: "upper" })).toBe("ÇA VA");
  });
  it("keeps CRLF line endings and non-Latin letters", async () => {
    expect(await out("case", "größe maß\r\nсписок дел", { style: "snake" })).toBe("größe_maß\r\nсписок_дел");
  });
  it("keeps combining marks with their letter", async () => {
    expect(await out("case", "cafe\u0301 noir", { style: "pascal" })).toBe("Cafe\u0301Noir");
  });
});

describe("text.sort and dedupe", () => {
  it("sorts naturally, reversed and unique", async () => {
    expect(await out("sort", "file10\nfile2\nFile1\nfile2\n", {})).toBe("File1\nfile2\nfile2\nfile10\n");
    expect(await out("sort", "b\na\nc", { reverse: true })).toBe("c\nb\na");
    const r = await run("sort", "b\na\nb", { unique: true });
    expect(r.out).toBe("a\nb");
    expect(r.notes?.[0]).toBe("Removed 1 repeated line.");
    expect(await out("sort", "b\nB\na", { order: "codepoint" })).toBe("B\na\nb");
  });
  it("dedupes keeping first occurrences in place", async () => {
    const r = await run("dedupe", "x\ny\nx\n Y\ny", { ignoreCase: true, trim: true });
    expect(r.out).toBe("x\ny");
    expect(r.notes?.[0]).toContain("Removed 3 duplicate lines");
  });
});

describe("text line operations", () => {
  it("reverses lines and graphemes", async () => {
    expect(await out("reverse", "1\n2\n3")).toBe("3\n2\n1");
    expect(await out("reverse", "ab👨‍👩‍👧é", { unit: "chars" })).toBe("é👨‍👩‍👧ba");
  });
  it("trims and drops blank lines", async () => {
    const r = await run("trim", "  a  \n\n\tb", { blank: true });
    expect(r.out).toBe("a\nb");
    expect(r.notes?.[0]).toBe("Removed 1 blank line.");
    expect(await out("trim", "  a  ", { side: "end" })).toBe("  a");
  });
  it("numbers lines with padding", async () => {
    const lines = Array.from({ length: 10 }, (_, i) => `l${i}`).join("\n");
    const o = (await out("number", lines, { start: 1, sep: "colon" })) as string;
    expect(o.split("\n")[0]).toBe(" 1: l0");
    expect(o.split("\n")[9]).toBe("10: l9");
  });
  it("wraps at the column count, keeps indents and breaks long words", () => {
    expect(wrap("the quick brown fox jumps", 10)).toBe("the quick\nbrown fox\njumps");
    expect(wrap("  aa bb cc", 7)).toBe("  aa bb\n  cc");
    expect(wrap("abcdefghij", 4)).toBe("abcd\nefgh\nij");
    expect(wrap("😀😀😀 x", 3)).toBe("😀😀😀\nx");
    expect(wrap("", 10)).toBe("");
  });
  it("slugifies with accent folding", () => {
    expect(slugify("Crème Brûlée & Straße!", true)).toBe("creme-brulee-and-strasse");
    expect(slugify("  --Hello, World--  ", true)).toBe("hello-world");
    expect(slugify("Привет мир", true)).toBe("");
    expect(slugify("Привет мир", false)).toBe("привет-мир");
  });
});

describe("text.count", () => {
  const get = (s: string) => Object.fromEntries(counts(s).map(([k, v]) => [k.split(" ")[0], v]));
  it("counts graphemes, code points, units and bytes for emoji and combining marks", () => {
    const c = get("👨‍👩‍👧‍👦");
    expect(c).toMatchObject({ Characters: 1, Code: 7, "UTF-16": 11, "UTF-8": 25 });
    const e = get("e\u0301");
    expect(e).toMatchObject({ Characters: 1, Code: 2, "UTF-8": 3 });
  });
  it("counts words and lines like wc", () => {
    const c = get("Hello, world.\nIt's 2026!\n");
    expect(c).toMatchObject({ Words: 4, Lines: 2, Blank: 0 });
  });
  it("handles empty input", async () => {
    expect(get("")).toMatchObject({ Characters: 0, Words: 0, Lines: 0 });
    const r = await run("count", "");
    expect(r.out).toContain("Lines");
  });
});
