import type { Op, Result } from "../core/types";
import { asText, ok } from "../core/types";
import { redact, scan } from "../detect/secrets";

const MISS = "The rules are short and will miss things: a clean result does not mean the text holds no secrets.";

/** First and last characters only, so the list itself does not repeat the secret. */
function peek(s: string) {
  const flat = s.replace(/\s+/g, " ");
  return flat.length <= 12 ? `${flat.slice(0, 2)}…` : `${flat.slice(0, 4)}…${flat.slice(-2)}`;
}

function lineStarts(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return starts;
}

function position(starts: number[], at: number) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= at) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: at - starts[lo] + 1 };
}

function list(text: string): Result {
  if (!text.trim()) return ok("", { notes: ["Paste a log, .env file or config into the input."] });
  const found = scan(text);
  if (!found.length) return ok(`Nothing matched Collet's rules.\n\n${MISS}`, { stats: [["Findings", "0"]] });
  const starts = lineStarts(text);
  const rows = found.map((f) => {
    const { line, column } = position(starts, f.start);
    return [`${line}:${column}`, f.label, peek(text.slice(f.start, f.end))];
  });
  const w0 = Math.max(...rows.map((r) => r[0].length), 8) + 2;
  const w1 = Math.max(...rows.map((r) => r[1].length)) + 2;
  const out = [`${"Line:col".padEnd(w0)}${"What".padEnd(w1)}Starts with`, ...rows.map(([a, b, c]) => a.padEnd(w0) + b.padEnd(w1) + c)].join("\n");
  const kinds = new Set(found.map((f) => f.label)).size;
  return ok(`${out}\n\n${MISS}`, {
    stats: [["Findings", String(found.length)], ["Kinds", String(kinds)]],
    warnings: ["Rotate any real credential that was pasted somewhere it should not have been. Removing it from the text does not revoke it."],
  });
}

function redacted(text: string): Result {
  const found = scan(text);
  return ok(redact(text, found), {
    stats: [["Replaced", String(found.length)]],
    notes: [found.length ? `Each finding is replaced with a [REDACTED …] marker. ${MISS} Read the result before sharing it.` : `Nothing matched, so the text is unchanged. ${MISS}`],
    filename: "redacted.txt",
  });
}

export const ops: Record<string, Op> = {
  scan: { label: "Find secrets", in: "text", out: "text", cost: "live", run: async (i) => list(await asText(i)) },
  redact: { label: "Redact secrets", in: "text", out: "text", cost: "live", run: async (i) => redacted(await asText(i)) },
};
