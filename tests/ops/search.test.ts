import { describe, expect, it } from "vitest";
import { rank, type Entry } from "../../src/app/search";

const E = (id: string, label: string, aliases: string[] = []): Entry => ({ id, label, aliases, kind: "tool" });
const all = [E("json", "JSON format", ["prettify", "beautify"]), E("time", "Timestamp converter", ["epoch", "unix time"]), E("jwt", "JWT decode", ["decode token", "json web token"]), E("hash", "Hash and HMAC", ["sha256", "md5"])];

describe("palette ranking", () => {
  it("finds by name, alias, typo and words", () => {
    expect(rank("json", all)[0].id).toBe("json");
    expect(rank("epoch", all)[0].id).toBe("time");
    expect(rank("prettify", all)[0].id).toBe("json");
    expect(rank("timestmp", all)[0].id).toBe("time");
    expect(rank("decode token", all)[0].id).toBe("jwt");
    expect(rank("sha256", all)[0].id).toBe("hash");
  });
  it("returns nothing for nonsense", () => {
    expect(rank("zzqx", all)).toEqual([]);
  });
});
