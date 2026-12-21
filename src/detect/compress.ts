import { fromBase64 } from "../core/bytes";
import { bytesLabel } from "../core/types";
import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "compress",
    tool: "compress",
    mode: "decompress",
    test(s) {
      const clean = s.replace(/\s/g, "");
      // "H4sI" is how 1F 8B 08 (gzip, deflate) starts in Base64.
      if (!clean.startsWith("H4sI") || clean.length < 24 || !/^[A-Za-z0-9+/_-]+=*$/.test(clean)) return null;
      try {
        fromBase64(clean.slice(0, 16));
      } catch {
        return null;
      }
      return { summary: `gzip data in Base64, about ${bytesLabel(Math.floor((clean.length * 3) / 4))}`, certain: true };
    },
  },
];
