import { describe, expect, it } from "vitest";
import { describeSchedule, detectDialect, explain, parseCron, type CronView } from "../../src/ops/cron";
import { detectors } from "../../src/detect/cron";

const at = (iso: string) => Date.parse(iso);
const run = async (expr: string, o: Record<string, string | number> = {}) => {
  const r = await explain(expr, { zone: "UTC", now: at("2026-03-01T00:00:00Z"), ...o });
  if (!r.ok) throw new Error(r.error.message);
  return { view: r.view as CronView, notes: r.notes ?? [], warnings: r.warnings ?? [] };
};
const locals = async (expr: string, o: Record<string, string | number> = {}) => (await run(expr, o)).view.runs.map((r) => r.local);
const err = async (expr: string, o = {}) => {
  const r = await explain(expr, { zone: "UTC", ...o });
  return r.ok ? "" : r.error.message;
};
const read = (expr: string, d = "auto") => describeSchedule(parseCron(expr, d).s);

describe("cron reading", () => {
  it("reads common expressions", () => {
    expect(read("*/15 9-17 * * 1-5")).toBe("Every 15th minute, between 09:00 and 17:59, on Monday through Friday");
    expect(read("0 0 * * *")).toBe("At 00:00");
    expect(read("* * * * *")).toBe("Every minute");
    expect(read("30 4 1,15 * *")).toBe("At 04:30, on days-of-month 1 and 15");
    expect(read("0 22 * * 1-5")).toBe("At 22:00, on Monday through Friday");
    expect(read("0 9 1 * 1")).toBe("At 09:00, on day-of-month 1, or on Monday");
    expect(read("0 0 1 JAN,JUL *")).toBe("At 00:00, on day-of-month 1, in January and July");
    expect(read("5 */2 * * *")).toBe("At minute 5, past every 2nd hour");
    expect(read("*/5 * * * * *")).toBe("Every 5th second");
    expect(read("0 0 12 ? * 2#1")).toBe("At 12:00, on the first Monday of the month");
    expect(read("0 0 0 L * ?")).toBe("At 00:00, on the last day of the month");
    expect(read("0 0 0 LW * ?")).toBe("At 00:00, on the last weekday of the month");
    expect(read("0 0 0 ? * 6L")).toBe("At 00:00, on the last Friday of the month");
  });
  it("detects the dialect and says why", () => {
    expect(detectDialect(["*", "*", "*", "*", "*"], false).dialect).toBe("unix");
    expect(detectDialect("0 12 * * ? *".split(" "), false).dialect).toBe("aws");
    expect(detectDialect("0 0 12 ? * MON".split(" "), false).dialect).toBe("quartz");
    expect(detectDialect("*/5 * * * * *".split(" "), false).dialect).toBe("seconds");
    expect(detectDialect("0 0 12 * * ? 2027".split(" "), false).dialect).toBe("quartz");
  });
  it("expands macros", async () => {
    const { view } = await run("@daily");
    expect(view.expanded).toBe("0 0 * * *");
    expect(await err("@reboot")).toContain("no schedule");
  });
});

describe("cron next runs", () => {
  it("lists the next 10 weekday runs in order", async () => {
    const r = await locals("*/15 9-17 * * 1-5");
    expect(r).toHaveLength(10);
    expect(r[0]).toBe("Mon 2026-03-02 09:00");
    expect(r[9]).toBe("Mon 2026-03-02 11:15");
  });
  it("applies the Vixie OR rule and the * AND rule", async () => {
    expect(await locals("0 9 13 * 5", { now: at("2026-03-01T00:00:00Z") }).then((x) => x.slice(0, 3))).toEqual(["Fri 2026-03-06 09:00", "Fri 2026-03-13 09:00", "Fri 2026-03-20 09:00"]);
    // */2 in day-of-month starts with *, so both fields must match: odd days that are Fridays.
    expect((await locals("0 9 */2 * 5"))[0]).toBe("Fri 2026-03-13 09:00");
  });
  it("Quartz: L, W, # and years", async () => {
    expect((await locals("0 0 0 L * ?")).slice(0, 3)).toEqual(["Tue 2026-03-31 00:00", "Thu 2026-04-30 00:00", "Sun 2026-05-31 00:00"]);
    expect((await locals("0 0 0 LW * ?")).slice(0, 2)).toEqual(["Tue 2026-03-31 00:00", "Thu 2026-04-30 00:00"]);
    // 15 Mar 2026 is a Sunday, so 15W is Monday the 16th; 15 Aug 2026 is a Saturday, so Friday the 14th.
    expect((await locals("0 0 0 15W * ?"))[0]).toBe("Mon 2026-03-16 00:00");
    expect((await locals("0 0 0 15W * ?"))[5]).toBe("Fri 2026-08-14 00:00");
    // 1W on a Saturday moves forward to Monday the 3rd, not back into the previous month (1 Aug 2026 is a Saturday).
    expect((await locals("0 0 0 1W * ?"))[5]).toBe("Mon 2026-08-03 00:00");
    expect((await locals("0 0 12 ? * 2#1")).slice(0, 2)).toEqual(["Mon 2026-03-02 12:00", "Mon 2026-04-06 12:00"]);
    expect((await locals("0 0 0 ? * 6L"))[0]).toBe("Fri 2026-03-27 00:00");
    expect(await locals("0 0 0 1 1 ? 2027-2028")).toEqual(["Fri 2027-01-01 00:00", "Sat 2028-01-01 00:00"]);
  });
  it("AWS: runs in UTC whatever zone is set", async () => {
    const { view, warnings } = await run("cron(0 18 ? * FRI *)", { zone: "Asia/Tokyo" });
    expect(view.zone).toBe("UTC");
    expect(view.runs[0].local).toBe("Fri 2026-03-06 18:00");
    expect(warnings[0]).toContain("run in UTC");
  });
  it("finds a leap day and reports a date that never comes", async () => {
    expect((await locals("0 0 29 2 *"))[0]).toBe("Tue 2028-02-29 00:00");
    const { view, warnings } = await run("0 0 30 2 *");
    expect(view.runs).toEqual([]);
    expect(warnings.join()).toContain("never runs");
  });
  it("marks the America/New_York gap on 2026-03-08 and overlap on 2026-11-01", async () => {
    const gap = await run("30 2 * * *", { zone: "America/New_York", now: at("2026-03-07T12:00:00Z") });
    expect(gap.view.runs[0]).toMatchObject({ local: "Sun 2026-03-08 03:30", offset: "-04:00", flag: "gap" });
    expect(gap.view.runs[1]).toMatchObject({ local: "Mon 2026-03-09 02:30", flag: undefined });
    expect(gap.warnings.join()).toContain("Schedulers differ");
    const overlap = await run("30 1 * * *", { zone: "America/New_York", now: at("2026-10-31T12:00:00Z") });
    expect(overlap.view.runs[0]).toMatchObject({ local: "Sun 2026-11-01 01:30", offset: "-04:00", flag: "overlap", utc: "2026-11-01 05:30 UTC" });
  });
  it("marks the Europe/London gap on 2026-03-29", async () => {
    const r = await run("30 1 * * *", { zone: "Europe/London", now: at("2026-03-28T12:00:00Z") });
    expect(r.view.runs[0]).toMatchObject({ local: "Sun 2026-03-29 02:30", offset: "+01:00", flag: "gap" });
  });
  it("does not list one instant twice when a gap folds runs together", async () => {
    const r = await run("*/30 * * * *", { zone: "America/New_York", now: at("2026-03-08T06:00:00Z") });
    const utc = r.view.runs.map((x) => x.utc);
    expect(new Set(utc).size).toBe(utc.length);
  });
});

describe("cron speed", () => {
  it("every second, late in the day, stays fast", async () => {
    const t = Date.now();
    const r = await locals("* * * * * *", { now: at("2026-03-01T23:59:58Z") });
    expect(r[0]).toBe("Sun 2026-03-01 23:59:59");
    expect(r[1]).toBe("Mon 2026-03-02 00:00:00");
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe("cron errors", () => {
  it("says what is wrong and where", async () => {
    expect(await err("")).toContain("Type a cron expression");
    expect(await err("1 2 3")).toBe("Cron has 5, 6 or 7 fields; this has 3");
    expect(await err("60 * * * *")).toBe("60 is out of range for minute (0 to 59)");
    expect(await err("* 17-9 * * *")).toContain("runs backwards");
    expect(await err("*/0 * * * *")).toContain("not a step");
    expect(await err("0 0 L * *")).toContain("Quartz and AWS extension");
    expect(await err("0 0 12 * * MON *")).toContain("exactly one of day-of-month and day-of-week");
    expect(await err("0 0 * * FOO")).toContain("“FOO” is not a number or a name");
    expect(await err("rate(5 minutes)")).toContain("rate expression");
    expect(await err("0 0 * * *", { zone: "Mars/Base" })).toContain("not a time zone");
    expect(await err("* * * * *", { dialect: "quartz" })).toContain("Quartz expressions have 6 or 7 fields");
  });
});

describe("cron detector", () => {
  const d = (s: string) => detectors[0].test(s);
  it("is certain for valid expressions with * / or ,", () => {
    expect(d("*/5 * * * 1-5")).toMatchObject({ certain: true, summary: "Cron: Every 5th minute, on Monday through Friday" });
    expect(d("cron(0 12 * * ? *)")).toMatchObject({ certain: true });
    expect(d("1 2 3 4 5")).toBeNull();
    expect(d("the quick brown fox jumps")).toBeNull();
    expect(d("* * *")).toBeNull();
    expect(d("99 * * * *")).toBeNull();
  });
});
