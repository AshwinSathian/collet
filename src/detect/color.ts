import type { Detector } from "./types";
import { forms, parseColour } from "../ops/color";

const FN = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)$/i;
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export const detectors: Detector[] = [
  {
    id: "color",
    tool: "color",
    test(s) {
      if (s.length > 120 || !(FN.test(s) || HEX.test(s))) return null;
      try {
        const hex = forms(parseColour(s)).lines[0][1];
        return { summary: FN.test(s) ? `CSS colour, ${hex}` : `Hex colour ${hex}`, certain: FN.test(s) };
      } catch {
        return null;
      }
    },
  },
];
