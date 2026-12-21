import type { Detector } from "./types";

export const detectors: Detector[] = [
  {
    id: "sse",
    tool: "sse",
    test(s) {
      // At least two events: blocks separated by a blank line, each with a data: line.
      const events = s.split(/(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)/).filter((b) => /^data:/m.test(b)).length;
      if (events < 2) return null;
      const kind = /"content_block_delta"|"message_start"/.test(s)
        ? ", Anthropic stream"
        : /"response\.output_text\.delta"/.test(s)
          ? ", OpenAI Responses stream"
          : /"chat\.completion\.chunk"/.test(s)
            ? ", OpenAI chat stream"
            : "";
      return { summary: `Event stream, ${events} event${events > 1 ? "s" : ""}${kind}`, certain: true };
    },
  },
];
