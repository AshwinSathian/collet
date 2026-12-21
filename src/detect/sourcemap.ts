import type { Detector } from "./types";

const FRAME = /^\s*(?:at\s+(?:.*?\s+\()?\S+:\d+:\d+\)?|[^@\s]*@\S+:\d+:\d+)\s*$/;

export const detectors: Detector[] = [
  {
    id: "sourcemap",
    tool: "sourcemap",
    test(s) {
      if (s[0] === "{") {
        if (!/"version"\s*:\s*3\b/.test(s) || !/"(mappings|sections)"\s*:/.test(s)) return null;
        if (/"sections"\s*:/.test(s) && !/"mappings"/.test(s)) return { summary: "Source map (indexed)", certain: true };
        const list = /"sources"\s*:\s*\[([^\]]*)\]/.exec(s)?.[1];
        const n = list ? (list.match(/"(?:[^"\\]|\\.)*"/g) ?? []).length : 0;
        return { summary: `Source map${n ? `, ${n} source${n > 1 ? "s" : ""}` : ""}`, certain: true };
      }
      let frames = 0;
      for (const line of s.split(/\r?\n/, 500)) if (FRAME.test(line)) frames++;
      return frames >= 2 ? { summary: `Stack trace, ${frames} frames`, certain: true } : null;
    },
  },
];
