import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "url",
    tool: "url",
    mode: "parse",
    test(s) {
      if (!/^https?:\/\/\S+$/i.test(s) || !URL.canParse(s)) return null;
      const u = new URL(s);
      if (!u.hostname) return null;
      const n = [...u.searchParams].length;
      return { summary: `URL on ${u.hostname}${n ? `, ${n} query parameter${n > 1 ? "s" : ""}` : ""}`, certain: true };
    },
  },
];
