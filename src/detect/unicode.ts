import { hiddenSummary } from "../ops/unicode";
import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "unicode",
    tool: "unicode",
    test(s) {
      const summary = hiddenSummary(s);
      return summary ? { summary, certain: false } : null;
    },
  },
];
