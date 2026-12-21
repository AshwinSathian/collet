import type { Detector } from "./types";
import { decodeUlid, parseUuid } from "../ops/uuid";

const NAMES: Record<number, string> = { 1: "time-based", 3: "MD5 name-based", 4: "random", 5: "SHA-1 name-based", 6: "reordered time", 8: "custom" };
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const Y2000 = Date.UTC(2000, 0, 1);
const Y2100 = Date.UTC(2100, 0, 1);

export const detectors: Detector[] = [
  {
    id: "uuid",
    tool: "uuid",
    mode: "inspect",
    test(s) {
      if (!/^[{]?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[}]?$/i.test(s)) return null;
      const b = parseUuid(s)!;
      const ver = b[6] >> 4;
      if (b[8] >> 6 !== 2 || ver < 1 || ver > 8) return null;
      if (ver === 7) {
        const ms = b.slice(0, 6).reduce((v, x) => v * 256 + x, 0);
        return { summary: `UUID v7, ${day(ms)}`, certain: true };
      }
      return { summary: `UUID v${ver} (${NAMES[ver] ?? "DCE"})`, certain: true };
    },
  },
  {
    id: "ulid",
    tool: "uuid",
    mode: "inspect",
    test(s) {
      if (s.length !== 26) return null;
      const u = decodeUlid(s);
      if (!u) return null;
      const plausible = u.ms >= Y2000 && u.ms < Y2100;
      return { summary: `ULID, ${plausible ? day(u.ms) : "time outside 2000–2100"}`, certain: plausible && /^[0-9A-Z]+$/.test(s) };
    },
  },
];
