import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { getTemporal } from "../core/temporal";

// Timestamps: epoch numbers, ISO 8601 and RFC 2822 in, every common form and any IANA zone out.

type T = Awaited<ReturnType<typeof getTemporal>>;
type Instant = InstanceType<T["Instant"]>;

const UNITS = { s: 1_000_000_000n, ms: 1_000_000n, us: 1_000n, ns: 1n } as const;
type Unit = keyof typeof UNITS;
const UNIT_NAMES: Record<Unit, string> = { s: "seconds", ms: "milliseconds", us: "microseconds", ns: "nanoseconds" };

/** Unit from the count of integer digits: 1–11 s, 12–14 ms, 15–17 µs, 18+ ns. Counts at a boundary are flagged. */
export function unitFor(digits: number): { unit: Unit; ambiguous?: string } {
  if (digits <= 11) {
    if (digits === 11) return { unit: "s", ambiguous: "11 digits: read as seconds (after the year 2286). As milliseconds it would be 1970–1973." };
    return { unit: "s" };
  }
  if (digits <= 14) {
    if (digits === 12) return { unit: "ms", ambiguous: "12 digits: read as milliseconds (1973–2001). As seconds it would be after the year 5000." };
    return { unit: "ms" };
  }
  if (digits <= 17) return { unit: "us" };
  return { unit: "ns" };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const RFC_ZONES: Record<string, string> = { ut: "+00:00", utc: "+00:00", gmt: "+00:00", z: "+00:00", est: "-05:00", edt: "-04:00", cst: "-06:00", cdt: "-05:00", mst: "-07:00", mdt: "-06:00", pst: "-08:00", pdt: "-07:00" };

interface Parsed {
  instant: Instant;
  kind: string;
  notes: string[];
  warnings: string[];
}

async function parse(T: T, raw: string, o: Opts, now: Instant): Promise<Parsed | Result> {
  const s = raw.trim();
  const notes: string[] = [];
  const warnings: string[] = [];
  if (!s || /^now$/i.test(s)) return { instant: now, kind: "Now", notes, warnings };

  const num = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s.replace(/[_,\s]/g, ""));
  if (num) {
    const digits = num[2].replace(/^0+(?=\d)/, "").length;
    const forced = String(o.unit ?? "auto");
    let unit: Unit;
    if (forced in UNITS) unit = forced as Unit;
    else {
      const u = unitFor(digits);
      unit = u.unit;
      if (u.ambiguous) warnings.push(u.ambiguous + " Set Unit to override.");
    }
    const frac = (num[3] ?? "").slice(0, 9);
    const scale = UNITS[unit];
    let ns = BigInt(num[2]) * scale;
    if (frac) ns += (BigInt(frac.padEnd(9, "0")) * scale) / 1_000_000_000n;
    if ((num[3] ?? "").length > 9 || (frac && scale < 1_000_000_000n && (BigInt(frac.padEnd(9, "0")) * scale) % 1_000_000_000n !== 0n)) warnings.push("Digits below a nanosecond were dropped.");
    if (num[1] === "-") ns = -ns;
    try {
      return { instant: T.Instant.fromEpochNanoseconds(ns), kind: `Unix time in ${UNIT_NAMES[unit]}`, notes, warnings };
    } catch {
      return fail(`${s} ${UNIT_NAMES[unit]} is outside the range dates can have (about 270,000 years either side of 1970)`, { hint: "Check the Unit setting." });
    }
  }

  // RFC 2822 / RFC 1123, as in email headers and HTTP Date.
  const rfc = /^(?:[a-z]{3},?\s+)?(\d{1,2})\s+([a-z]{3})[a-z]*\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4}|[a-z]{1,3})?$/i.exec(s);
  if (rfc) {
    const mon = MONTHS.indexOf(rfc[2].toLowerCase());
    if (mon < 0) return fail(`“${rfc[2]}” is not a month name`);
    let year = Number(rfc[3]);
    if (rfc[3].length === 2) year += year < 50 ? 2000 : 1900;
    const z = rfc[7] ?? "";
    const off = /^[+-]\d{4}$/.test(z) ? `${z.slice(0, 3)}:${z.slice(3)}` : RFC_ZONES[z.toLowerCase()];
    if (z && !off) return fail(`“${z}” is not a zone RFC 2822 allows`, { hint: "Use a numeric offset such as +0100, or UT, GMT, EST, EDT, CST, CDT, MST, MDT, PST or PDT." });
    if (!z) warnings.push("No zone given: read as UTC.");
    const isoText = `${String(year).padStart(4, "0")}-${String(mon + 1).padStart(2, "0")}-${rfc[1].padStart(2, "0")}T${rfc[4].padStart(2, "0")}:${rfc[5]}:${rfc[6] ?? "00"}${off ?? "+00:00"}`;
    try {
      return { instant: T.Instant.from(isoText), kind: "RFC 2822 date", notes, warnings };
    } catch {
      return fail("That date does not exist (check the day and the time)");
    }
  }

  // ISO 8601 / RFC 3339 / RFC 9557 with a bracketed zone.
  const isoLike = s.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, "$1T$2");
  if (/^[+-]?\d{4,6}-?\d{2}-?\d{2}/.test(isoLike)) {
    try {
      if (/\[[^\]]+\]$/.test(isoLike)) return { instant: T.ZonedDateTime.from(isoLike).toInstant(), kind: "ISO 8601 with a time zone", notes, warnings };
      if (/(?:z|[+-]\d{2}(?::?\d{2})?)$/i.test(isoLike) && /t/i.test(isoLike)) return { instant: T.Instant.from(isoLike), kind: "ISO 8601", notes, warnings };
      const zone = o.naive === "local" ? localZone() : "UTC";
      const pdt = T.PlainDateTime.from(isoLike);
      notes.push(`No offset given: read as ${zone === "UTC" ? "UTC" : `local time (${zone})`}. Change “Without an offset” to switch.`);
      return { instant: pdt.toZonedDateTime(zone).toInstant(), kind: "ISO 8601 without an offset", notes, warnings };
    } catch (e) {
      return fail(e instanceof RangeError && /^\d{4}-\d{2}-\d{2}/.test(isoLike) ? "That date or time does not exist, or a part of it is out of range" : "Not a valid ISO 8601 date", { hint: "Examples: 2026-12-22, 2026-12-22T10:00:00Z, 2026-12-22T10:00+05:30[Asia/Kolkata]" });
    }
  }
  return fail("Not a timestamp, ISO 8601 or RFC 2822 date", { hint: "Examples: 1766400000, 1766400000000, 2026-12-22T10:00:00Z, Tue, 22 Dec 2026 10:00:00 +0000" });
}

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function relative(fromMs: number, toMs: number): string {
  const diff = (toMs - fromMs) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [[60, "second"], [3600, "minute"], [86400, "hour"], [86400 * 30.4375, "day"], [86400 * 365.25, "month"], [Infinity, "year"]];
  const div: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, month: 86400 * 30.4375, year: 86400 * 365.25 };
  for (const [limit, unit] of steps) if (abs < limit) return rtf.format(Math.round(diff / div[unit]), unit);
  return "";
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function abbreviation(epochMs: number, zone: string): string {
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(new Date(epochMs));
    const n = p.find((x) => x.type === "timeZoneName")?.value ?? "";
    return /^GMT[+-]/.test(n) || n === "UTC" ? "" : n;
  } catch {
    return "";
  }
}

type Zdt = ReturnType<Instant["toZonedDateTimeISO"]>;
function wall(z: Zdt, withNs: boolean) {
  const frac = withNs && (z.millisecond || z.microsecond || z.nanosecond) ? "." + String(z.millisecond * 1_000_000 + z.microsecond * 1000 + z.nanosecond).padStart(9, "0").replace(/0+$/, "") : "";
  return `${WEEKDAYS[z.dayOfWeek - 1]} ${z.toPlainDate().toString()} ${z.toPlainTime().toString({ smallestUnit: "second" })}${frac}`;
}

function transition(z: Zdt): string {
  const next = z.getTimeZoneTransition("next");
  if (!next) return "no daylight-saving changes ahead";
  const prev = next.subtract({ nanoseconds: 1 });
  const diffMin = (next.offsetNanoseconds - prev.offsetNanoseconds) / 60e9;
  const after = next.toPlainDateTime();
  const before = after.subtract({ minutes: diffMin });
  const hm = (p: typeof after) => p.toPlainTime().toString({ smallestUnit: "minute" });
  const dir = diffMin > 0 ? `+${fmtMinutes(diffMin)}` : `−${fmtMinutes(-diffMin)}`;
  return `next change ${WEEKDAYS[before.dayOfWeek - 1]} ${before.toPlainDate().toString()} ${hm(before)} → ${hm(after)} (${dir})`;
}

const fmtMinutes = (m: number) => (m % 60 === 0 ? `${m / 60} h` : `${m} min`);

export async function convert(raw: string, o: Opts, nowMs = Date.now()): Promise<Result> {
  const T = await getTemporal();
  const now = T.Instant.fromEpochMilliseconds(nowMs);
  const p = await parse(T, raw, o, now);
  if ("ok" in p) return p;
  const { instant, kind, notes, warnings } = p;
  const ns = instant.epochNanoseconds;
  const withNs = ns % 1_000_000_000n !== 0n;
  const lines: string[] = [];
  lines.push(`${kind}`);
  lines.push(`  ISO 8601 (UTC)   ${instant.toString()}`);
  lines.push(`  Unix seconds     ${floorDiv(ns, 1_000_000_000n)}${withNs ? `.${String(mod(ns, 1_000_000_000n)).padStart(9, "0").replace(/0+$/, "")}` : ""}`);
  lines.push(`  Unix ms          ${floorDiv(ns, 1_000_000n)}`);
  lines.push(`  Unix µs          ${floorDiv(ns, 1_000n)}`);
  lines.push(`  Unix ns          ${ns}`);
  const utc = instant.toZonedDateTimeISO("UTC");
  lines.push(`  RFC 2822         ${WEEKDAYS[utc.dayOfWeek - 1]}, ${String(utc.day).padStart(2, "0")} ${cap(MONTHS[utc.month - 1])} ${utc.year} ${utc.toPlainTime().toString({ smallestUnit: "second" })} +0000`);
  const ms = Number(instant.epochMilliseconds);
  if (kind !== "Now") lines.push(`  Relative         ${relative(nowMs, ms)}`);
  lines.push(`  Day of year      ${utc.dayOfYear}, ISO week ${utc.weekOfYear ?? "?"} of ${utc.yearOfWeek ?? utc.year}`);

  const wanted = String(o.zones ?? "").split(/[,\s]+/).map((z) => z.trim()).filter(Boolean);
  const local = localZone();
  const zones: [string, string][] = [["UTC", "UTC"], [`Local`, local]];
  const unknown: string[] = [];
  for (const z of wanted) {
    try {
      const id = instant.toZonedDateTimeISO(z).timeZoneId;
      if (!zones.some(([, x]) => x === id)) zones.push([id, id]);
    } catch {
      unknown.push(z);
    }
  }
  const names = zones.map(([label, id]) => (label === "Local" ? `Local (${id})` : label));
  const w = Math.max(...names.map((n) => n.length)) + 2;
  const walls = zones.map(([, id]) => {
    const abbr = abbreviation(ms, id);
    return wall(instant.toZonedDateTimeISO(id), withNs) + (abbr ? ` ${abbr}` : "");
  });
  const ww = Math.max(...walls.map((x) => x.length)) + 2;
  lines.push("", "Zone".padEnd(w) + "Wall time".padEnd(ww) + "Offset");
  zones.forEach(([, id], i) => {
    const z = instant.toZonedDateTimeISO(id);
    lines.push(`${names[i].padEnd(w)}${walls[i].padEnd(ww)}${z.offset}`);
    if (id !== "UTC") lines.push(`  ${transition(z)}`);
  });
  for (const u of unknown) warnings.push(`“${u}” is not a time zone this browser knows. ${suggest(u)}`);
  return ok(lines.join("\n"), { notes, warnings, filename: "time.txt" });
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const floorDiv = (a: bigint, b: bigint) => (a >= 0n ? a / b : -((-a + b - 1n) / b));
const mod = (a: bigint, b: bigint) => ((a % b) + b) % b;

function suggest(z: string): string {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const key = z.toLowerCase().replace(/[^a-z]/g, "");
  const hit = all.find((x) => x.toLowerCase().replace(/[^a-z]/g, "").endsWith(key) && key.length >= 4);
  return hit ? `Did you mean ${hit}?` : "Zone names look like Europe/London or America/New_York.";
}

export const ops: Record<string, Op> = {
  convert: { label: "Convert a timestamp", in: "text", out: "text", cost: "live", run: async (i, o) => convert(await asText(i), o, typeof o.now === "number" ? o.now : Date.now()) },
};
