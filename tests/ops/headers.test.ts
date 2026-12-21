import { describe, expect, it } from "vitest";
import { duration, explain, ops, parseCookie, parseCsp } from "../../src/ops/headers";

const ctx = { signal: new AbortController().signal, progress() {} };
const texts = (fs: { text: string }[]) => fs.map((f) => f.text).join("\n");
const NOW = Date.parse("2026-12-22T00:00:00Z");

describe("parseCsp", () => {
  it("splits directives and explains each source", () => {
    const c = parseCsp("default-src 'self'; script-src 'self' 'nonce-abc' 'strict-dynamic'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    expect(c.directives.map((d) => d.name)).toEqual(["default-src", "script-src", "object-src", "base-uri", "frame-ancestors"]);
    expect(c.directives[1].sources[2]).toEqual(["'strict-dynamic'", expect.stringContaining("already trusted")]);
    expect(c.flags).toEqual([]);
    expect(c.directives[1].flags).toEqual([]);
  });
  it("flags unsafe-inline, unsafe-eval, wildcards and data: in script-src", () => {
    const c = parseCsp("script-src 'self' 'unsafe-inline' 'unsafe-eval' https: data: *");
    const t = texts(c.directives[0].flags);
    expect(t).toContain("'unsafe-inline' lets any injected inline script run");
    expect(t).toContain("'unsafe-eval'");
    expect(t).toContain("https: allows scripts from any host");
    expect(t).toContain("* allows scripts from any host");
    expect(t).toContain("data: allows scripts");
    expect(t).toContain("without nonces, hashes or 'strict-dynamic'");
  });
  it("notes that unsafe-inline is ignored next to a nonce", () => {
    const c = parseCsp("script-src 'unsafe-inline' 'nonce-r4nd0m'");
    expect(c.directives[0].flags[0]).toMatchObject({ level: "info", text: expect.stringContaining("ignored") });
  });
  it("falls back to default-src for scripts and lists missing object-src, base-uri, frame-ancestors", () => {
    const c = parseCsp("img-src *");
    const t = texts(c.flags);
    expect(t).toContain("No script-src or default-src");
    expect(t).toContain("No object-src");
    expect(t).toContain("No base-uri");
    expect(t).toContain("No frame-ancestors");
  });
  it("marks repeated and unknown directives and Report-Only", () => {
    const c = parseCsp("default-src 'none'; default-src *; bogus-src x", "Content-Security-Policy-Report-Only");
    expect(c.reportOnly).toBe(true);
    expect(c.directives[1].flags[0].text).toContain("Repeated");
    expect(c.directives[2].about).toContain("ignore unknown");
    expect(c.flags[0].text).toContain("blocks nothing");
  });
});

describe("parseCookie", () => {
  it("reads attributes and gives no warnings for a strict cookie", () => {
    const c = parseCookie("__Host-sid=abc; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600", NOW);
    expect(c.name).toBe("__Host-sid");
    expect(c.flags).toEqual([]);
    expect(c.expiry).toBe("In 1 hour (Max-Age)");
  });
  it("warns about missing Secure, HttpOnly and SameSite", () => {
    const t = texts(parseCookie("a=b", NOW).flags);
    expect(t).toContain("No Secure");
    expect(t).toContain("No HttpOnly");
    expect(t).toContain("No SameSite");
  });
  it("rejects SameSite=None without Secure and broken prefixes", () => {
    expect(texts(parseCookie("a=b; SameSite=None", NOW).flags)).toContain("browsers reject");
    expect(texts(parseCookie("__Host-a=b; Secure; Path=/app; Domain=x.example", NOW).flags)).toContain("__Host- cookies need Path=/, no Domain");
    expect(texts(parseCookie("__Secure-a=b; HttpOnly", NOW).flags)).toContain("__Secure- cookies need Secure");
  });
  it("reads Expires, deletion and the 400-day cap", () => {
    expect(parseCookie("a=b; Expires=Thu, 01 Jan 1970 00:00:00 GMT", NOW).expiry).toContain("Already expired");
    expect(parseCookie("a=b; Max-Age=0", NOW).expiry).toContain("deletes the cookie");
    expect(texts(parseCookie("a=b; Secure; HttpOnly; SameSite=Lax; Max-Age=63072000", NOW).flags)).toContain("400 days");
    expect(parseCookie("a=b; Expires=Fri, 22 Jan 2027 00:00:00 GMT", NOW).expiry).toContain("in 31 days");
  });
  it("keeps = signs inside the value", () => {
    expect(parseCookie("t=a=b==; Secure", NOW).value).toBe("a=b==");
  });
});

describe("explain", () => {
  const raw = [
    "HTTP/2 200",
    "content-type: text/html; charset=utf-8",
    "cache-control: public, max-age=600",
    "age: 120",
    "etag: W/\"5e-1a\"",
    "access-control-allow-origin: *",
    "access-control-allow-credentials: true",
    "set-cookie: sid=1; Secure; HttpOnly; SameSite=Lax",
    "server: nginx/1.25.3",
    "x-custom-thing: 1",
    "",
    "<html>body is ignored</html>",
  ].join("\r\n");
  it("reads the status line, explains headers and stops at the body", () => {
    const v = explain(raw, NOW)!;
    expect(v.kind).toBe("response");
    expect(v.start).toBe("HTTP/2 200 OK");
    expect(v.headers).toHaveLength(9);
    expect(v.headers[0]).toMatchObject({ group: "Body", about: expect.stringContaining("media type") });
    expect(v.headers.find((h) => h.name === "x-custom-thing")?.about).toContain("non-standard");
    expect(texts(v.headers.find((h) => h.name === "server")!.flags)).toContain("version");
  });
  it("explains caching with max-age as a duration minus Age", () => {
    const t = texts(explain(raw, NOW)!.caching);
    expect(t).toContain("fresh for 10 minutes, of which 2 minutes has passed in a shared cache (Age), leaving 8 minutes");
    expect(t).toContain("ETag is weak");
  });
  it("flags * with credentials", () => {
    expect(texts(explain(raw, NOW)!.cors)).toContain("not a valid combination");
  });
  it("lists commonly recommended headers that are missing", () => {
    const m = texts(explain(raw, NOW)!.missing);
    for (const h of ["Strict-Transport-Security", "Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "Frame protection"]) expect(m).toContain(h);
    const full = explain("HTTP/1.1 200 OK\nStrict-Transport-Security: max-age=63072000; includeSubDomains\nContent-Security-Policy: default-src 'self'; frame-ancestors 'none'\nX-Content-Type-Options: nosniff\nReferrer-Policy: no-referrer", NOW)!;
    expect(full.missing).toEqual([]);
  });
  it("recognises request headers and does not list missing response headers", () => {
    const v = explain("GET /a HTTP/1.1\nHost: example.com\nAuthorization: Bearer x\nCookie: a=b", NOW)!;
    expect(v.kind).toBe("request");
    expect(v.missing).toEqual([]);
    expect(texts(v.headers[1].flags)).toContain("credential");
  });
  it("reads HTTP/2 pseudo-headers from DevTools, folded lines, and skips junk", () => {
    const v = explain(":status: 404\nvary: Origin,\n  Accept-Encoding\nnot a header line\nx-a: 1", NOW)!;
    expect(v.start).toBe("HTTP/2 404 Not Found");
    expect(v.headers[1].value).toBe("Origin, Accept-Encoding");
    expect(v.ignored).toEqual([4]);
  });
  it("checks HSTS, X-Frame-Options and X-Content-Type-Options values", () => {
    const v = explain("HTTP/1.1 200 OK\nStrict-Transport-Security: max-age=300; preload\nX-Frame-Options: ALLOW-FROM https://a.example\nX-Content-Type-Options: yes", NOW)!;
    expect(texts(v.headers[0].flags)).toContain("Under one year");
    expect(texts(v.headers[0].flags)).toContain("includeSubDomains");
    expect(texts(v.headers[1].flags)).toContain("ALLOW-FROM is not supported");
    expect(texts(v.headers[2].flags)).toContain("nosniff");
  });
  it("warns when a specific origin is allowed without Vary: Origin", () => {
    expect(texts(explain("HTTP/1.1 200 OK\nAccess-Control-Allow-Origin: https://a.example", NOW)!.cors)).toContain("Vary: Origin");
  });
});

describe("headers.explain op", () => {
  it("fails on empty input and on text without headers", async () => {
    const a = await ops.explain.run("", {}, ctx);
    const b = await ops.explain.run("hello world", {}, ctx);
    expect(!a.ok && a.error.message).toContain("Paste HTTP headers");
    expect(!b.ok && b.error.message).toContain("No headers found");
  });
  it("returns a text report and the view", async () => {
    const r = await ops.explain.run("HTTP/1.1 301\nLocation: https://a.example/", {}, ctx);
    expect(r.ok && r.out).toContain("HTTP/1.1 301 Moved Permanently");
  });
  it("formats durations", () => {
    expect(duration(31536000)).toBe("1 year");
    expect(duration(90)).toBe("1.5 minutes");
    expect(duration(1)).toBe("1 second");
  });
});

describe("headers detector", async () => {
  const { detectors } = await import("../../src/detect/headers");
  const d = detectors[0];
  it("recognises a status line, a request line and bare known headers", () => {
    expect(d.test("HTTP/1.1 404 Not Found\nContent-Type: text/plain\nX-Thing: 1")).toEqual({ summary: "HTTP response headers, 404 Not Found, 2 headers", certain: true });
    expect(d.test("POST /api HTTP/1.1\nHost: a.example")?.summary).toBe("HTTP request headers, POST, 1 header");
    expect(d.test("content-type: text/html\ncache-control: no-store\nserver: nginx")?.summary).toBe("HTTP headers, 3 headers");
  });
  it("ignores YAML, prose and unknown key-value lists", () => {
    expect(d.test("name: app\nversion: 2\nscripts:\n  build: vite")).toBeNull();
    expect(d.test("Note: this is prose.\nIt has a colon.")).toBeNull();
    expect(d.test("data: 1\n\ndata: 2")).toBeNull();
  });
});
