import { describe, expect, it } from "vitest";
import { ops } from "../../src/ops/url";
import { detectors } from "../../src/detect/url";

const ctx = { signal: new AbortController().signal, progress() {} };
const run = async (op: string, s: string, o = {}) => ops[op].run(s, o, ctx);
const text = async (op: string, s: string, o = {}) => {
  const r = await run(op, s, o);
  if (!r.ok) throw new Error(r.error.message);
  return r;
};

describe("url.parse", () => {
  it("splits a URL into parts and lists the query", async () => {
    const r = await text("parse", "https://example.com:8443/a/b%20c?q=hello+world&tag=a&tag=b#top");
    const out = r.out as string;
    expect(out).toMatch(/^Scheme\s+https$/m);
    expect(out).toMatch(/^Host\s+example\.com$/m);
    expect(out).toMatch(/^Port\s+8443$/m);
    expect(out).toMatch(/^Path, decoded\s+\/a\/b c$/m);
    expect(out).toMatch(/^Fragment\s+top$/m);
    expect(out).toContain("Query parameters (3)");
    expect(out).toMatch(/q\s+= hello world/);
    expect(out).toMatch(/tag\s+= b {3}\(repeated\)/);
    expect(r.notes?.join(" ")).toContain("Repeated parameter “tag”");
    expect(r.notes?.join(" ")).toContain("A + in the query reads as a space");
  });
  it("shows the ASCII form of an international host", async () => {
    const r = await text("parse", "https://münchen.example/straße");
    expect(r.out).toMatch(/^Host\s+münchen\.example$/m);
    expect(r.out).toMatch(/^ASCII host\s+xn--mnchen-3ya\.example$/m);
    expect(r.out).toMatch(/^Path, decoded\s+\/straße$/m);
  });
  it("adds https:// to a bare host, warns about passwords, shows the default port", async () => {
    const r = await text("parse", "example.com/x");
    expect(r.notes).toContain("No scheme given; read as https://.");
    expect(r.out).toMatch(/^Port\s+443 \(default for https\)$/m);
    const p = await text("parse", "ftp://user:" + "pw123" + "@files.example/");
    expect(p.warnings?.join(" ")).toContain("carries a password");
    expect(p.out).not.toContain("pw123");
  });
  it("explains relative URLs and empty input", async () => {
    const r = await run("parse", "/just/a/path");
    expect(!r.ok && r.error.hint).toContain("relative URL");
    expect((await run("parse", " ")).ok).toBe(false);
  });
});

describe("url.encode and decode", () => {
  const s = "a b&c=d/é?😀";
  it("encodes in three styles", async () => {
    expect((await text("encode", s, { style: "component" })).out).toBe("a%20b%26c%3Dd%2F%C3%A9%3F%F0%9F%98%80");
    expect((await text("encode", s, { style: "uri" })).out).toBe("a%20b&c=d/%C3%A9?%F0%9F%98%80");
    expect((await text("encode", s, { style: "form" })).out).toBe("a+b%26c%3Dd%2F%C3%A9%3F%F0%9F%98%80");
  });
  it("says what the other styles would change", async () => {
    const r = await text("encode", "a/b c!", { style: "component" });
    expect(r.notes).toContain("encodeURI would leave / as is.");
    expect(r.notes).toContain("Form encoding would also change !.");
  });
  it("refuses a lone surrogate", async () => {
    expect((await run("encode", "x\uD800", {})).ok).toBe(false);
  });
  it("decodes, with + handled by style", async () => {
    expect((await text("decode", "a%20b+c", { style: "component" })).out).toBe("a b+c");
    expect((await text("decode", "a%20b+c", { style: "form" })).out).toBe("a b c");
    expect((await text("decode", "%F0%9F%98%80%2F", { style: "uri" })).out).toBe("😀%2F");
  });
  it("points at broken escapes", async () => {
    const a = await run("decode", "ok\n100%", {});
    expect(!a.ok && a.error).toMatchObject({ line: 2, column: 4, hint: "Write a literal % as %25." });
    const b = await run("decode", "caf%E9", {});
    expect(!b.ok && b.error.message).toBe("The escapes %E9 are not valid UTF-8");
  });
});

describe("url detector", () => {
  const t = (s: string) => detectors[0].test(s);
  it("is certain for http(s) URLs without spaces", () => {
    expect(t("https://example.com/a?x=1&y=2")).toEqual({ summary: "URL on example.com, 2 query parameters", certain: true });
    expect(t("https://example.com/a b")).toBeNull();
    expect(t("mailto:a@example.com")).toBeNull();
    expect(t("see https://example.com")).toBeNull();
  });
});

describe("review fixes", () => {
  it("counts every changed character and survives a huge query", async () => {
    const r = await text("encode", "é é", { style: "component" });
    expect(r.stats).toEqual([["Characters changed", "3"]]);
    const many = "https://x.test/?" + Array.from({ length: 200_000 }, (_, i) => `a=${i}`).join("&");
    expect((await run("parse", many)).ok).toBe(true);
  });
});
