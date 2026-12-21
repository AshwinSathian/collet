import type { Detector, Match } from "./types";
import { scan } from "./secrets";

const modules = import.meta.glob<{ detectors: Detector[] }>("./*.ts", { eager: true });
export const DETECTORS: Detector[] = Object.entries(modules)
  .filter(([k]) => !/\/(index|types|secrets)\.ts$/.test(k))
  .flatMap(([, m]) => m.detectors ?? []);

export interface Found extends Match {
  id: string;
  tool: string;
  mode?: string;
}

export interface Detection {
  matches: Found[];
  /** Secrets found in the input. When present, nothing runs automatically. */
  secrets: ReturnType<typeof scan>;
}

export const SAMPLE_LIMIT = 65_536;

export function detect(input: string): Detection {
  const s = input.slice(0, SAMPLE_LIMIT).trim();
  if (!s) return { matches: [], secrets: [] };
  const matches: Found[] = [];
  for (const d of DETECTORS) {
    let m: Match | null = null;
    try {
      m = d.test(s);
    } catch {
      m = null;
    }
    if (m) matches.push({ ...m, id: d.id, tool: d.tool, mode: d.mode });
  }
  matches.sort((a, b) => Number(b.certain) - Number(a.certain));
  const seen = new Set<string>();
  const unique = matches.filter((m) => !seen.has(m.tool) && seen.add(m.tool));
  return { matches: unique, secrets: scan(s) };
}
