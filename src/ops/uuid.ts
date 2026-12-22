import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { toHex, utf8 } from "../core/bytes";

// Generates UUID v4/v7/v5, ULID and NanoID, and names and decodes pasted IDs.

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const NANO_ALPHABET = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";

export const NAMESPACES: Record<string, string> = {
  dns: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
  url: "6ba7b811-9dad-11d1-80b4-00c04fd430c8",
  oid: "6ba7b812-9dad-11d1-80b4-00c04fd430c8",
  x500: "6ba7b814-9dad-11d1-80b4-00c04fd430c8",
};

const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const fmt = (b: Uint8Array) => {
  const h = toHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const bigOf = (b: Uint8Array) => b.reduce((v, x) => (v << 8n) | BigInt(x), 0n);
const bytesOf = (v: bigint, n: number) => {
  const out = new Uint8Array(n);
  for (let i = n - 1; i >= 0; i--, v >>= 8n) out[i] = Number(v & 255n);
  return out;
};

export function v4(): string {
  const b = rand(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  return fmt(b);
}

// Monotonic state for v7 and ULID: within one millisecond the random part counts up (RFC 9562 6.2 method 2).
const mono = { v7: { ms: -1, r: 0n }, ulid: { ms: -1, r: 0n } };

function nextMono(kind: "v7" | "ulid", now: number, bits: bigint): { ms: number; r: bigint } {
  const s = mono[kind];
  if (now > s.ms) {
    s.ms = now;
    s.r = bigOf(rand(Number((bits + 7n) / 8n))) & ((1n << bits) - 1n);
    if (kind === "v7") s.r &= ~(1n << (bits - 1n)); // leave headroom so the counter rarely overflows
  } else {
    s.r += 1n;
    if (s.r >> bits) {
      s.ms += 1;
      s.r = 0n;
    }
  }
  return { ms: s.ms, r: s.r };
}

export function v7(now = Date.now()): string {
  const { ms, r } = nextMono("v7", now, 74n);
  const randA = (r >> 62n) & 0xfffn;
  const randB = r & ((1n << 62n) - 1n);
  const v = (BigInt(ms) << 80n) | (7n << 76n) | (randA << 64n) | (2n << 62n) | randB;
  return fmt(bytesOf(v, 16));
}

export function parseUuid(s: string): Uint8Array | null {
  const m = /^(?:urn:uuid:)?\{?([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})\}?$/i.exec(s.trim());
  if (!m) return null;
  const h = m.slice(1).join("");
  return Uint8Array.from({ length: 16 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));
}

export async function v5(namespace: string, name: string): Promise<string | null> {
  const ns = parseUuid(namespace);
  if (!ns) return null;
  const n = utf8(name);
  const data = new Uint8Array(16 + n.length);
  data.set(ns);
  data.set(n, 16);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", data)).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  return fmt(h);
}

function crockford(v: bigint, len: number): string {
  let s = "";
  for (let i = 0; i < len; i++, v >>= 5n) s = CROCKFORD[Number(v & 31n)] + s;
  return s;
}

export function ulid(now = Date.now()): string {
  const { ms, r } = nextMono("ulid", now, 80n);
  return crockford(BigInt(ms), 10) + crockford(r, 16);
}

export function nanoid(size: number, alphabet: string): string {
  const chars = Array.from(alphabet);
  const mask = (2 << (31 - Math.clz32((chars.length - 1) | 1))) - 1;
  const step = Math.ceil((1.6 * mask * size) / chars.length);
  let id = "";
  while (true) {
    for (const b of rand(step)) {
      const c = chars[b & mask];
      if (c !== undefined) {
        id += c;
        if (Array.from(id).length === size) return id;
      }
    }
  }
}

async function generate(o: Opts): Promise<Result> {
  const kind = String(o.kind ?? "v4");
  const count = Math.trunc(Number(o.count ?? 1));
  if (!(count >= 1 && count <= 1000)) return fail("Count must be between 1 and 1000");
  const upper = o.upper === true;
  const out: string[] = [];
  const notes: string[] = [];
  if (kind === "v5") {
    const nsKey = String(o.namespace || "dns").trim();
    const ns = NAMESPACES[nsKey.toLowerCase()] ?? nsKey;
    const name = String(o.name ?? "");
    const id = await v5(ns, name);
    if (!id) return fail(`Namespace “${nsKey}” is not dns, url, oid, x500 or a UUID`, { hint: "RFC 9562 defines four namespaces; any UUID works as your own." });
    out.push(id);
    notes.push(`v5 is SHA-1 of the namespace and the name “${name}”: the same pair always gives the same UUID${count > 1 ? ", so Count is ignored" : ""}.`);
  } else if (kind === "nanoid") {
    const size = Math.trunc(Number(o.size ?? 21));
    const alphabet = String(o.alphabet || NANO_ALPHABET);
    const n = new Set(Array.from(alphabet)).size;
    if (!(size >= 2 && size <= 256)) return fail("Length must be between 2 and 256");
    if (n < 2 || n > 256) return fail("The alphabet needs between 2 and 256 different characters");
    if (n !== Array.from(alphabet).length) return fail("The alphabet repeats a character, which would make some characters more likely than others");
    for (let i = 0; i < count; i++) out.push(nanoid(size, alphabet));
    notes.push(`${(size * Math.log2(n)).toFixed(0)} bits of randomness each.`);
  } else {
    const g = kind === "v7" ? () => v7() : kind === "ulid" ? () => ulid() : v4;
    for (let i = 0; i < count; i++) out.push(g());
    if ((kind === "v7" || kind === "ulid") && count > 1) notes.push("IDs made in the same millisecond count up, so this list sorts in the order it was made.");
  }
  return ok(out.map((s) => (upper && kind !== "nanoid" ? s.toUpperCase() : s)).join("\n"), { notes, filename: `${kind}.txt` });
}

// ---- inspection ----

const iso = (ms: number) => {
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? "out of range" : d.toISOString().replace(".000Z", "Z").replace("T", " ").replace("Z", " UTC");
};

const VERSION_NAMES: Record<number, string> = {
  1: "time and node (Gregorian time, MAC address or random node)",
  2: "DCE Security",
  3: "name-based, MD5",
  4: "random",
  5: "name-based, SHA-1",
  6: "reordered time (sortable form of v1)",
  7: "Unix time, sortable",
  8: "custom (vendor-defined layout)",
};

const GREGORIAN_OFFSET = 122192928000000000n; // 100 ns intervals from 1582-10-15 to 1970-01-01

function gregorian(ts: bigint): string {
  const unix100ns = ts - GREGORIAN_OFFSET;
  const ms = Number(unix100ns / 10000n);
  const sub = (unix100ns % 10000n).toString().padStart(4, "0");
  return `${iso(ms)} (+${sub} × 100 ns)`;
}

function inspectUuid(b: Uint8Array): string[] {
  const s = fmt(b);
  const lines: string[] = [];
  if (b.every((x) => x === 0)) return ["Nil UUID (all zero bits), used as “no value”.", `  Canonical  ${s}`];
  if (b.every((x) => x === 255)) return ["Max UUID (all one bits), RFC 9562 section 5.10.", `  Canonical  ${s}`];
  const ver = b[6] >> 4;
  const varBits = b[8] >> 5;
  const variant = varBits >> 2 === 0 ? "NCS (reserved, 0xxx)" : varBits >> 1 === 2 ? "RFC 9562 (10xx)" : varBits === 6 ? "Microsoft GUID (110x)" : "reserved for the future (111x)";
  const rfc = varBits >> 1 === 2;
  lines.push(rfc && VERSION_NAMES[ver] ? `UUID version ${ver}: ${VERSION_NAMES[ver]}` : `UUID with variant ${variant}; the version field is ${ver}`);
  lines.push(`  Canonical  ${s}`);
  lines.push(`  Version    ${ver}`);
  lines.push(`  Variant    ${variant}`);
  if (!rfc) return lines;
  const v = bigOf(b);
  if (ver === 1 || ver === 6) {
    const hex = toHex(b);
    const ts = ver === 1
      ? BigInt("0x" + (parseInt(hex.slice(12, 16), 16) & 0x0fff).toString(16) + hex.slice(8, 12) + hex.slice(0, 8))
      : BigInt("0x" + hex.slice(0, 8) + hex.slice(8, 12) + hex.slice(13, 16));
    lines.push(`  Time       ${gregorian(ts)}`);
    lines.push(`  Clock seq  ${((b[8] & 0x3f) << 8) | b[9]}`);
    const node = Array.from(b.slice(10), (x) => x.toString(16).padStart(2, "0")).join(":");
    lines.push(`  Node       ${node}${b[10] & 1 ? " (multicast bit set: a random node, not a MAC address)" : " (a MAC address if the generator used one)"}`);
  } else if (ver === 7) {
    const ms = Number(v >> 80n);
    lines.push(`  Time       ${iso(ms)} (Unix ms ${ms})`);
    lines.push(`  Random     ${((v >> 64n) & 0xfffn).toString(16).padStart(3, "0")} ${(v & ((1n << 62n) - 1n)).toString(16).padStart(16, "0")} (74 bits; some generators use the first 12 as a counter)`);
  } else if (ver === 4) {
    lines.push("  Random     122 bits; there is nothing else to decode");
  } else if (ver === 3 || ver === 5) {
    lines.push(`  Hash       ${ver === 3 ? "MD5" : "SHA-1"} of a namespace and a name; the name cannot be recovered`);
  } else if (ver === 2) {
    lines.push(`  Domain     ${b[9]} (0 person, 1 group, 2 org)`);
    lines.push(`  Local ID   ${(b[0] << 24 >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3]}`);
  }
  return lines;
}

const ULID_RE = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i;

export function decodeUlid(s: string): { ms: number; random: string } | null {
  if (!ULID_RE.test(s)) return null;
  let ms = 0;
  for (const c of s.slice(0, 10).toUpperCase()) ms = ms * 32 + CROCKFORD.indexOf(c);
  return { ms, random: s.slice(10).toUpperCase() };
}

const EPOCHS: Record<string, [number, string]> = {
  twitter: [1288834974657, "Twitter (X)"],
  discord: [1420070400000, "Discord"],
  unix: [0, "Unix (1970)"],
};

function inspectSnowflake(n: bigint, epochKey: string): string[] {
  const [epoch, name] = EPOCHS[epochKey] ?? EPOCHS.twitter;
  const ms = Number(n >> 22n) + epoch;
  const discord = epochKey === "discord";
  return [
    `Snowflake ID, read with the ${name} epoch`,
    `  Time       ${iso(ms)} (Unix ms ${ms})`,
    `  ${discord ? "Worker   " : "Datacenter"} ${(n >> 17n) & 31n}`,
    `  ${discord ? "Process  " : "Worker    "} ${(n >> 12n) & 31n}`,
    `  ${discord ? "Increment" : "Sequence  "} ${n & 4095n}`,
  ];
}

export function inspectOne(raw: string, o: Opts): { lines: string[]; known: boolean } {
  const s = raw.trim();
  const u = parseUuid(s);
  if (u) return { lines: inspectUuid(u), known: true };
  const ul = decodeUlid(s);
  if (ul) {
    const bytes = bytesOf((BigInt(ul.ms) << 80n) | [...ul.random].reduce((v, c) => (v << 5n) | BigInt(CROCKFORD.indexOf(c)), 0n), 16);
    return { known: true, lines: [`ULID`, `  Time       ${iso(ul.ms)} (Unix ms ${ul.ms})`, `  Random     ${ul.random} (80 bits)`, `  As UUID    ${fmt(bytes)}`] };
  }
  if (/^[0-9a-f]{24}$/i.test(s)) {
    const sec = parseInt(s.slice(0, 8), 16);
    return { known: true, lines: ["MongoDB ObjectId (24 hex digits)", `  Time       ${iso(sec * 1000)} (Unix s ${sec})`, `  Random     ${s.slice(8, 18)}`, `  Counter    ${parseInt(s.slice(18), 16)}`] };
  }
  if (/^\d{15,20}$/.test(s) && BigInt(s) < 1n << 63n) return { lines: inspectSnowflake(BigInt(s), String(o.epoch ?? "twitter")), known: true };
  if (/^[A-Za-z0-9_-]{21}$/.test(s)) return { known: true, lines: ["Probably a NanoID: 21 characters from the URL-safe alphabet", "  NanoIDs are random: 126 bits, no time or other data inside"] };
  const len = Array.from(s).length;
  const alpha = /^[0-9a-f]+$/i.test(s) ? "hex digits" : /^[0-9]+$/.test(s) ? "digits" : /^[A-Za-z0-9_-]+$/.test(s) ? "URL-safe characters" : /^[A-Za-z0-9]+$/.test(s) ? "letters and digits" : "mixed characters";
  return { known: false, lines: [`Not a UUID, ULID, Snowflake, ObjectId or NanoID shape`, `  Length     ${len} ${alpha}`] };
}

function inspect(text: string, o: Opts): Result {
  const ids = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!ids.length) return fail("Paste an ID: a UUID, ULID, Snowflake, MongoDB ObjectId or NanoID");
  const shown = ids.slice(0, 200);
  const parts = shown.map((id) => inspectOne(id, o));
  const notes: string[] = [];
  const warnings: string[] = [];
  if (ids.length > shown.length) warnings.push(`Showing the first 200 of ${ids.length} IDs.`);
  if (parts.some((p) => p.lines[0].startsWith("Snowflake"))) notes.push("A Snowflake carries no mark of which service made it: pick the epoch under Snowflake epoch.");
  if (parts.length === 1 && !parts[0].known) return fail(parts[0].lines.join(". ").replace(/\s+/g, " "), { hint: "UUIDs have 32 hex digits, ULIDs 26 Crockford Base32 characters, Snowflakes 15 to 20 digits." });
  return ok(parts.map((p, i) => (shown.length > 1 ? `${shown[i]}\n` : "") + p.lines.join("\n")).join("\n\n"), { notes, warnings, filename: "ids.txt" });
}

export const ops: Record<string, Op> = {
  // With text in the input, Generate decodes it instead: the mode follows what was pasted.
  generate: {
    label: "Generate IDs",
    in: "text",
    out: "text",
    cost: "live",
    run: async (i, o) => {
      const t = await asText(i);
      if (t.trim()) {
        const r = inspect(t, o);
        if (r.ok) r.notes = [...(r.notes ?? []), "Decoded the pasted ID. Clear the input to generate new ones."];
        return r;
      }
      return generate(o);
    },
  },
  inspect: { label: "Decode an ID", in: "text", out: "text", cost: "live", run: async (i, o) => inspect(await asText(i), o) },
};
