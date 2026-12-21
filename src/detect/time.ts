import type { Detector } from "./types";

const LOW = Date.UTC(1990, 0, 1);
const HIGH = Date.UTC(2100, 0, 1);

export const detectors: Detector[] = [
  {
    id: "unix-time",
    tool: "time",
    test(s) {
      if (!/^\d{10}$|^\d{13}$/.test(s)) return null;
      const ms = s.length === 10 ? Number(s) * 1000 : Number(s);
      if (ms < LOW || ms >= HIGH) return null;
      const d = new Date(ms).toISOString().replace("T", " ").slice(0, 16);
      return { summary: `Unix time in ${s.length === 10 ? "seconds" : "milliseconds"}, ${d} UTC`, certain: false };
    },
  },
];
