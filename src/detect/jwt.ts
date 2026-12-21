import type { Detector } from "./types";
import { fromBase64, fromUtf8 } from "../core/bytes";

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_557_600],
  ["month", 2_629_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
  ["second", 1],
];

/** "in 3 hours", "3 days ago": the largest whole unit, rounded down. */
export function relTime(seconds: number): string {
  const abs = Math.abs(seconds);
  const [unit, size] = UNITS.find(([, s]) => abs >= s) ?? UNITS[UNITS.length - 1];
  const n = Math.floor(abs / size) * Math.sign(seconds);
  return new Intl.RelativeTimeFormat("en", { numeric: "always" }).format(n, unit);
}

/** "expires in 3 hours" or "expired 3 days ago". */
export const expiry = (exp: number, now = Date.now() / 1000) => (exp > now ? `expires ${relTime(exp - now)}` : `expired ${relTime(exp - now)}`);

const B64URL = /^[A-Za-z0-9_-]+$/;

/** Splits a compact JWS and decodes its header and payload. Null when the shape is wrong. */
export function splitJwt(s: string): { header: Record<string, unknown>; payload: unknown; payloadText: string; parts: string[] } | null {
  const parts = s.trim().split(".");
  if (parts.length !== 3 || !B64URL.test(parts[0]) || !B64URL.test(parts[1]) || (parts[2] && !B64URL.test(parts[2]))) return null;
  try {
    const header = JSON.parse(fromUtf8(fromBase64(parts[0]), true));
    if (!header || typeof header !== "object" || Array.isArray(header)) return null;
    const payloadText = fromUtf8(fromBase64(parts[1]), true);
    let payload: unknown = payloadText;
    try {
      payload = JSON.parse(payloadText);
    } catch {
      // a JWS payload need not be JSON
    }
    return { header, payload, payloadText, parts };
  } catch {
    return null;
  }
}

export const detectors: Detector[] = [
  {
    id: "jwt",
    tool: "jwt",
    mode: "decode",
    test(s) {
      if (!s.startsWith("eyJ") || s.length > 16_384 || /\s/.test(s)) return null;
      const t = splitJwt(s);
      if (!t || typeof t.header.alg !== "string") return null;
      const bits = [`JWT, ${t.header.alg}`];
      const exp = (t.payload as { exp?: unknown } | null)?.exp;
      if (typeof exp === "number") bits.push(expiry(exp));
      return { summary: bits.join(", "), certain: true };
    },
  },
];
