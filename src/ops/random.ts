import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { toBase64, toHex } from "../core/bytes";

// Everything comes from crypto.getRandomValues. Characters are drawn by rejection sampling, so every
// character of the alphabet is equally likely (no modulo bias).

const SETS = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  // Quotes, backslash, backtick and space are left out: they break shell and JSON strings.
  symbols: "!#$%&()*+,-./:;<=>?@[]^_{|}~",
};
const LOOKALIKE = /[Il1O0o|]/g;
const MAX_COUNT = 1000;
const MAX_LENGTH = 4096;

/** Uniform integers in [0, n), from a 32-bit source with rejection of the biased top range. */
export function uniform(n: number, count: number): Uint32Array {
  const out = new Uint32Array(count);
  const limit = 2 ** 32 - (2 ** 32 % n);
  const buf = new Uint32Array(Math.min(16384, count + 16));
  let filled = 0;
  while (filled < count) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && filled < count; i++) if (buf[i] < limit) out[filled++] = buf[i] % n;
  }
  return out;
}

const clamp = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.floor(n))) : d;
};

function strength(bits: number) {
  if (bits < 64) return "weak: guessable offline";
  if (bits < 80) return "fair for an online login";
  if (bits < 128) return "strong";
  return "very strong";
}

async function password(input: string, o: Opts): Promise<Result> {
  let alphabet: string;
  const notes: string[] = [];
  const custom = [...new Set(Array.from(input.replace(/[\r\n\t]/g, "")))];
  if (custom.length) {
    alphabet = custom.join("");
    notes.push(`Drawing from the ${custom.length} distinct characters typed in the input.`);
  } else {
    alphabet = (Object.keys(SETS) as (keyof typeof SETS)[]).filter((k) => o[k] !== false).map((k) => SETS[k]).join("");
    if (o.lookalike) alphabet = alphabet.replace(LOOKALIKE, "");
  }
  const chars = Array.from(alphabet);
  if (chars.length < 2) return fail("Choose at least one character set, or type two or more characters on the left to use as the alphabet.");
  const length = clamp(o.length, 1, MAX_LENGTH, 20);
  const count = clamp(o.count, 1, MAX_COUNT, 5);
  const idx = uniform(chars.length, length * count);
  const lines: string[] = [];
  for (let c = 0; c < count; c++) {
    let s = "";
    for (let i = 0; i < length; i++) s += chars[idx[c * length + i]];
    lines.push(s);
  }
  const bits = length * Math.log2(chars.length);
  return ok(lines.join("\n"), {
    stats: [["Entropy", `${bits.toFixed(1)} bits each (${strength(bits)})`], ["Alphabet", `${chars.length} characters`]],
    notes,
    filename: "passwords.txt",
  });
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32(b: Uint8Array) {
  let out = "";
  let bits = 0;
  let v = 0;
  for (const x of b) {
    v = (v << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(v >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += BASE32[(v << (5 - bits)) & 31];
  return out;
}

function token(o: Opts): Result {
  const bytes = clamp(o.bytes, 1, MAX_LENGTH, 32);
  const count = clamp(o.count, 1, MAX_COUNT, 5);
  const enc = String(o.encoding ?? "hex");
  const lines: string[] = [];
  for (let c = 0; c < count; c++) {
    const b = crypto.getRandomValues(new Uint8Array(bytes));
    lines.push(enc === "base64url" ? toBase64(b, true) : enc === "base64" ? toBase64(b) : enc === "base32" ? base32(b) : toHex(b));
  }
  const bits = bytes * 8;
  return ok(lines.join("\n"), { stats: [["Entropy", `${bits} bits each (${strength(bits)})`], ["Each", `${bytes} bytes, ${lines[0].length} characters`]], filename: "tokens.txt" });
}

export const ops: Record<string, Op> = {
  password: { label: "Random passwords", in: "text", out: "text", cost: "live", run: async (i, o) => password(await asText(i), o) },
  token: { label: "Random tokens and bytes", in: "none", out: "text", cost: "live", run: (_i, o) => token(o) },
};
