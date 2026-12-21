import type { Detector } from "./types";
import { parseBlock } from "../ops/cidr";

export const detectors: Detector[] = [
  {
    id: "cidr",
    tool: "cidr",
    test(s) {
      if (s.length > 60 || !/^[0-9a-f:.]+(?:\/\d{1,3})?$/i.test(s) || !/[.:]/.test(s)) return null;
      if (!s.includes(".") && (s.match(/:/g) ?? []).length < 2) return null;
      try {
        const b = parseBlock(s);
        const fam = `IPv${b.v}`;
        if (!s.includes("/")) return { summary: `${fam} address ${s}`, certain: false };
        const size = (1n << BigInt((b.v === 4 ? 32 : 128) - b.prefix)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
        return { summary: `${fam} block ${s}${b.v === 4 ? `, ${size} addresses` : ""}`, certain: true };
      } catch {
        return null;
      }
    },
  },
];
