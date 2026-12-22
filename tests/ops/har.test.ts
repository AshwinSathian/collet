import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyItems, findSensitive, ops, REDACTED } from "../../src/ops/har";

const text = readFileSync(join(import.meta.dirname, "../fixtures/har/shop.har"), "utf8");
const ctx = { signal: new AbortController().signal, progress() {} };
type J = Record<string, any>;
const parse = () => JSON.parse(text) as J;

describe("har.table", () => {
  it("builds one compact row per entry", async () => {
    const r = await ops.table.run(text, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const v = r.view as { rows: J[]; creator: string; version: string };
    expect(v.creator).toBe("WebInspector 537.36");
    expect(v.rows).toHaveLength(4);
    expect(v.rows[2]).toMatchObject({ method: "POST", status: 200, type: "fetch", host: "api.shop.example", size: 512 });
    expect(v.rows[2].path.startsWith("/v1/session/refresh?client=web")).toBe(true);
    expect(v.rows[1].start).toBe(120);
    expect(v.rows[3]).toMatchObject({ status: 404, type: "image" });
  });
  it("reads a Blob, as an opened file arrives", async () => {
    const r = await ops.table.run(new Blob([text]), {}, ctx);
    expect(r.ok).toBe(true);
  });
  it("explains empty input, broken JSON and JSON that is not a HAR", async () => {
    const a = await ops.table.run("", {}, ctx);
    const b = await ops.table.run('{"log": {"entries": [', {}, ctx);
    const c = await ops.table.run('{"hello": 1}', {}, ctx);
    expect(!a.ok && a.error.message).toContain("Open a .har file");
    expect(!b.ok && b.error.message).toContain("not valid JSON");
    expect(!c.ok && c.error.message).toContain("no log.entries");
  });
});

describe("har.entry", () => {
  it("returns headers, query, post data, content and timings for one entry", async () => {
    const r = await ops.entry.run(text, { index: 2 }, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.view as J;
    expect(d.query).toContainEqual(["client", "web"]);
    expect(d.post.mime).toBe("application/json");
    expect(d.content.text).toContain('"expires_in":3600');
    expect(d.timings).toContainEqual(["wait", 141.2]);
    const missing = await ops.entry.run(text, { index: 99 }, ctx);
    expect(missing.ok).toBe(false);
  });
});

describe("sanitising", () => {
  // Secrets the fixture holds; plus provider-shaped ones assembled here so no literal matches a scanner.
  const extra = ["ghp", "Abcdefghijklmnopqrstuvwxyz0123456789"].join("_");
  const har = parse();
  har.log.entries[0].response.content.text += ` <!-- ${extra} --> <p data-r="demo-refresh-6c1d2e3f4a5b6c7d8e9f">`;
  const input = JSON.stringify(har);
  const secrets = ["demo-session-7f3a9c2e41b8d605", "f4k3t0k3n9b2c1e7d5a3f8e6c0a1b2c3", "demo-refresh-6c1d2e3f4a5b6c7d8e9f", extra];

  it("lists cookies, auth headers, query tokens, body fields and echoes", async () => {
    const r = await ops.scan.run(input, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const items = (r.view as { items: J[] }).items;
    const where = new Set(items.map((i) => i.where));
    for (const w of ["request header", "request cookie", "response cookie", "query", "URL", "request body", "response body", "response header"]) expect(where).toContain(w);
    expect(items.some((i) => i.rule === "GitHub token")).toBe(true);
    expect(items.some((i) => i.rule === "Same value as another item")).toBe(true);
    expect(items.find((i) => i.name === "theme")?.where).toBe("request cookie");
    expect(r.warnings?.[0]).toContain("base64");
    // The preview never shows a whole value.
    for (const s of secrets) expect(JSON.stringify(items)).not.toContain(s);
  });

  it("leaves none of the matched values behind", async () => {
    const r = await ops.sanitise.run(input, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = new TextDecoder().decode(r.out as Uint8Array);
    for (const s of secrets) expect(out).not.toContain(s);
    const clean = JSON.parse(out);
    const req = clean.log.entries[2].request;
    expect(req.url).toBe(`https://api.shop.example/v1/session/refresh?client=web&access_token=${REDACTED}`);
    expect(req.headers.find((h: J) => h.name === "authorization").value).toBe(REDACTED);
    expect(req.headers.find((h: J) => h.name === "content-type").value).toBe("application/json");
    expect(JSON.parse(req.postData.text)).toMatchObject({ grant_type: "refresh_token", refresh_token: REDACTED, device: "Firefox on Linux" });
    expect(clean.log.entries[1].request.url).toBe("https://shop.example/assets/index-4f2a9c.js");
  });

  it("catches a secret again when it is percent-encoded, form-encoded or JSON-escaped elsewhere", () => {
    const secret = ["sk_live_", "a/b+c d\"e", "51Hx9zQ"].join("");
    const h = {
      log: {
        entries: [
          { request: { method: "GET", url: "https://x.example/", headers: [{ name: "authorization", value: `Bearer ${secret}` }], queryString: [] }, response: { status: 200, headers: [], content: { text: "" } } },
          {
            request: { method: "POST", url: `https://x.example/a?t=${encodeURIComponent(secret)}`, headers: [], queryString: [], postData: { text: `k=${encodeURIComponent(secret).replace(/%20/g, "+")}` } },
            response: { status: 200, headers: [], content: { text: `{"echo":"${JSON.stringify(secret).slice(1, -1)}"}` } },
          },
        ],
      },
    } as J;
    applyItems(h, findSensitive(h, h.log.entries));
    const out = JSON.stringify(h);
    for (const form of [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)]) expect(out).not.toContain(form.slice(0, 20));
  });

  it("every listed item is gone after applying, and the original stays untouched", () => {
    const h = parse();
    const entries = h.log.entries;
    const items = findSensitive(h, entries);
    const before = JSON.stringify(h);
    const copy = structuredClone(h);
    applyItems(copy, findSensitive(copy, copy.log.entries));
    expect(JSON.stringify(h)).toBe(before);
    expect(items.length).toBeGreaterThan(8);
    const again = findSensitive(copy, copy.log.entries).filter((i) => !/^\[REDACTED\]$/.test(i.preview));
    expect(again).toEqual([]);
  });

  it("finds nothing in a HAR without credentials", async () => {
    const plain = { log: { version: "1.2", creator: { name: "x", version: "1" }, entries: [{ startedDateTime: "2026-01-01T00:00:00Z", time: 1, request: { method: "GET", url: "https://a.example/?page=2", headers: [{ name: "accept", value: "*/*" }], queryString: [{ name: "page", value: "2" }], cookies: [] }, response: { status: 200, headers: [], cookies: [], content: { size: 0, mimeType: "text/plain" } }, timings: { send: 0, wait: 1, receive: 0 } }] } };
    const r = await ops.scan.run(JSON.stringify(plain), {}, ctx);
    expect(r.ok && (r.view as { items: J[] }).items).toEqual([]);
  });
});

describe("har detector", async () => {
  const { detectors } = await import("../../src/detect/har");
  it("recognises a HAR from its first bytes without parsing", () => {
    expect(detectors[0].test(text.trim())).toEqual({ summary: "HAR 1.2 from WebInspector, 4 requests", certain: true });
    expect(detectors[0].test('{"log": "nope", "entries": []}')).toBeNull();
    expect(detectors[0].test('{"name": "x"}')).toBeNull();
  });
});

describe("secret header and query names", () => {
  it("treats names ending in -key or _key as secrets", () => {
    const value = "3f9a1c7e5b2d4a6c8e0f1a3b5c7d9e1f";
    const h = {
      log: {
        entries: [
          {
            request: { method: "GET", url: `https://api.example/x?subscription-key=${value}`, headers: [{ name: "Ocp-Apim-Subscription-Key", value }, { name: "x-functions-key", value: "Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA==" }], queryString: [{ name: "subscription-key", value }] },
            response: { status: 200, headers: [], content: { text: "" } },
          },
        ],
      },
    } as J;
    applyItems(h, findSensitive(h, h.log.entries));
    const out = JSON.stringify(h);
    expect(out).not.toContain(value);
    expect(out).not.toContain("Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MA==");
  });
});
