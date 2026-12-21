import { parse } from "../core/jsonast";
import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "json",
    tool: "json",
    test(s) {
      if (s[0] !== "{" && s[0] !== "[") return null;
      let root;
      try {
        root = parse(s).root;
      } catch {
        return null;
      }
      if (root.t === "o") return { summary: `JSON object with ${root.k.length} key${root.k.length === 1 ? "" : "s"}`, certain: true };
      if (root.t === "a") return { summary: `JSON array of ${root.v.length} item${root.v.length === 1 ? "" : "s"}`, certain: true };
      return null;
    },
  },
];
