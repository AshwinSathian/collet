import type { Detector } from "./types";

type Jwk = { kty?: unknown; crv?: unknown; d?: unknown; k?: unknown };
const isJwk = (v: unknown): v is Jwk => !!v && typeof v === "object" && typeof (v as Jwk).kty === "string";
const isPrivate = (k: Jwk) => k.d !== undefined || k.k !== undefined;
const describe = (k: Jwk) => `${k.kty}${typeof k.crv === "string" ? ` ${k.crv}` : ""} ${isPrivate(k) ? "private" : "public"} key`;

export const detectors: Detector[] = [
  {
    id: "jwk",
    tool: "jwk",
    mode: "convert",
    test(s) {
      if (s[0] !== "{" || !/"(kty|keys)"/.test(s)) return null;
      let v: unknown;
      try {
        v = JSON.parse(s);
      } catch {
        return null;
      }
      // Private and symmetric keys are secrets: offer the tool, never run it unasked.
      if (isJwk(v)) return { summary: `JWK, ${describe(v)}`, certain: !isPrivate(v) };
      const keys = (v as { keys?: unknown }).keys;
      if (!Array.isArray(keys) || keys.length === 0 || !keys.every(isJwk)) return null;
      const priv = keys.some(isPrivate);
      return { summary: `JWK set with ${keys.length} key${keys.length > 1 ? "s" : ""}${priv ? ", including private keys" : ""}`, certain: !priv };
    },
  },
];
