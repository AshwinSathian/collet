import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";

// Integers in any base with BigInt, two's complement, and the exact value of IEEE 754 floats.

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

export function parseBig(s: string, base: number): bigint | { at: number; msg: string } {
  let v = 0n;
  const b = BigInt(base);
  let any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i].toLowerCase();
    if (c === "_") continue;
    const d = DIGITS.indexOf(c);
    if (d < 0 || d >= base) return { at: i, msg: `“${s[i]}” is not a base-${base} digit` };
    v = v * b + BigInt(d);
    any = true;
  }
  return any ? v : { at: 0, msg: "No digits" };
}

const group = (s: string, n: number, sep = "_") => s.replace(new RegExp(`\\B(?=(.{${n}})+$)`, "g"), sep);

/** Exact decimal expansion of a finite double. Every double is m × 2^e, so the expansion terminates. */
export function exactDecimal(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x);
  const bits = dv.getBigUint64(0);
  const neg = bits >> 63n === 1n;
  const exp = Number((bits >> 52n) & 0x7ffn);
  const frac = bits & ((1n << 52n) - 1n);
  const m = exp === 0 ? frac : frac | (1n << 52n);
  const e = exp === 0 ? -1074 : exp - 1075;
  let s: string;
  if (m === 0n) s = "0";
  else if (e >= 0) s = (m << BigInt(e)).toString();
  else {
    const k = -e;
    const digits = (m * 5n ** BigInt(k)).toString().padStart(k + 1, "0");
    const int = digits.slice(0, -k);
    const fr = digits.slice(-k).replace(/0+$/, "");
    s = fr ? `${int}.${fr}` : int;
  }
  return (neg ? "-" : "") + s;
}

interface FloatParts {
  hex: string;
  sign: string;
  exponent: string;
  mantissa: string;
  expValue: number;
  kind: string;
}

function floatParts(x: number, single: boolean): FloatParts {
  const dv = new DataView(new ArrayBuffer(8));
  const [eb, mb, bias] = single ? [8, 23, 127] : [11, 52, 1023];
  let bits: bigint;
  if (single) {
    dv.setFloat32(0, x);
    bits = BigInt(dv.getUint32(0));
  } else {
    dv.setFloat64(0, x);
    bits = dv.getBigUint64(0);
  }
  const bin = bits.toString(2).padStart(1 + eb + mb, "0");
  const expRaw = Number.parseInt(bin.slice(1, 1 + eb), 2);
  const allOnes = expRaw === (1 << eb) - 1;
  const fracZero = !bin.slice(1 + eb).includes("1");
  const kind = allOnes ? (fracZero ? "infinity" : "NaN") : expRaw === 0 ? (fracZero ? "zero" : "subnormal") : "normal";
  return {
    hex: "0x" + bits.toString(16).padStart((1 + eb + mb) / 4, "0"),
    sign: bin[0],
    exponent: bin.slice(1, 1 + eb),
    mantissa: bin.slice(1 + eb),
    expValue: kind === "subnormal" ? 1 - bias : expRaw - bias,
    kind,
  };
}

function floatBlock(x: number, single: boolean, typed?: string): string[] {
  const v = single ? Math.fround(x) : x;
  const p = floatParts(v, single);
  const name = single ? "float32 (single)" : "float64 (double, JavaScript number)";
  const lines = [name];
  lines.push(`  Bits       ${p.sign} ${p.exponent} ${p.mantissa}`);
  lines.push(`  Hex        ${p.hex}`);
  lines.push(`  Sign       ${p.sign} (${p.sign === "1" ? "negative" : "positive"})`);
  if (p.kind === "normal" || p.kind === "subnormal") {
    const bias = single ? 127 : 1023;
    lines.push(`  Exponent   ${p.exponent} = ${p.kind === "subnormal" ? `0, subnormal, so 2^${p.expValue}` : `${p.expValue + bias} − ${bias} = ${p.expValue}`}`);
    lines.push(`  Mantissa   ${p.kind === "subnormal" ? "0." : "1."}${p.mantissa.replace(/0+$/, "") || "0"} (binary)`);
    const exact = exactDecimal(v);
    lines.push(`  Stored     ${exact}`);
    if (typed !== undefined && /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(typed)) {
      const diff = compareDecimal(exact, typed);
      lines.push(`  Versus     ${diff}`);
    }
  } else {
    lines.push(`  Exponent   ${p.exponent} (${p.kind === "zero" ? "all zeros" : "all ones"})`);
    lines.push(`  Value      ${p.kind === "zero" ? (p.sign === "1" ? "-0" : "0") : p.kind === "infinity" ? (p.sign === "1" ? "-Infinity" : "Infinity") : "NaN"}`);
  }
  return lines;
}

/** Decimal string to a scaled BigInt: value = n / 10^scale. */
function scaled(s: string): { n: bigint; scale: number } {
  const m = /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(s.trim())!;
  const digits = (m[2] ?? "") + (m[3] ?? "");
  const pos = (m[2] ?? "").length + Number(m[4] ?? 0);
  let int: string;
  let fr: string;
  if (pos <= 0) [int, fr] = ["0", "0".repeat(-pos) + digits];
  else if (pos >= digits.length) [int, fr] = [digits + "0".repeat(pos - digits.length), ""];
  else [int, fr] = [digits.slice(0, pos), digits.slice(pos)];
  const n = BigInt((m[1] === "-" ? "-" : "") + (int + fr).replace(/^0+(?=\d)/, ""));
  return { n, scale: fr.length };
}

function compareDecimal(stored: string, typed: string): string {
  const a = scaled(stored);
  const b = scaled(typed);
  const scale = Math.max(a.scale, b.scale);
  const an = a.n * 10n ** BigInt(scale - a.scale);
  const bn = b.n * 10n ** BigInt(scale - b.scale);
  if (an === bn) return `exactly ${typed}, no rounding`;
  const d = an - bn;
  const abs = d < 0n ? -d : d;
  const digits = abs.toString();
  const mag = digits.length - scale - 1;
  const approx = `${digits[0]}${digits.length > 1 ? "." + digits.slice(1, 3) : ""}e${mag}`;
  return `${d > 0n ? "above" : "below"} ${typed} by about ${approx}`;
}

const FLOAT = /^[+-]?(\d[\d_]*\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const SPECIAL = /^[+-]?(nan|inf|infinity)$/i;

function toNumber(s: string): number {
  const t = s.replace(/_/g, "");
  if (SPECIAL.test(t)) return /nan/i.test(t) ? NaN : t.startsWith("-") ? -Infinity : Infinity;
  return Number(t);
}

function arith(s: string): Result | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([+\-*/])\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*$/i.exec(s);
  if (!m) return null;
  const [, as, opc, bs] = m;
  const a = Number(as);
  const b = Number(bs);
  const r = opc === "+" ? a + b : opc === "-" ? a - b : opc === "*" ? a * b : a / b;
  const what = { "+": "sum", "-": "difference", "*": "product", "/": "quotient" }[opc]!;
  const lines = [`${as} ${opc} ${bs} = ${r} in float64`, ""];
  lines.push(`Stored value of ${as}`, `  ${exactDecimal(a)}`);
  lines.push(`Stored value of ${bs}`, `  ${exactDecimal(b)}`);
  lines.push(`Their ${what}, rounded to a double`, `  ${exactDecimal(r)}`);
  const notes: string[] = [];
  if (opc !== "/") {
    const A = scaled(as);
    const B = scaled(bs);
    const sc = Math.max(A.scale, B.scale);
    const an = A.n * 10n ** BigInt(sc - A.scale);
    const bn = B.n * 10n ** BigInt(sc - B.scale);
    const exactN = opc === "+" ? an + bn : opc === "-" ? an - bn : A.n * B.n;
    const exactScale = opc === "*" ? A.scale + B.scale : sc;
    const neg = exactN < 0n;
    const digits = (neg ? -exactN : exactN).toString().padStart(exactScale + 1, "0");
    const exactText = (neg ? "-" : "") + (exactScale ? `${digits.slice(0, -exactScale)}.${digits.slice(-exactScale)}`.replace(/\.?0+$/, "") : digits);
    const nearest = Number(exactText);
    lines.push(`The double nearest to ${exactText}, the exact decimal answer`, `  ${exactDecimal(nearest)}`, "");
    if (nearest === r) lines.push(`The float64 result is that double, so ${r} === ${exactText} is true.`);
    else {
      lines.push(`The float64 result is a different double, so ${r} === ${exactText} is false.`);
      lines.push(`Each operand was rounded to the nearest double when it was read, the ${what} of the rounded values was rounded again, and the errors did not cancel.`);
      notes.push(`${as} ${opc} ${bs} is not exactly ${exactText} in floating point. Compare with a tolerance, or use integers (cents, not dollars) or a decimal type.`);
    }
  }
  return ok(lines.join("\n"), { notes });
}

export function inspect(raw: string, o: Opts): Result {
  const s = raw.trim();
  if (!s) return fail("Type a number: 255, 0xff, 0b1010, -42, 0.1, 1e-7, or a sum such as 0.1 + 0.2");
  const sum = arith(s);
  if (sum) return sum;

  const from = String(o.from ?? "auto");
  const to = Math.min(36, Math.max(2, Number(o.to) || 36));
  let neg = false;
  let body = s;
  if (/^[+-]/.test(body)) {
    neg = body[0] === "-";
    body = body.slice(1);
  }
  let base = 10;
  if (from === "auto") {
    const pre = /^0([xbo])/i.exec(body);
    if (pre) {
      base = { x: 16, b: 2, o: 8 }[pre[1].toLowerCase() as "x" | "b" | "o"];
      body = body.slice(2);
    } else if ((FLOAT.test(s) && /[.e]/i.test(s)) || SPECIAL.test(s)) {
      return floatResult(s);
    }
  } else base = Number(from);
  const v = parseBig(body, base);
  if (typeof v !== "bigint") {
    const at = s.length - body.length + v.at;
    return fail(v.msg, { line: 1, column: at + 1, hint: base === 10 ? "For a hex number start it with 0x, for binary 0b, for octal 0o, or choose the base under Input base." : `Input base is set to ${base}.` });
  }
  const n = neg ? -v : v;
  const abs = neg ? -n : n;
  const sign = neg ? "-" : "";
  const lines = [
    `Decimal    ${sign}${group(abs.toString(10), 3, ",")}`,
    `Hex        ${sign}0x${abs.toString(16)}`,
    `Octal      ${sign}0o${abs.toString(8)}`,
    `Binary     ${sign}0b${group(abs.toString(2), 4)}`,
  ];
  if (![2, 8, 10, 16].includes(to)) lines.push(`${`Base ${to}`.padEnd(11)}${sign}${abs.toString(to)}`);
  if (from !== "auto" && ![2, 8, 10, 16].includes(base) && base !== to) lines.push(`${`Base ${base}`.padEnd(11)}${sign}${abs.toString(base)}`);
  lines.push(`Bit length ${abs === 0n ? 0 : abs.toString(2).length}`);
  lines.push("", "Two's complement");
  for (const w of [8, 16, 32, 64]) {
    const W = BigInt(w);
    const min = -(1n << (W - 1n));
    const umax = (1n << W) - 1n;
    if (n < min || n > umax) {
      lines.push(`  ${String(w).padStart(2)}-bit  does not fit`);
      continue;
    }
    const u = n < 0n ? (1n << W) + n : n;
    const signed = u >= 1n << (W - 1n) ? u - (1n << W) : u;
    const asUnsigned = n < 0n ? "n/a (negative)" : String(u);
    lines.push(`  ${String(w).padStart(2)}-bit  unsigned ${asUnsigned}, signed ${signed}, hex 0x${u.toString(16).padStart(w / 4, "0")}`);
    if (w <= 16) lines.push(`          ${group(u.toString(2).padStart(w, "0"), 4, " ")}`);
  }
  const notes: string[] = [];
  if (abs > 2n ** 53n) notes.push("This is above 2^53, so a JavaScript number would round it. BigInt keeps every digit here.");
  if (base === 16 && (body.replace(/_/g, "").length === 8 || body.replace(/_/g, "").length === 16) && !neg) {
    const dv = new DataView(new ArrayBuffer(8));
    let f: number;
    if (body.replace(/_/g, "").length === 8) {
      dv.setUint32(0, Number(v));
      f = dv.getFloat32(0);
      lines.push("", `As float32 bits  ${exactDecimal(f)}`);
    } else {
      dv.setBigUint64(0, v);
      f = dv.getFloat64(0);
      lines.push("", `As float64 bits  ${exactDecimal(f)}`);
    }
  }
  return ok(lines.join("\n"), { notes, filename: "number.txt" });
}

function floatResult(s: string): Result {
  const x = toNumber(s);
  if (Number.isNaN(x) && !/nan/i.test(s)) return fail(`“${s}” is not a number`);
  const typed = s.replace(/_/g, "");
  const lines = [...floatBlock(x, false, typed), "", ...floatBlock(x, true, typed)];
  const notes: string[] = [];
  const warnings: string[] = [];
  if (Number.isFinite(x) && x !== 0 && exactDecimal(x) !== scaledText(typed)) notes.push(`${typed} has no exact binary form; the closest double is stored instead.`);
  if (Number.isFinite(x) && Math.abs(x) > 0 && Math.abs(x) < 2.2250738585072014e-308) notes.push("Subnormal: smaller than the smallest normal double, so it has fewer significant bits.");
  if (!Number.isFinite(x) && !SPECIAL.test(typed)) warnings.push("Too large for a double: it rounds to Infinity.");
  return ok(lines.join("\n"), { notes, warnings, filename: "float.txt" });
}

/** Normalises a typed decimal to the same text exactDecimal would give, for comparison. */
function scaledText(s: string): string {
  if (!FLOAT.test(s)) return s;
  const { n, scale } = scaled(s);
  const neg = n < 0n;
  const d = (neg ? -n : n).toString().padStart(scale + 1, "0");
  let t = scale ? `${d.slice(0, -scale)}.${d.slice(-scale)}` : d;
  if (t.includes(".")) t = t.replace(/0+$/, "").replace(/\.$/, "");
  return (neg && t !== "0" ? "-" : "") + t;
}

export const ops: Record<string, Op> = {
  inspect: { label: "Inspect a number", in: "text", out: "text", cost: "live", run: async (i, o) => inspect(await asText(i), o) },
};
