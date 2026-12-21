import type { Detector } from "./types";
import { describeSchedule, parseCron } from "../ops/cron";

// A cron field: *, ?, numbers, names, ranges, steps, lists, and Quartz's L, W and #.
const FIELD = /^(?:\*|\?|[0-9A-Za-z#-]+)(?:\/\d+)?(?:,(?:\*|[0-9A-Za-z#-]+)(?:\/\d+)?)*$/;

export const detectors: Detector[] = [
  {
    id: "cron",
    tool: "cron",
    test(s) {
      const text = s.replace(/^cron\((.*)\)$/i, "$1").trim();
      if (text.length > 120 || text.includes("\n")) return null;
      const f = text.split(/\s+/);
      if (f.length < 5 || f.length > 7 || !f.every((x) => FIELD.test(x))) return null;
      if (!f.some((x) => /[*/,]/.test(x))) return null;
      try {
        const { s: sched } = parseCron(s);
        return { summary: `Cron: ${describeSchedule(sched)}`, certain: true };
      } catch {
        return null;
      }
    },
  },
];
