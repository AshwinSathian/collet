import { describe, expect, it } from "vitest";
import { calc, fmtV6, parseBlock, parseV6, type CidrView } from "../../src/ops/cidr";
import { detectors } from "../../src/detect/cidr";

const run = (s: string, o = {}) => {
  const r = calc(s, o);
  if (!r.ok) throw new Error(r.error.message);
  return { view: r.view as CidrView, notes: r.notes ?? [], warnings: r.warnings ?? [], rows: Object.fromEntries((r.view as CidrView).rows) };
};
const err = (s: string) => {
  const r = calc(s, {});
  return r.ok ? "" : r.error.message;
};

describe("cidr IPv4", () => {
  it("computes a /22 with host bits set", () => {
    const { rows, notes } = run("192.168.10.77/22");
    expect(rows).toMatchObject({
      Block: "192.168.8.0/22",
      Netmask: "255.255.252.0",
      Wildcard: "0.0.3.255",
      Broadcast: "192.168.11.255",
      "First host": "192.168.8.1",
      "Last host": "192.168.11.254",
      "Usable hosts": "1,022",
      Addresses: "1,024",
    });
    expect(notes[0]).toBe("192.168.10.77 has host bits set; the block it belongs to is 192.168.8.0/22.");
  });
  it("handles /31, /32, /0 and dotted masks", () => {
    expect(run("10.0.0.0/31").rows["Usable hosts"]).toContain("2 (point-to-point");
    expect(run("10.0.0.5").rows).toMatchObject({ Block: "10.0.0.5/32", "Usable hosts": "1 (a single address)" });
    expect(run("0.0.0.0/0").rows.Addresses).toBe("4,294,967,296");
    expect(run("192.168.1.0 255.255.255.0").rows.Block).toBe("192.168.1.0/24");
    expect(run("10.1.0.0/16").rows["Reverse DNS zone"]).toBe("1.10.in-addr.arpa");
  });
  it("rejects bad addresses, masks and prefixes with the reason", () => {
    expect(err("256.1.1.1/8")).toBe("“256” in 256.1.1.1 is not a number from 0 to 255");
    expect(err("10.0.0.010/8")).toContain("leading zero");
    expect(err("10.0.0/8")).toContain("needs four numbers");
    expect(err("10.0.0.0/33")).toBe("/33 is longer than an IPv4 address (32 bits)");
    expect(err("10.0.0.0 255.0.255.0")).toContain("not a valid netmask");
    expect(err("")).toContain("Paste a block");
  });
  it("names special ranges in both directions", () => {
    expect(run("10.1.2.0/24").view.special).toEqual([{ cidr: "10.0.0.0/8", name: "Private network", ref: "RFC 1918", relation: "inside" }]);
    expect(run("100.64.0.0/10").view.special[0].name).toContain("Carrier-grade NAT");
    expect(run("192.0.0.0/16").view.special.map((s) => s.cidr)).toEqual(["192.0.0.0/24", "192.0.2.0/24"]);
    expect(run("8.8.8.8").view.special).toEqual([]);
    expect(run("169.254.1.1").view.special[0].name).toBe("Link-local");
  });
  it("tests membership", () => {
    expect(run("192.168.8.0/22", { check: "192.168.11.20" }).view.check).toMatchObject({ inside: true, text: "192.168.11.20 is inside 192.168.8.0/22, address 788 of 1,024 counting from 0." });
    expect(run("192.168.8.0/22", { check: "192.168.12.1" }).view.check?.inside).toBe(false);
    expect(run("192.168.8.0/22", { check: "::1" }).view.check?.text).toBe("::1 is IPv6; the block is IPv4.");
    expect(run("192.168.8.0/22", { check: "nope" }).view.check?.text).toContain("not an IPv4 address");
  });
  it("splits into subnets, rounding up to a power of two", () => {
    const r = run("10.0.0.0/24", { split: 3 });
    expect(r.view.subnets).toEqual({ prefix: 26, total: "4", shown: ["10.0.0.0/26", "10.0.0.64/26", "10.0.0.128/26", "10.0.0.192/26"] });
    expect(r.warnings).toContain("Subnets come in powers of two, so 3 parts became 4.");
    expect(run("10.0.0.0/31", { split: 4 }).warnings[0]).toContain("cannot be split");
    expect(run("10.0.0.0/8", { split: 1024 }).view.subnets?.shown).toHaveLength(256);
  });
});

describe("cidr IPv6", () => {
  it("parses and prints RFC 5952 forms", () => {
    expect(fmtV6(parseV6("2001:0db8:0000:0000:0000:ff00:0042:8329"))).toBe("2001:db8::ff00:42:8329");
    expect(fmtV6(parseV6("2001:db8:0:1:1:1:1:1"))).toBe("2001:db8:0:1:1:1:1:1");
    expect(fmtV6(parseV6("2001:db8:0:0:1:0:0:1"))).toBe("2001:db8::1:0:0:1");
    expect(fmtV6(parseV6("::"))).toBe("::");
    expect(fmtV6(parseV6("::ffff:192.0.2.128"))).toBe("::ffff:c000:280");
    expect(fmtV6(parseV6("64:ff9b::192.0.2.33"))).toBe("64:ff9b::c000:221");
    expect(fmtV6(parseV6("fe80::1%eth0"))).toBe("fe80::1");
  });
  it("rejects malformed addresses", () => {
    expect(err("2001:db8::1::2/64")).toContain("more than once");
    expect(err("2001:db8:1:2:3:4:5/64")).toContain("has 7 groups");
    expect(err("2001:db8::12345/64")).toContain("not a group of 1 to 4 hex digits");
    expect(err("2001:db8::/129")).toContain("longer than an IPv6 address");
  });
  it("counts exactly with BigInt and names ULA and documentation ranges", () => {
    const { rows, view } = run("2001:db8:abcd::/48");
    expect(rows).toMatchObject({ Network: "2001:db8:abcd::", "Last address": "2001:db8:abcd:ffff:ffff:ffff:ffff:ffff", "/64 subnets": "2^16 (65,536)" });
    expect(rows.Addresses).toBe("2^80 (1,208,925,819,614,629,174,706,176)");
    expect(rows["Reverse DNS zone"]).toBe("d.c.b.a.8.b.d.0.1.0.0.2.ip6.arpa");
    expect(view.special[0]).toMatchObject({ cidr: "2001:db8::/32", name: "Documentation" });
    expect(run("::/0").rows.Addresses).toBe("2^128 (340,282,366,920,938,463,463,374,607,431,768,211,456)");
    expect(run("fd12:3456::/48").view.special[0].ref).toBe("RFC 4193");
  });
  it("splits and tests IPv6", () => {
    expect(run("2001:db8::/32", { split: 2 }).view.subnets?.shown).toEqual(["2001:db8::/33", "2001:db8:8000::/33"]);
    expect(run("2001:db8::/32", { check: "2001:db8:ffff::1" }).view.check?.inside).toBe(true);
    expect(parseBlock("[2001:db8::1]").prefix).toBe(128);
  });
});

describe("cidr detector", () => {
  const d = (s: string) => detectors[0].test(s);
  it("is certain only for a block with a prefix", () => {
    expect(d("10.0.0.0/8")).toEqual({ summary: "IPv4 block 10.0.0.0/8, 16,777,216 addresses", certain: true });
    expect(d("2001:db8::/32")).toMatchObject({ certain: true });
    expect(d("10.0.0.1")).toEqual({ summary: "IPv4 address 10.0.0.1", certain: false });
    expect(d("1.2.3")).toBeNull();
    expect(d("a/b")).toBeNull();
    expect(d("12:30")).toBeNull();
  });
});
