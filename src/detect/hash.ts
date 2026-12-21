import type { Detector } from "./types";

const NAMES: Record<number, string> = { 32: "an MD5", 40: "a SHA-1", 64: "a SHA-256", 96: "a SHA-384", 128: "a SHA-512" };

export const detectors: Detector[] = [
  {
    id: "hex-digest",
    tool: "hash",
    test(s) {
      // Hex of these lengths is often a digest, but could be an ID or a key: never certain.
      const name = NAMES[s.length];
      if (!name || !/^[0-9a-fA-F]+$/.test(s) || /^\d+$/.test(s)) return null;
      return { summary: `Looks like ${name} digest`, certain: false };
    },
  },
];
