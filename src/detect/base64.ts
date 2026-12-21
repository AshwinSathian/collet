import { fromBase64 } from "../core/bytes";
import { bytesLabel } from "../core/types";
import { sniff, textOf } from "../ops/base64";
import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "base64",
    tool: "base64",
    mode: "decode",
    test(s) {
      const body = s.replace(/^data:[^,;]*(?:;[^,;=]+=[^,;]*)*;base64,/i, "");
      const clean = body.replace(/\s/g, "");
      if (clean.length <= 16 || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean) || clean.length % 4 === 1) return null;
      // Hex, plain words and identifiers are valid Base64 too; require a mix that random encoders produce.
      if (/^[0-9a-fA-F]+$/.test(clean) || !/[0-9+/]/.test(clean) || !/[a-z]/.test(clean) || !/[A-Z]/.test(clean)) return null;
      let b: Uint8Array;
      try {
        // The paste is at most 64 KB, so decoding all of it stays cheap.
        b = fromBase64(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0)));
      } catch {
        return null;
      }
      const kind = sniff(b);
      if (kind) return kind.ext === "gz" || kind.ext === "zst" ? null : { summary: `Base64 of a ${kind.name}`, certain: true };
      const text = textOf(b);
      if (text === null) return null;
      const t = text.trim();
      if (/^[[{]/.test(t)) {
        try {
          JSON.parse(t);
          return { summary: `Base64 of JSON, ${bytesLabel(b.length)}`, certain: true };
        } catch {
          // fall through: text that starts like JSON
        }
      }
      return { summary: `Base64 of ${bytesLabel(b.length)} of text`, certain: false };
    },
  },
];
