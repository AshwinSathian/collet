import { describe, expect, it } from "vitest";
import { decodeUlid, inspectOne, nanoid, NANO_ALPHABET, ops, parseUuid, ulid, v4, v5, v7 } from "../../src/ops/uuid";
import { detectors } from "../../src/detect/uuid";

const ctx = { signal: new AbortController().signal, progress() {} };
const gen = async (o = {}) => {
  const r = await ops.generate.run("", { count: 1, ...o }, ctx);
  if (!r.ok) throw new Error(r.error.message);
  return (r.out as string).split("\n");
};
const show = (s: string, o = {}) => inspectOne(s, o).lines.join("\n");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuid generate", () => {
  it("makes v4 with version and variant bits", async () => {
    for (const id of await gen({ kind: "v4", count: 50 })) {
      expect(id).toMatch(UUID_RE);
      expect(id[14]).toBe("4");
    }
    expect(v4()).not.toBe(v4());
  });
  it("makes v7 with the current time and in order", () => {
    const now = Date.UTC(2026, 11, 22, 10, 0, 0);
    const ids = Array.from({ length: 100 }, () => v7(now));
    expect(ids[0][14]).toBe("7");
    expect(ids[0]).toMatch(UUID_RE);
    expect([...ids].sort()).toEqual(ids);
    expect(show(ids[0])).toContain("2026-12-22 10:00:00 UTC");
  });
  it("makes v5 from RFC 9562 appendix A.4 (DNS, www.example.com)", async () => {
    expect(await v5("6ba7b810-9dad-11d1-80b4-00c04fd430c8", "www.example.com")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
    expect(await gen({ kind: "v5", namespace: "dns", name: "www.example.com" })).toEqual(["2ed6657d-e927-568b-95e1-2665a8aea6a2"]);
    const r = await ops.generate.run("", { kind: "v5", namespace: "nope", name: "x" }, ctx);
    expect(!r.ok && r.error.message).toContain("is not dns, url, oid, x500 or a UUID");
  });
  it("makes ULIDs that decode to their time and sort", () => {
    const now = Date.UTC(2026, 0, 1);
    const ids = Array.from({ length: 20 }, () => ulid(now));
    expect(ids[0]).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(decodeUlid(ids[0])!.ms).toBe(now);
    expect([...ids].sort()).toEqual(ids);
  });
  it("makes NanoIDs of any length and alphabet", async () => {
    expect(nanoid(21, NANO_ALPHABET)).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(nanoid(10, "01")).toMatch(/^[01]{10}$/);
    expect(nanoid(5, "😀😎")).toMatch(/^(😀|😎){5}$/u);
    const r = await ops.generate.run("", { kind: "nanoid", size: 8, alphabet: "abcabc", count: 1 }, ctx);
    expect(!r.ok && r.error.message).toContain("repeats a character");
    const many = await gen({ kind: "nanoid", size: 21, count: 3 });
    expect(many).toHaveLength(3);
  });
  it("rejects a bad count and upper-cases on request", async () => {
    expect((await ops.generate.run("", { count: 0 }, ctx)).ok).toBe(false);
    expect((await gen({ upper: true }))[0]).toMatch(/^[0-9A-F-]{36}$/);
  });
  it("decodes instead of generating when the input has text", async () => {
    const r = await ops.generate.run("017F22E2-79B0-7CC3-98C4-DC0C0C07398F", { count: 1 }, ctx);
    expect(r.ok && r.out).toContain("UUID version 7");
  });
});

describe("uuid inspect (RFC 9562 appendix A vectors)", () => {
  it("v1: C232AB00-9414-11EC-B3C8-9F6BDECED846", () => {
    const s = show("C232AB00-9414-11EC-B3C8-9F6BDECED846");
    expect(s).toContain("UUID version 1");
    expect(s).toContain("2022-02-22 19:22:22 UTC (+0000 × 100 ns)");
    expect(s).toContain("Clock seq  13256");
    expect(s).toContain("9f:6b:de:ce:d8:46 (multicast bit set");
  });
  it("v6: 1EC9414C-232A-6B00-B3C8-9F6BDECED846", () => {
    expect(show("1EC9414C-232A-6B00-B3C8-9F6BDECED846")).toContain("2022-02-22 19:22:22 UTC");
  });
  it("v7: 017F22E2-79B0-7CC3-98C4-DC0C0C07398F", () => {
    const s = show("017F22E2-79B0-7CC3-98C4-DC0C0C07398F");
    expect(s).toContain("UUID version 7: Unix time, sortable");
    expect(s).toContain("2022-02-22 19:22:22 UTC (Unix ms 1645557742000)");
  });
  it("v4, v3, v5, nil, max and other spellings", () => {
    expect(show("919108f7-52d1-4320-9bac-f847db4148a8")).toContain("UUID version 4: random");
    expect(show("5df41881-3aed-3515-88a7-2f4a814cf09e")).toContain("name-based, MD5");
    expect(show("{2ED6657D-E927-568B-95E1-2665A8AEA6A2}")).toContain("name-based, SHA-1");
    expect(show("urn:uuid:2ed6657de927568b95e12665a8aea6a2")).toContain("version 5");
    expect(show("00000000-0000-0000-0000-000000000000")).toContain("Nil UUID");
    expect(show("FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF")).toContain("Max UUID");
    expect(show("00000000-0000-1000-c000-000000000000")).toContain("Microsoft GUID");
    expect(parseUuid("not-a-uuid")).toBeNull();
  });
  it("ULID from the spec README", () => {
    const s = show("01ARZ3NDEKTSV4RRFFQ69G5FAV");
    expect(s).toContain("ULID");
    expect(s).toContain("2016-07-30 23:54:10.259 UTC");
    expect(s).toContain("As UUID    01563e3a-b5d3-d676-4c61-efb99302bd5b");
  });
  it("Snowflakes with Twitter and Discord epochs", () => {
    // Twitter's documentation example ID, tweeted 2013-04-11 (Twitter epoch 1288834974657).
    expect(show("1050118621198921728")).toContain("2018-10-10 20:19:24.");
    // Discord's documentation example: 175928847299117063 → 2016-04-30 11:18:25.796 UTC, worker 1, process 0, increment 7.
    const d = show("175928847299117063", { epoch: "discord" });
    expect(d).toContain("2016-04-30 11:18:25.796 UTC");
    expect(d).toContain("Worker    1");
    expect(d).toContain("Increment 7");
  });
  it("ObjectId, NanoID and unknown", async () => {
    expect(show("507f1f77bcf86cd799439011")).toContain("2012-10-17 21:13:27 UTC");
    expect(show("V1StGXR8_Z5jdHi6B-myT")).toContain("NanoID");
    const r = await ops.inspect.run("hello world", {}, ctx);
    expect(!r.ok && r.error.message).toContain("Not a UUID");
    expect((await ops.inspect.run("  ", {}, ctx)).ok).toBe(false);
  });
  it("decodes several lines", async () => {
    const r = await ops.inspect.run("01ARZ3NDEKTSV4RRFFQ69G5FAV\n919108f7-52d1-4320-9bac-f847db4148a8\n", {}, ctx);
    expect(r.ok && (r.out as string).split("\n\n")).toHaveLength(2);
  });
});

describe("uuid detector", () => {
  const d = (s: string) => detectors.map((x) => x.test(s)).find(Boolean) ?? null;
  it("is certain for valid UUIDs and ULIDs only", () => {
    expect(d("017F22E2-79B0-7CC3-98C4-DC0C0C07398F")).toMatchObject({ certain: true, summary: expect.stringContaining("UUID v7, 2022-02-22") });
    expect(d("919108f7-52d1-4320-9bac-f847db4148a8")).toMatchObject({ certain: true, summary: "UUID v4 (random)" });
    expect(d("01ARZ3NDEKTSV4RRFFQ69G5FAV")).toMatchObject({ certain: true });
    expect(d("00000000-0000-9000-0000-000000000000")).toBeNull();
    expect(d("ABCDEFGHJKMNPQRSTVWXYZ0123")).toBeNull(); // first char > 7: time would overflow 48 bits
    expect(d("hello")).toBeNull();
    expect(d("THEQUICKBROWNFOXJUMPSOVERA")).toBeNull(); // letters U and O are not Crockford
  });
});
