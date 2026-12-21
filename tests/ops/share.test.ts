import { describe, expect, it } from "vitest";
import { encode, readToolState, ShareError, type ToolState } from "../../src/app/share";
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
  it("refuses damaged links and links for another tool", async () => {
    await expect(readToolState("#s=AAAA", tool)).rejects.toBeInstanceOf(ShareError);
    const s = await encode({ v: 1, t: "json" });
    await expect(readToolState(`#s=${s}`, tool)).rejects.toThrow("different tool");
  });
  it("ignores fragments that are not share links", async () => {
    expect(await readToolState("#section", tool)).toBeNull();
  });
});
