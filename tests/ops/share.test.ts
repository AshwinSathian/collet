import { describe, expect, it } from "vitest";
import { decode, encode, MAX_LINK, readToolState, ShareError, type ToolState } from "../../src/app/share";
import type { Control } from "../../src/core/tool";

const tool = {
  id: "jwt",
  modes: [{ id: "decode" }, { id: "verify" }],
  options: [
    { id: "alg", label: "Alg", type: "select", choices: [["HS256", "HS256"], ["RS256", "RS256"]], default: "HS256" },
    { id: "key", label: "Key", type: "text", default: "", secret: true },
    { id: "n", label: "N", type: "number", default: 1, min: 1, max: 10 },
  ] as Control[],
};

describe("share links", () => {
  it("round-trips mode, options and input", async () => {
    const s = await encode({ v: 1, t: "jwt", m: "verify", o: { alg: "RS256", n: 3 }, i: "eyJ..." });
    const r = await readToolState(`#s=${s}`, tool);
    expect(r).toMatchObject({ mode: "verify", opts: { alg: "RS256", n: 3 }, input: "eyJ...", dropped: [] });
  });
  it("drops secret, unknown and out-of-range options", async () => {
    const s = await encode({ v: 1, t: "jwt", o: { key: "hunter2", evil: "x", n: 99, alg: "none" } } as ToolState);
    const r = await readToolState(`#s=${s}`, tool);
    expect(r?.opts).toEqual({});
    expect(r?.dropped.sort()).toEqual(["alg", "evil", "key", "n"]);
  });
  it("refuses a link that unpacks past the cap without reading it all", async () => {
    // 50 MB of one repeated character compresses to about 50 KB; build the fragment from it directly.
    const bomb = new Blob([new Uint8Array(50 * 1024 * 1024).fill(32)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const bytes = new Uint8Array(await new Response(bomb).arrayBuffer());
    const frag = Buffer.from(bytes).toString("base64url");
    expect(frag.length).toBeLessThan(MAX_LINK * 20);
    await expect(decode(frag)).rejects.toThrow(frag.length > MAX_LINK * 2 ? "too long" : "more than 2 MB");
    // A small bomb that fits the length limit still stops at the size cap.
    const small = new Blob([new Uint8Array(3 * 1024 * 1024).fill(32)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const sf = Buffer.from(new Uint8Array(await new Response(small).arrayBuffer())).toString("base64url");
    expect(sf.length).toBeLessThanOrEqual(MAX_LINK * 2);
    await expect(readToolState(`#s=${sf}`, tool)).rejects.toThrow("more than 2 MB");
  });
  it("refuses damaged links and links for another tool", async () => {
    await expect(readToolState("#s=AAAA", tool)).rejects.toBeInstanceOf(ShareError);
    const s = await encode({ v: 1, t: "json" });
    await expect(readToolState(`#s=${s}`, tool)).rejects.toThrow("different tool");
  });
  it("ignores fragments that are not share links", async () => {
    expect(await readToolState("#section", tool)).toBeNull();
  });
});
