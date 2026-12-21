import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "har",
    tool: "har",
    test(s) {
      if (!/^\{\s*"log"\s*:\s*\{/.test(s) || !/"entries"\s*:\s*\[/.test(s)) return null;
      const v = /"version"\s*:\s*"([^"]{1,10})"/.exec(s);
      if (!v) return null;
      const creator = /"creator"\s*:\s*\{\s*"name"\s*:\s*"([^"]{1,40})"/.exec(s)?.[1];
      const n = (s.match(/"request"\s*:\s*\{/g) ?? []).length;
      const count = n ? `, ${s.length >= 65_000 ? "at least " : ""}${n} request${n > 1 ? "s" : ""}` : "";
      return { summary: `HAR ${v[1]}${creator ? ` from ${creator}` : ""}${count}`, certain: true };
    },
  },
];
