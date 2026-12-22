import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { getTemporal } from "../core/temporal";

// Cron parser and evaluator for four dialects: Vixie/POSIX (5 fields), 6 fields with seconds
// first, Quartz (seconds first, optional year, ? L W #) and AWS EventBridge (year last, ? L W #, UTC).

export type Dialect = "unix" | "seconds" | "quartz" | "aws";
export const DIALECT_NAMES: Record<Dialect, string> = {
  unix: "5-field (Vixie cron, POSIX)",
  seconds: "6-field with seconds",
  quartz: "Quartz",
  aws: "AWS EventBridge",
};

class CronError extends Error {
  constructor(message: string, readonly field?: string) {
    super(message);
  }
}

type Item = { kind: "star" } | { kind: "value"; a: number } | { kind: "range"; a: number; b: number } | { kind: "step"; a: number; b: number; step: number; from: "star" | "value" | "range" };
type DomSpecial = { kind: "L"; offset: number } | { kind: "LW" } | { kind: "W"; day: number };
type DowSpecial = { kind: "last"; dow: number } | { kind: "nth"; dow: number; n: number };

interface Field {
  name: string;
  text: string;
  min: number;
  max: number;
  values: Set<number>;
  items: Item[];
  /** Field is `*` or `?`: unrestricted. */
  any: boolean;
  /** First character is `*` (Vixie's rule for combining the two day fields). */
  starFirst: boolean;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const MACROS: Record<string, string> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

function parseField(text: string, name: string, min: number, max: number, names?: string[], nameBase = 0, allowQ = false): Field {
  const values = new Set<number>();
  const items: Item[] = [];
  if (text === "?") {
    if (!allowQ) throw new CronError(`“?” is only allowed in the day fields of Quartz, AWS and 6-field expressions, not in the ${name} field`, name);
    for (let i = min; i <= max; i++) values.add(i);
    return { name, text, min, max, values, items: [{ kind: "star" }], any: true, starFirst: true };
  }
  const num = (t: string): number => {
    const up = t.toUpperCase();
    if (names) {
      const i = names.indexOf(up);
      if (i >= 0) return i + nameBase;
    }
    if (!/^\d+$/.test(t)) throw new CronError(`“${t}” is not a number${names ? " or a name" : ""} in the ${name} field`, name);
    const n = Number(t);
    if (n < min || n > max) throw new CronError(`${n} is out of range for ${name} (${min} to ${max})`, name);
    return n;
  };
  for (const part of text.split(",")) {
    if (!part) throw new CronError(`Empty item in the ${name} field: check the commas`, name);
    const [rangeText, stepText, extra] = part.split("/");
    if (extra !== undefined) throw new CronError(`“${part}” has more than one “/” in the ${name} field`, name);
    let a: number;
    let b: number;
    let from: "star" | "value" | "range";
    if (rangeText === "*") [a, b, from] = [min, max, "star"];
    else if (rangeText.includes("-")) {
      const [x, y, z] = rangeText.split("-");
      if (z !== undefined || !x || !y) throw new CronError(`“${rangeText}” is not a range in the ${name} field`, name);
      [a, b, from] = [num(x), num(y), "range"];
      if (a > b) throw new CronError(`${rangeText} runs backwards in the ${name} field; write it as two ranges, such as ${x}-${max},${min}-${y}`, name);
    } else {
      a = num(rangeText);
      [b, from] = [stepText !== undefined ? max : a, "value"];
    }
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText) || Number(stepText) === 0) throw new CronError(`“/${stepText}” is not a step in the ${name} field: use a whole number above 0`, name);
      const step = Number(stepText);
      for (let i = a; i <= b; i += step) values.add(i);
      items.push({ kind: "step", a, b, step, from });
    } else {
      for (let i = a; i <= b; i++) values.add(i);
      items.push(from === "star" ? { kind: "star" } : a === b ? { kind: "value", a } : { kind: "range", a, b });
    }
  }
  const any = text === "*";
  return { name, text, min, max, values, items, any, starFirst: text.startsWith("*") };
}

export interface Schedule {
  dialect: Dialect;
  seconds: Field;
  minutes: Field;
  hours: Field;
  dom: Field;
  domSpecial?: DomSpecial;
  months: Field;
  dow: Field;
  dowSpecial?: DowSpecial;
  years?: Field;
  /** Vixie: when both day fields are restricted, a day matches if either does. */
  dayOr: boolean;
}

export function detectDialect(fields: string[], wrapped: boolean): { dialect: Dialect; why: string } {
  if (wrapped) return { dialect: "aws", why: "Detected from the cron(…) wrapper" };
  if (fields.length === 5) return { dialect: "unix", why: "Detected from the field count" };
  if (fields.length === 7) return { dialect: "quartz", why: "Detected from the field count: 7, the last a year" };
  if (fields.length === 6) {
    // AWS puts the day fields at positions 3 and 5, Quartz at 4 and 6; “?” can only sit in a day field.
    if (fields[2] === "?" || fields[4] === "?") return { dialect: "aws", why: "Detected from “?” where AWS puts the day fields" };
    if (fields.some((f) => /[?LW#]/i.test(f))) return { dialect: "quartz", why: "Detected from Quartz characters (? L W #)" };
    return { dialect: "seconds", why: "Detected from the field count: 6, seconds first" };
  }
  throw new CronError(`Cron has 5, 6 or 7 fields; this has ${fields.length}`);
}

function dayOfMonthSpecial(t: string): DomSpecial | null {
  const u = t.toUpperCase();
  if (u === "L") return { kind: "L", offset: 0 };
  if (u === "LW" || u === "WL") return { kind: "LW" };
  let m = /^L-(\d{1,2})$/.exec(u);
  if (m) {
    const n = Number(m[1]);
    if (n > 30) throw new CronError(`L-${n}: the offset from the last day must be 30 or less`, "day-of-month");
    return { kind: "L", offset: n };
  }
  m = /^(\d{1,2})W$/.exec(u);
  if (m) {
    const d = Number(m[1]);
    if (d < 1 || d > 31) throw new CronError(`${d}W: the day must be 1 to 31`, "day-of-month");
    return { kind: "W", day: d };
  }
  return null;
}

function dayOfWeekSpecial(t: string, base: number): DowSpecial | null {
  const u = t.toUpperCase();
  const dayNum = (x: string) => {
    const i = DAYS.indexOf(x);
    if (i >= 0) return i;
    const n = Number(x) - base;
    if (!/^\d$/.test(x) || n < 0 || n > 7) throw new CronError(`“${x}” is not a day of the week`, "day-of-week");
    return n % 7;
  };
  if (u === "L") return { kind: "last", dow: 6 };
  let m = /^([A-Z]{3}|\d)L$/.exec(u);
  if (m) return { kind: "last", dow: dayNum(m[1]) };
  m = /^([A-Z]{3}|\d)#(\d)$/.exec(u);
  if (m) {
    const n = Number(m[2]);
    if (n < 1 || n > 5) throw new CronError(`#${n}: the week number must be 1 to 5`, "day-of-week");
    return { kind: "nth", dow: dayNum(m[1]), n };
  }
  return null;
}

export function parseCron(raw: string, dialectOpt = "auto"): { s: Schedule; why: string; expanded?: string } {
  let text = raw.trim().replace(/\s+/g, " ");
  if (!text) throw new CronError("Type a cron expression such as */15 9-17 * * 1-5");
  let expanded: string | undefined;
  const macro = MACROS[text.toLowerCase()];
  if (text.toLowerCase() === "@reboot") throw new CronError("@reboot runs once when the cron daemon starts; it has no schedule to show");
  if (/^rate\(/i.test(text)) throw new CronError("rate() is an AWS rate expression, not cron: it runs at a fixed interval from when the rule was created");
  if (macro) {
    expanded = macro;
    text = macro;
  } else if (text.startsWith("@")) throw new CronError(`${text.split(" ")[0]} is not a cron macro; known ones are @yearly, @monthly, @weekly, @daily, @hourly and @reboot`);
  const wrapped = /^cron\((.*)\)$/i.exec(text);
  if (wrapped) text = wrapped[1].trim();
  const f = text.split(" ");
  let dialect: Dialect;
  let why: string;
  if (dialectOpt !== "auto" && dialectOpt in DIALECT_NAMES) {
    dialect = dialectOpt as Dialect;
    why = "Chosen under Dialect";
    const want = { unix: [5], seconds: [6], quartz: [6, 7], aws: [6] }[dialect];
    if (!want.includes(f.length)) throw new CronError(`${DIALECT_NAMES[dialect]} expressions have ${want.join(" or ")} fields; this has ${f.length}`);
  } else ({ dialect, why } = detectDialect(f, !!wrapped));

  if (dialect === "unix") {
    const ext = [f[2], f[4]].find((t) => /^(L|LW|L-\d+|\d+W|\w+L|\w+#\d|\?)$/i.test(t));
    if (ext) throw new CronError(`“${ext}” is a Quartz and AWS extension; 5-field cron does not have it. Add a seconds field to use Quartz, or choose a dialect.`, ext === f[2] ? "day-of-month" : "day-of-week");
  }
  const [sec, min, hour, dom, mon, dow, year] =
    dialect === "unix" ? ["0", ...f] : dialect === "aws" ? ["0", ...f] : f;
  const special = dialect !== "unix";
  const dowBase = dialect === "quartz" || dialect === "aws" ? 1 : 0;
  const seconds = parseField(sec, "second", 0, 59);
  const minutes = parseField(min, "minute", 0, 59);
  const hours = parseField(hour, "hour", 0, 23);
  const months = parseField(mon, "month", 1, 12, MONTHS, 1);

  const domSpecial = special ? dayOfMonthSpecial(dom) : null;
  const domF = domSpecial ? { name: "day-of-month", text: dom, min: 1, max: 31, values: new Set<number>(), items: [], any: false, starFirst: false } : parseField(dom, "day-of-month", 1, 31, undefined, 0, special);
  const dowSpecial = special ? dayOfWeekSpecial(dow, dowBase) : null;
  let dowF: Field;
  if (dowSpecial) dowF = { name: "day-of-week", text: dow, min: 0, max: 6, values: new Set(), items: [], any: false, starFirst: false };
  else {
    const p = parseField(dow, "day-of-week", dowBase, 7, DAYS, dowBase, special);
    // Normalise to 0 = Sunday … 6 = Saturday. In 5-field cron both 0 and 7 are Sunday.
    p.values = new Set([...p.values].map((v) => (v - dowBase) % 7));
    dowF = p;
  }
  if (!special && (dom === "?" || dow === "?")) throw new CronError("“?” is not part of 5-field cron; use *");
  if (dialect === "quartz" || dialect === "aws") {
    const domQ = dom === "?";
    const dowQ = dow === "?";
    if (domQ === dowQ) throw new CronError(dialect === "aws" ? "AWS needs “?” in exactly one of day-of-month and day-of-week" : "Quartz needs “?” in exactly one of day-of-month and day-of-week");
  }
  let years: Field | undefined;
  if (year !== undefined) years = parseField(year, "year", 1970, dialect === "aws" ? 2199 : 2099);
  // Vixie's rule: if either day field starts with “*”, both must match; otherwise either may.
  const dayOr = (dialect === "unix" || dialect === "seconds") && !domF.starFirst && !dowF.starFirst;
  return { s: { dialect, seconds, minutes, hours, dom: domF, domSpecial: domSpecial ?? undefined, months, dow: dowF, dowSpecial: dowSpecial ?? undefined, years, dayOr }, why, expanded };
}

// ---- matching days ----

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

function domMatches(s: Schedule, y: number, m: number, d: number): boolean {
  const sp = s.domSpecial;
  if (!sp) return s.dom.values.has(d);
  const last = daysIn(y, m);
  if (sp.kind === "L") return d === Math.max(1, last - sp.offset);
  if (sp.kind === "LW") {
    let t = last;
    while (weekday(y, m, t) === 0 || weekday(y, m, t) === 6) t--;
    return d === t;
  }
  // nW: the weekday nearest the given day, without leaving the month.
  const target = Math.min(sp.day, last);
  const wd = weekday(y, m, target);
  let t = target;
  if (wd === 6) t = target === 1 ? 3 : target - 1;
  else if (wd === 0) t = target === last ? target - 2 : target + 1;
  return d === t;
}

function dowMatches(s: Schedule, y: number, m: number, d: number): boolean {
  const wd = weekday(y, m, d);
  const sp = s.dowSpecial;
  if (!sp) return s.dow.values.has(wd);
  if (wd !== sp.dow) return false;
  if (sp.kind === "last") return d + 7 > daysIn(y, m);
  return Math.ceil(d / 7) === sp.n;
}

function dayMatches(s: Schedule, y: number, m: number, d: number): boolean {
  if (!s.months.values.has(m)) return false;
  if (s.years && !s.years.values.has(y)) return false;
  const domR = !!s.domSpecial || !(s.dom.any || s.dom.text === "?");
  const dowR = !!s.dowSpecial || !(s.dow.any || s.dow.text === "?");
  if (s.dayOr) return domMatches(s, y, m, d) || dowMatches(s, y, m, d);
  return (!domR || domMatches(s, y, m, d)) && (!dowR || dowMatches(s, y, m, d));
}

// ---- next runs ----

export interface Run {
  local: string;
  utc: string;
  offset: string;
  epochMs: number;
  flag?: "gap" | "overlap";
}

export async function nextRuns(s: Schedule, zone: string, fromMs: number, count = 10): Promise<{ runs: Run[]; searchedYears: number }> {
  const T = await getTemporal();
  const start = T.Instant.fromEpochMilliseconds(fromMs);
  const startZ = start.toZonedDateTimeISO(zone);
  const startLocal = startZ.toPlainDate();
  // On the first day, wall-clock times more than 3 hours before now cannot be after now in any zone's DST shift.
  const skipBefore = startZ.hour * 3600 + startZ.minute * 60 + startZ.second - 3 * 3600;
  const runs: Run[] = [];
  const seen = new Set<number>();
  const secs = [...s.seconds.values].sort((a, b) => a - b);
  const mins = [...s.minutes.values].sort((a, b) => a - b);
  const hrs = [...s.hours.values].sort((a, b) => a - b);
  const maxYear = s.years ? Math.max(...s.years.values) : Infinity;
  const LIMIT_DAYS = 366 * 28 + 2; // the Gregorian weekday pattern repeats within 28 years outside century leap rules
  let day = Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day);
  for (let i = 0; i < LIMIT_DAYS && runs.length < count; i++, day += 86_400_000) {
    const dt = new Date(day);
    const [y, m, d] = [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
    if (y > maxYear) break;
    if (!dayMatches(s, y, m, d)) continue;
    for (const h of hrs) {
      for (const mi of mins) {
        for (const se of secs) {
          if (i === 0 && h * 3600 + mi * 60 + se < skipBefore) continue;
          const pdt = new T.PlainDateTime(y, m, d, h, mi, se);
          const z = pdt.toZonedDateTime(zone, { disambiguation: "compatible" });
          const ms = z.epochMilliseconds;
          if (ms <= fromMs || seen.has(ms)) continue;
          const gap = !z.toPlainDateTime().equals(pdt);
          const overlap = !gap && pdt.toZonedDateTime(zone, { disambiguation: "later" }).epochMilliseconds !== ms;
          seen.add(ms);
          const unit = secs.some((v) => v) ? "second" : "minute";
          runs.push({
            local: `${DAY_NAMES[z.dayOfWeek % 7].slice(0, 3)} ${z.toPlainDate().toString()} ${z.toPlainTime().toString({ smallestUnit: unit })}`,
            utc: z.toInstant().toString({ smallestUnit: unit }).replace("T", " ").replace("Z", " UTC"),
            offset: z.offset,
            epochMs: ms,
            flag: gap ? "gap" : overlap ? "overlap" : undefined,
          });
          if (runs.length >= count) break;
        }
        if (runs.length >= count) break;
      }
      if (runs.length >= count) break;
    }
  }
  return { runs, searchedYears: 28 };
}

// ---- plain language ----

function domSpecialText(sp: DomSpecial): string {
  if (sp.kind === "LW") return "on the last weekday of the month";
  if (sp.kind === "W") return `on the weekday nearest day ${sp.day} of the month`;
  return sp.offset ? `${sp.offset} day${sp.offset > 1 ? "s" : ""} before the last day of the month` : "on the last day of the month";
}

const ord = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return `${n}${s}`;
};
const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const pad2 = (n: number) => String(n).padStart(2, "0");

function itemText(it: Item, fmt: (n: number) => string, unit: string, full: [number, number]): string {
  switch (it.kind) {
    case "star":
      return `every ${unit}`;
    case "value":
      return fmt(it.a);
    case "range":
      return `${fmt(it.a)} through ${fmt(it.b)}`;
    case "step": {
      const every = `every ${it.step === 1 ? "" : ord(it.step) + " "}${unit}`;
      if (it.from === "star" || (it.a === full[0] && it.b === full[1])) return every;
      if (it.from === "value") return `${every} from ${fmt(it.a)}`;
      return `${every} from ${fmt(it.a)} through ${fmt(it.b)}`;
    }
  }
}

/** `unit` names the field in “every 2nd day”; `one` and `many` prefix plain values (“minute 5”, “days 1 and 15”). */
function fieldText(f: Field, fmt: (n: number) => string, unit: string, one = unit, many = one && `${one}s`): string {
  if (f.any) return `every ${unit}`;
  const singles = f.items.every((i) => i.kind === "value");
  if (singles) {
    const prefix = f.items.length > 1 ? many : one;
    return `${prefix ? prefix + " " : ""}${listJoin(f.items.map((i) => fmt((i as { a: number }).a)))}`;
  }
  return listJoin(f.items.map((i) => itemText(i, fmt, unit, [f.min, f.max])));
}

export function describeSchedule(s: Schedule): string {
  const hasSec = s.dialect === "seconds" || s.dialect === "quartz";
  const fixed = (f: Field) => f.items.every((i) => i.kind === "value");
  const secZero = !hasSec || (fixed(s.seconds) && s.seconds.values.size === 1 && s.seconds.values.has(0));
  let time: string;
  if (fixed(s.minutes) && fixed(s.hours) && (secZero || fixed(s.seconds)) && s.hours.values.size * s.minutes.values.size * (secZero ? 1 : s.seconds.values.size) <= 6) {
    const ts: string[] = [];
    for (const h of [...s.hours.values].sort((a, b) => a - b))
      for (const m of [...s.minutes.values].sort((a, b) => a - b))
        for (const se of secZero ? [0] : [...s.seconds.values].sort((a, b) => a - b)) ts.push(`${pad2(h)}:${pad2(m)}${secZero ? "" : `:${pad2(se)}`}`);
    time = `At ${listJoin(ts)}`;
  } else {
    const parts: string[] = [];
    if (!secZero) parts.push(fieldText(s.seconds, String, "second"));
    const minuteText = fieldText(s.minutes, String, "minute");
    if (!(secZero === false && s.minutes.any && s.hours.any)) parts.push(s.minutes.items.every((i) => i.kind === "value") ? `at ${minuteText}` : minuteText);
    if (!s.hours.any) {
      if (s.hours.items.length === 1 && s.hours.items[0].kind === "range") {
        const it = s.hours.items[0];
        parts.push(`between ${pad2(it.a)}:00 and ${pad2(it.b)}:59`);
      } else parts.push(`past ${fieldText(s.hours, String, "hour")}`);
    } else if (s.minutes.items.every((i) => i.kind === "value")) parts.push("past every hour");
    time = parts.join(", ").replace(/^./, (c) => c.toUpperCase());
  }

  const days: string[] = [];
  let domText = "";
  if (s.domSpecial) {
    const sp = s.domSpecial;
    domText = domSpecialText(sp);
  } else if (!s.dom.any && s.dom.text !== "?") domText = `on ${fieldText(s.dom, String, "day-of-month", "day-of-month", "days-of-month")}`;
  let dowText = "";
  if (s.dowSpecial) {
    const sp = s.dowSpecial;
    dowText = sp.kind === "last" ? `on the last ${DAY_NAMES[sp.dow]} of the month` : `on the ${["", "first", "second", "third", "fourth", "fifth"][sp.n]} ${DAY_NAMES[sp.dow]} of the month`;
  } else if (!s.dow.any && s.dow.text !== "?") {
    const names = (n: number) => DAY_NAMES[(n - (s.dialect === "quartz" || s.dialect === "aws" ? 1 : 0) + 7) % 7];
    dowText = `on ${fieldText(s.dow, names, "day", "")}`;
  }
  if (domText && dowText) days.push(s.dayOr ? `${domText}, or ${dowText}` : `${domText} and ${dowText}`);
  else if (domText || dowText) days.push(domText || dowText);
  if (!s.months.any) days.push(`in ${fieldText(s.months, (n) => MONTH_NAMES[n - 1], "month", "")}`);
  if (s.years && !s.years.any) days.push(`in ${fieldText(s.years, String, "year", "")}`);
  return [time, ...days].join(", ");
}

// ---- the op ----

export interface CronView {
  dialect: Dialect;
  dialectName: string;
  why: string;
  expanded?: string;
  reading: string;
  zone: string;
  fields: [string, string, string][];
  runs: (Run & { rel: string })[];
}

function relative(fromMs: number, toMs: number): string {
  const s = Math.round((toMs - fromMs) / 1000);
  if (s < 60) return `in ${s} s`;
  if (s < 3600) return `in ${Math.round(s / 60)} min`;
  if (s < 86400 * 2) return `in ${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  if (s < 86400 * 60) return `in ${Math.round(s / 86400)} days`;
  return `in ${Math.round(s / (86400 * 30.44))} months`;
}

export async function explain(raw: string, o: Opts): Promise<Result> {
  let parsed: ReturnType<typeof parseCron>;
  try {
    parsed = parseCron(raw, String(o.dialect ?? "auto"));
  } catch (e) {
    if (e instanceof CronError) return fail(e.message, { hint: e.field ? `Check the ${e.field} field.` : undefined });
    throw e;
  }
  const { s, why, expanded } = parsed;
  const notes: string[] = [];
  const warnings: string[] = [];
  const T = await getTemporal();
  let zone = String(o.zone ?? "").trim() || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  if (s.dialect === "aws") {
    if (String(o.zone ?? "").trim() && zone !== "UTC") warnings.push("AWS EventBridge cron rules run in UTC, so the zone setting is ignored. EventBridge Scheduler can take a zone; read the times below as UTC.");
    zone = "UTC";
  }
  try {
    zone = T.Now.zonedDateTimeISO(zone).timeZoneId;
  } catch {
    return fail(`“${zone}” is not a time zone this browser knows`, { hint: "Use an IANA name such as Europe/London, or leave it empty for your own zone." });
  }
  const from = typeof o.now === "number" ? o.now : Date.now();
  const { runs } = await nextRuns(s, zone, from);
  if (s.dayOr) notes.push("Both day fields are set. Vixie cron runs on days that match either one, not both.");
  if (runs.some((r) => r.flag)) warnings.push("Some runs fall in a daylight-saving change. Schedulers differ: some skip a time that does not exist or run it right after the jump, and some run a repeated time twice.");
  if (!runs.length) warnings.push(s.years ? "No run in the years allowed by the year field." : "This expression never runs in the next 28 years (for example, 30 February).");
  const reading = describeSchedule(s);
  const fieldRows: [string, string, string][] = [];
  const show = (name: string, f: Field | undefined, meaning: string) => f && fieldRows.push([name, f.text, meaning]);
  const has = s.dialect === "seconds" || s.dialect === "quartz";
  const all = (f: Field, unit: string, fmt: (n: number) => string = String, one = "") => (f.any ? (f.text === "?" ? "no value (?)" : `every ${unit}`) : fieldText(f, fmt, unit, one));
  if (has) show("Second", s.seconds, all(s.seconds, "second", String, "second"));
  show("Minute", s.minutes, all(s.minutes, "minute", String, "minute"));
  show("Hour", s.hours, all(s.hours, "hour", String, "hour"));
  show("Day of month", s.dom, s.domSpecial ? domSpecialText(s.domSpecial).replace(/^on /, "") : all(s.dom, "day", String, "day"));
  show("Month", s.months, all(s.months, "month", (n) => MONTH_NAMES[n - 1]));
  const dowName = (n: number) => DAY_NAMES[(n - (s.dialect === "quartz" || s.dialect === "aws" ? 1 : 0) + 7) % 7];
  show("Day of week", s.dow, s.dowSpecial ? (s.dowSpecial.kind === "last" ? `last ${DAY_NAMES[s.dowSpecial.dow]} of the month` : `${ord(s.dowSpecial.n)} ${DAY_NAMES[s.dowSpecial.dow]} of the month`) : all(s.dow, "day", dowName));
  if (s.years) show("Year", s.years, all(s.years, "year", String, "year"));
  for (const r of fieldRows) r[2] = r[2].charAt(0).toUpperCase() + r[2].slice(1);
  const view: CronView = {
    dialect: s.dialect,
    dialectName: DIALECT_NAMES[s.dialect],
    why,
    expanded,
    reading,
    zone,
    fields: fieldRows,
    runs: runs.map((r) => ({ ...r, rel: relative(from, r.epochMs) })),
  };
  const text = [reading, "", ...view.runs.map((r) => `${r.local} ${r.offset}${r.flag ? ` (${r.flag === "gap" ? "in a DST gap" : "in a DST overlap"})` : ""}`)].join("\n");
  return ok(text, { view, notes, warnings });
}

export const ops: Record<string, Op> = {
  explain: { label: "Explain a cron expression", in: "text", out: "view", cost: "live", run: async (i, o) => explain(await asText(i), o) },
};
