import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";

// IPv4 and IPv6 CIDR arithmetic with BigInt, so /0 in IPv6 (2^128 addresses) is exact.

export interface Addr {
  v: 4 | 6;
  n: bigint;
}

export class AddrError extends Error {}

export function parseV4(s: string): bigint {
  const parts = s.split(".");
  if (parts.length !== 4) throw new AddrError(`“${s}” is not an IPv4 address: it needs four numbers separated by dots`);
  let n = 0n;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p) || Number(p) > 255) throw new AddrError(`“${p}” in ${s} is not a number from 0 to 255`);
    if (p.length > 1 && p.startsWith("0")) throw new AddrError(`“${p}” in ${s} has a leading zero, which some tools read as octal; write ${Number(p)}`);
    n = (n << 8n) | BigInt(p);
  }
  return n;
}

export function parseV6(input: string): bigint {
  const s = input.replace(/%.*$/, "");
  if (!/^[0-9a-f:.]+$/i.test(s)) throw new AddrError(`“${input}” is not an IPv6 address`);
  let tail: bigint[] = [];
  let head = s;
  const v4 = /:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const n = parseV4(v4[1]);
    tail = [n >> 16n, n & 0xffffn];
    head = s.slice(0, v4.index);
    if (head.endsWith(":")) head += ":";
  }
  const dbl = head.split("::");
  if (dbl.length > 2) throw new AddrError(`“${input}” has “::” more than once`);
  const groups = (t: string) => (t === "" ? [] : t.split(":"));
  const left = groups(dbl[0]);
  const right = dbl.length === 2 ? groups(dbl[1]) : [];
  for (const g of [...left, ...right]) if (!/^[0-9a-f]{1,4}$/i.test(g)) throw new AddrError(`“${g}” in ${input} is not a group of 1 to 4 hex digits`);
  const total = left.length + right.length + tail.length;
  if (dbl.length === 1 && total !== 8) throw new AddrError(`“${input}” has ${total} groups; IPv6 has 8, or fewer with “::”`);
  if (dbl.length === 2 && total > 7) throw new AddrError(`“${input}” has too many groups for “::” to stand for any`);
  const all = [...left.map((g) => BigInt(parseInt(g, 16))), ...(dbl.length === 2 ? Array<bigint>(8 - total).fill(0n) : []), ...right.map((g) => BigInt(parseInt(g, 16))), ...tail];
  return all.reduce((n, g) => (n << 16n) | g, 0n);
}

export function parseAddr(s: string): Addr {
  const t = s.trim().replace(/^\[|\]$/g, "");
  if (t.includes(":")) return { v: 6, n: parseV6(t) };
  return { v: 4, n: parseV4(t) };
}

export function fmtV4(n: bigint): string {
  return [24n, 16n, 8n, 0n].map((s) => String((n >> s) & 255n)).join(".");
}

/** RFC 5952: lower case, leading zeros dropped, the longest run of two or more zero groups as “::”. */
export function fmtV6(n: bigint): string {
  const g = Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(112 - i * 16)) & 0xffffn));
  let best = -1;
  let len = 0;
  for (let i = 0; i < 8; ) {
    if (g[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && g[j] === 0) j++;
    if (j - i > len && j - i >= 2) [best, len] = [i, j - i];
    i = j;
  }
  const hex = g.map((x) => x.toString(16));
  if (best < 0) return hex.join(":");
  return `${hex.slice(0, best).join(":")}::${hex.slice(best + len).join(":")}`;
}

export const fmt = (a: Addr) => (a.v === 4 ? fmtV4(a.n) : fmtV6(a.n));
const bits = (v: 4 | 6) => (v === 4 ? 32 : 128);
const maskOf = (v: 4 | 6, p: number) => ((1n << BigInt(bits(v))) - 1n) ^ ((1n << BigInt(bits(v) - p)) - 1n);

export interface Block {
  v: 4 | 6;
  prefix: number;
  network: bigint;
  last: bigint;
  given: bigint;
}

export function parseBlock(s: string): Block {
  const t = s.trim();
  if (!t) throw new AddrError("Paste a block such as 10.0.0.0/8 or 2001:db8::/32, or a single address");
  let addr = t;
  let pre: string | undefined;
  const slash = /^(.*?)\s*\/\s*(\S+)$/.exec(t);
  const space = /^(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)$/.exec(t);
  if (slash) [, addr, pre] = slash;
  else if (space) [, addr, pre] = space;
  const a = parseAddr(addr);
  let prefix = bits(a.v);
  if (pre !== undefined) {
    if (/^\d+$/.test(pre)) prefix = Number(pre);
    else if (a.v === 4 && pre.includes(".")) {
      const m = parseV4(pre);
      const ones = m.toString(2).padStart(32, "0");
      if (!/^1*0*$/.test(ones)) throw new AddrError(`${pre} is not a valid netmask: its one bits must come first`);
      prefix = ones.indexOf("0") < 0 ? 32 : ones.indexOf("0");
    } else throw new AddrError(`“/${pre}” is not a prefix length`);
    if (prefix > bits(a.v)) throw new AddrError(`/${prefix} is longer than an IPv${a.v} address (${bits(a.v)} bits)`);
  }
  const mask = maskOf(a.v, prefix);
  const network = a.n & mask;
  return { v: a.v, prefix, network, last: network | (((1n << BigInt(bits(a.v))) - 1n) ^ mask), given: a.n };
}

// [block, name, reference]
const SPECIAL: [string, string, string][] = [
  ["0.0.0.0/8", "“This network”", "RFC 791"],
  ["10.0.0.0/8", "Private network", "RFC 1918"],
  ["100.64.0.0/10", "Carrier-grade NAT (shared address space)", "RFC 6598"],
  ["127.0.0.0/8", "Loopback", "RFC 1122"],
  ["169.254.0.0/16", "Link-local", "RFC 3927"],
  ["172.16.0.0/12", "Private network", "RFC 1918"],
  ["192.0.0.0/24", "IETF protocol assignments", "RFC 6890"],
  ["192.0.2.0/24", "Documentation (TEST-NET-1)", "RFC 5737"],
  ["192.88.99.0/24", "6to4 relay anycast (deprecated)", "RFC 7526"],
  ["192.168.0.0/16", "Private network", "RFC 1918"],
  ["198.18.0.0/15", "Benchmarking", "RFC 2544"],
  ["198.51.100.0/24", "Documentation (TEST-NET-2)", "RFC 5737"],
  ["203.0.113.0/24", "Documentation (TEST-NET-3)", "RFC 5737"],
  ["224.0.0.0/4", "Multicast", "RFC 5771"],
  ["240.0.0.0/4", "Reserved for future use", "RFC 1112"],
  ["255.255.255.255/32", "Limited broadcast", "RFC 919"],
  ["::/128", "Unspecified address", "RFC 4291"],
  ["::1/128", "Loopback", "RFC 4291"],
  ["::ffff:0:0/96", "IPv4-mapped addresses", "RFC 4291"],
  ["64:ff9b::/96", "IPv4/IPv6 translation (NAT64)", "RFC 6052"],
  ["100::/64", "Discard prefix", "RFC 6666"],
  ["2001::/32", "Teredo", "RFC 4380"],
  ["2001:db8::/32", "Documentation", "RFC 3849"],
  ["2002::/16", "6to4", "RFC 3056"],
  ["3fff::/20", "Documentation", "RFC 9637"],
  ["fc00::/7", "Unique local addresses (ULA, private)", "RFC 4193"],
  ["fe80::/10", "Link-local", "RFC 4291"],
  ["ff00::/8", "Multicast", "RFC 4291"],
];
const SPECIAL_BLOCKS = SPECIAL.map(([b, name, ref]) => ({ block: parseBlock(b), cidr: b, name, ref }));

export function specialRanges(b: Block): { cidr: string; name: string; ref: string; relation: "inside" | "contains" }[] {
  const out: { cidr: string; name: string; ref: string; relation: "inside" | "contains" }[] = [];
  for (const s of SPECIAL_BLOCKS) {
    if (s.block.v !== b.v) continue;
    if (b.network >= s.block.network && b.last <= s.block.last) out.push({ cidr: s.cidr, name: s.name, ref: s.ref, relation: "inside" });
    else if (s.block.network >= b.network && s.block.last <= b.last) out.push({ cidr: s.cidr, name: s.name, ref: s.ref, relation: "contains" });
  }
  return out;
}

const group3 = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");

export interface CidrView {
  family: 4 | 6;
  cidr: string;
  rows: [string, string][];
  special: { cidr: string; name: string; ref: string; relation: "inside" | "contains" }[];
  check?: { address: string; inside: boolean; text: string };
  subnets?: { prefix: number; total: string; shown: string[] };
}

export function calc(input: string, o: Opts): Result {
  let b: Block;
  try {
    b = parseBlock(input);
  } catch (e) {
    if (e instanceof AddrError) return fail(e.message);
    throw e;
  }
  const A = (n: bigint) => fmt({ v: b.v, n });
  const width = bits(b.v);
  const size = 1n << BigInt(width - b.prefix);
  const cidr = `${A(b.network)}/${b.prefix}`;
  const notes: string[] = [];
  const warnings: string[] = [];
  if (b.given !== b.network) notes.push(`${A(b.given)} has host bits set; the block it belongs to is ${cidr}.`);
  const rows: [string, string][] = [["Block", cidr], ["Network", A(b.network)]];
  if (b.v === 4) {
    const mask = maskOf(4, b.prefix);
    rows.push(["Netmask", fmtV4(mask)], ["Wildcard", fmtV4(mask ^ 0xffffffffn)]);
    if (b.prefix <= 30) {
      rows.push(["Broadcast", A(b.last)], ["First host", A(b.network + 1n)], ["Last host", A(b.last - 1n)], ["Usable hosts", group3(size - 2n)]);
    } else if (b.prefix === 31) {
      rows.push(["First host", A(b.network)], ["Last host", A(b.last)], ["Usable hosts", "2 (point-to-point link, RFC 3021: no network or broadcast address)"]);
    } else rows.push(["Usable hosts", "1 (a single address)"]);
    rows.push(["Addresses", group3(size)]);
    rows.push(["Mask bits", maskOf(4, b.prefix).toString(2).padStart(32, "0").replace(/(.{8})(?!$)/g, "$1.")]);
    rows.push(["Range as integers", `${b.network} – ${b.last}`]);
  } else {
    rows.push(["Last address", A(b.last)], ["Netmask", fmtV6(maskOf(6, b.prefix))]);
    rows.push(["Addresses", b.prefix >= 64 ? group3(size) : `2^${width - b.prefix} (${group3(size)})`]);
    if (b.prefix < 64) rows.push(["/64 subnets", `2^${64 - b.prefix} (${group3(1n << BigInt(64 - b.prefix))})`]);
    const full = b.network.toString(16).padStart(32, "0").replace(/(.{4})(?!$)/g, "$1:");
    rows.push(["Expanded", full]);
    if (b.prefix % 4 === 0 && b.prefix > 0) {
      const nib = b.network.toString(16).padStart(32, "0").slice(0, b.prefix / 4).split("").reverse().join(".");
      rows.push(["Reverse DNS zone", `${nib}.ip6.arpa`]);
    }
  }
  if (b.v === 4 && b.prefix % 8 === 0 && b.prefix > 0 && b.prefix < 32) {
    const octets = fmtV4(b.network).split(".").slice(0, b.prefix / 8).reverse().join(".");
    rows.push(["Reverse DNS zone", `${octets}.in-addr.arpa`]);
  }

  const view: CidrView = { family: b.v, cidr, rows, special: specialRanges(b) };

  const checkText = String(o.check ?? "").trim();
  if (checkText) {
    try {
      const a = parseAddr(checkText.replace(/\/.*$/, ""));
      if (a.v !== b.v) view.check = { address: checkText, inside: false, text: `${checkText} is IPv${a.v}; the block is IPv${b.v}.` };
      else {
        const inside = a.n >= b.network && a.n <= b.last;
        view.check = { address: fmt(a), inside, text: inside ? `${fmt(a)} is inside ${cidr}, address ${group3(a.n - b.network)} of ${group3(size)} counting from 0.` : `${fmt(a)} is outside ${cidr}.` };
      }
    } catch (e) {
      if (!(e instanceof AddrError)) throw e;
      view.check = { address: checkText, inside: false, text: e.message };
    }
  }

  const split = Math.trunc(Number(o.split ?? 0));
  if (split > 1) {
    const add = Math.ceil(Math.log2(split));
    const np = b.prefix + add;
    if (np > width) warnings.push(`A /${b.prefix} cannot be split into ${split} parts: that needs /${np}, longer than ${width} bits.`);
    else {
      if (2 ** add !== split) warnings.push(`Subnets come in powers of two, so ${split} parts became ${2 ** add}.`);
      const step = 1n << BigInt(width - np);
      const count = 1n << BigInt(add);
      const shown: string[] = [];
      for (let i = 0n; i < count && i < 256n; i++) shown.push(`${A(b.network + i * step)}/${np}`);
      view.subnets = { prefix: np, total: group3(count), shown };
      if (count > 256n) warnings.push(`Showing the first 256 of ${group3(count)} subnets.`);
    }
  }

  const text = [...rows.map(([k, v]) => `${k.padEnd(18)}${v}`), ...view.special.map((s) => `${s.relation === "inside" ? "Inside" : "Contains"} ${s.cidr}: ${s.name} (${s.ref})`), ...(view.check ? [view.check.text] : []), ...(view.subnets?.shown ?? [])].join("\n");
  return ok(text, { view, notes, warnings });
}

export const ops: Record<string, Op> = {
  calc: { label: "Calculate a CIDR block", in: "text", out: "view", cost: "live", run: async (i, o) => calc(await asText(i), o) },
};
