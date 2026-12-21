import type { Op } from "../core/types";
import { asText, fail, lineCol, ok } from "../core/types";

export type Flag = "invisible" | "bidi" | "confusable" | "control" | "space" | "lone" | "tag";

export interface Point {
  /** UTF-16 offset in the input. */
  at: number;
  /** UTF-16 length. */
  len: number;
  cp: number;
  /** What to draw in the table: the character, or a stand-in for one that cannot be seen. */
  show: string;
  name: string;
  cat: string;
  script: string;
  utf8: string;
  utf16: string;
  flag?: Flag;
}

export interface Warning {
  kind: Flag | "mixed" | "lines" | "norm";
  text: string;
  /** UTF-16 offset and length of the first place it happens, for selecting it. */
  at?: number;
  len?: number;
}

export interface UnicodeView {
  points: Point[];
  truncated: number;
  counts: [string, string][];
  forms: { form: string; same: boolean; points: number; text: string }[];
  warnings: Warning[];
}

export const ROW_LIMIT = 2000;
const U = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;

// Names for the characters that matter here. Everything else gets its category and script.
// [code point, name, short label, Latin letter it looks like]
type Entry = [number, string, string?, string?];
const TABLE: Entry[] = [
  [0x00, "NULL", "NUL"], [0x07, "BELL", "BEL"], [0x08, "BACKSPACE", "BS"], [0x09, "CHARACTER TABULATION", "TAB"], [0x0a, "LINE FEED", "LF"],
  [0x0b, "LINE TABULATION", "VT"], [0x0c, "FORM FEED", "FF"], [0x0d, "CARRIAGE RETURN", "CR"], [0x1b, "ESCAPE", "ESC"], [0x7f, "DELETE", "DEL"],
  [0x20, "SPACE"], [0xa0, "NO-BREAK SPACE", "NBSP"], [0xad, "SOFT HYPHEN", "SHY"], [0x34f, "COMBINING GRAPHEME JOINER", "CGJ"],
  [0x61c, "ARABIC LETTER MARK", "ALM"], [0x115f, "HANGUL CHOSEONG FILLER", "HCF"], [0x1160, "HANGUL JUNGSEONG FILLER", "HJF"], [0x180e, "MONGOLIAN VOWEL SEPARATOR", "MVS"],
  [0x2000, "EN QUAD", "NQSP"], [0x2001, "EM QUAD", "MQSP"], [0x2002, "EN SPACE", "ENSP"], [0x2003, "EM SPACE", "EMSP"], [0x2004, "THREE-PER-EM SPACE", "3/MSP"],
  [0x2005, "FOUR-PER-EM SPACE", "4/MSP"], [0x2006, "SIX-PER-EM SPACE", "6/MSP"], [0x2007, "FIGURE SPACE", "FSP"], [0x2008, "PUNCTUATION SPACE", "PSP"],
  [0x2009, "THIN SPACE", "THSP"], [0x200a, "HAIR SPACE", "HSP"], [0x200b, "ZERO WIDTH SPACE", "ZWSP"], [0x200c, "ZERO WIDTH NON-JOINER", "ZWNJ"],
  [0x200d, "ZERO WIDTH JOINER", "ZWJ"], [0x200e, "LEFT-TO-RIGHT MARK", "LRM"], [0x200f, "RIGHT-TO-LEFT MARK", "RLM"], [0x2028, "LINE SEPARATOR", "LSEP"],
  [0x2029, "PARAGRAPH SEPARATOR", "PSEP"], [0x202a, "LEFT-TO-RIGHT EMBEDDING", "LRE"], [0x202b, "RIGHT-TO-LEFT EMBEDDING", "RLE"],
  [0x202c, "POP DIRECTIONAL FORMATTING", "PDF"], [0x202d, "LEFT-TO-RIGHT OVERRIDE", "LRO"], [0x202e, "RIGHT-TO-LEFT OVERRIDE", "RLO"],
  [0x202f, "NARROW NO-BREAK SPACE", "NNBSP"], [0x205f, "MEDIUM MATHEMATICAL SPACE", "MMSP"], [0x2060, "WORD JOINER", "WJ"],
  [0x2061, "FUNCTION APPLICATION", "FA"], [0x2062, "INVISIBLE TIMES", "IT"], [0x2063, "INVISIBLE SEPARATOR", "IS"], [0x2064, "INVISIBLE PLUS", "IP"],
  [0x2066, "LEFT-TO-RIGHT ISOLATE", "LRI"], [0x2067, "RIGHT-TO-LEFT ISOLATE", "RLI"], [0x2068, "FIRST STRONG ISOLATE", "FSI"], [0x2069, "POP DIRECTIONAL ISOLATE", "PDI"],
  [0x3000, "IDEOGRAPHIC SPACE", "IDSP"], [0x3164, "HANGUL FILLER", "HF"], [0xfe0e, "VARIATION SELECTOR-15", "VS15"], [0xfe0f, "VARIATION SELECTOR-16", "VS16"],
  [0xfeff, "ZERO WIDTH NO-BREAK SPACE (byte order mark)", "BOM"], [0xfffc, "OBJECT REPLACEMENT CHARACTER"], [0xfffd, "REPLACEMENT CHARACTER"],
  [0x1f3fb, "EMOJI MODIFIER FITZPATRICK TYPE-1-2"], [0x1f3fc, "EMOJI MODIFIER FITZPATRICK TYPE-3"], [0x1f3fd, "EMOJI MODIFIER FITZPATRICK TYPE-4"],
  [0x1f3fe, "EMOJI MODIFIER FITZPATRICK TYPE-5"], [0x1f3ff, "EMOJI MODIFIER FITZPATRICK TYPE-6"], [0xe0001, "LANGUAGE TAG"], [0xe007f, "CANCEL TAG"],
  // Cyrillic and Greek letters that look like Latin ones.
  [0x430, "CYRILLIC SMALL LETTER A", , "a"], [0x435, "CYRILLIC SMALL LETTER IE", , "e"], [0x43e, "CYRILLIC SMALL LETTER O", , "o"],
  [0x440, "CYRILLIC SMALL LETTER ER", , "p"], [0x441, "CYRILLIC SMALL LETTER ES", , "c"], [0x443, "CYRILLIC SMALL LETTER U", , "y"],
  [0x445, "CYRILLIC SMALL LETTER HA", , "x"], [0x455, "CYRILLIC SMALL LETTER DZE", , "s"], [0x456, "CYRILLIC SMALL LETTER BYELORUSSIAN-UKRAINIAN I", , "i"],
  [0x458, "CYRILLIC SMALL LETTER JE", , "j"], [0x4bb, "CYRILLIC SMALL LETTER SHHA", , "h"], [0x501, "CYRILLIC SMALL LETTER KOMI DE", , "d"],
  [0x51b, "CYRILLIC SMALL LETTER QA", , "q"], [0x51d, "CYRILLIC SMALL LETTER WE", , "w"], [0x410, "CYRILLIC CAPITAL LETTER A", , "A"],
  [0x412, "CYRILLIC CAPITAL LETTER VE", , "B"], [0x415, "CYRILLIC CAPITAL LETTER IE", , "E"], [0x41a, "CYRILLIC CAPITAL LETTER KA", , "K"],
  [0x41c, "CYRILLIC CAPITAL LETTER EM", , "M"], [0x41d, "CYRILLIC CAPITAL LETTER EN", , "H"], [0x41e, "CYRILLIC CAPITAL LETTER O", , "O"],
  [0x420, "CYRILLIC CAPITAL LETTER ER", , "P"], [0x421, "CYRILLIC CAPITAL LETTER ES", , "C"], [0x422, "CYRILLIC CAPITAL LETTER TE", , "T"],
  [0x425, "CYRILLIC CAPITAL LETTER HA", , "X"], [0x405, "CYRILLIC CAPITAL LETTER DZE", , "S"], [0x406, "CYRILLIC CAPITAL LETTER BYELORUSSIAN-UKRAINIAN I", , "I"],
  [0x408, "CYRILLIC CAPITAL LETTER JE", , "J"], [0x3bf, "GREEK SMALL LETTER OMICRON", , "o"], [0x3b1, "GREEK SMALL LETTER ALPHA", , "a"],
  [0x3bd, "GREEK SMALL LETTER NU", , "v"], [0x3c1, "GREEK SMALL LETTER RHO", , "p"], [0x391, "GREEK CAPITAL LETTER ALPHA", , "A"],
  [0x392, "GREEK CAPITAL LETTER BETA", , "B"], [0x395, "GREEK CAPITAL LETTER EPSILON", , "E"], [0x396, "GREEK CAPITAL LETTER ZETA", , "Z"],
  [0x397, "GREEK CAPITAL LETTER ETA", , "H"], [0x399, "GREEK CAPITAL LETTER IOTA", , "I"], [0x39a, "GREEK CAPITAL LETTER KAPPA", , "K"],
  [0x39c, "GREEK CAPITAL LETTER MU", , "M"], [0x39d, "GREEK CAPITAL LETTER NU", , "N"], [0x39f, "GREEK CAPITAL LETTER OMICRON", , "O"],
  [0x3a1, "GREEK CAPITAL LETTER RHO", , "P"], [0x3a4, "GREEK CAPITAL LETTER TAU", , "T"], [0x3a5, "GREEK CAPITAL LETTER UPSILON", , "Y"],
  [0x3a7, "GREEK CAPITAL LETTER CHI", , "X"],
];
const BY_CP = new Map(TABLE.map((e) => [e[0], e]));

const ASCII_PUNCT = "SPACE|EXCLAMATION MARK|QUOTATION MARK|NUMBER SIGN|DOLLAR SIGN|PERCENT SIGN|AMPERSAND|APOSTROPHE|LEFT PARENTHESIS|RIGHT PARENTHESIS|ASTERISK|PLUS SIGN|COMMA|HYPHEN-MINUS|FULL STOP|SOLIDUS".split("|");
const ASCII_PUNCT2 = "COLON|SEMICOLON|LESS-THAN SIGN|EQUALS SIGN|GREATER-THAN SIGN|QUESTION MARK|COMMERCIAL AT".split("|");
const ASCII_PUNCT3 = "LEFT SQUARE BRACKET|REVERSE SOLIDUS|RIGHT SQUARE BRACKET|CIRCUMFLEX ACCENT|LOW LINE|GRAVE ACCENT".split("|");
const ASCII_PUNCT4 = "LEFT CURLY BRACKET|VERTICAL LINE|RIGHT CURLY BRACKET|TILDE".split("|");
const DIGITS = "ZERO ONE TWO THREE FOUR FIVE SIX SEVEN EIGHT NINE".split(" ");

function nameOf(cp: number): string {
  const e = BY_CP.get(cp);
  if (e) return e[1];
  if (cp >= 0x41 && cp <= 0x5a) return `LATIN CAPITAL LETTER ${String.fromCharCode(cp)}`;
  if (cp >= 0x61 && cp <= 0x7a) return `LATIN SMALL LETTER ${String.fromCharCode(cp - 32)}`;
  if (cp >= 0x30 && cp <= 0x39) return `DIGIT ${DIGITS[cp - 0x30]}`;
  if (cp >= 0x20 && cp <= 0x2f) return ASCII_PUNCT[cp - 0x20];
  if (cp >= 0x3a && cp <= 0x40) return ASCII_PUNCT2[cp - 0x3a];
  if (cp >= 0x5b && cp <= 0x60) return ASCII_PUNCT3[cp - 0x5b];
  if (cp >= 0x7b && cp <= 0x7e) return ASCII_PUNCT4[cp - 0x7b];
  if (cp >= 0xe0020 && cp <= 0xe007e) return `TAG ${nameOf(cp - 0xe0000)}`;
  if ((cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x20000 && cp <= 0x2a6df)) return `CJK UNIFIED IDEOGRAPH-${cp.toString(16).toUpperCase()}`;
  if (cp >= 0xfe00 && cp <= 0xfe0f) return `VARIATION SELECTOR-${cp - 0xfe00 + 1}`;
  return "";
}

const CATS: [RegExp, string][] = (
  [
    ["Lu", "Letter, uppercase"], ["Ll", "Letter, lowercase"], ["Lt", "Letter, titlecase"], ["Lm", "Letter, modifier"], ["Lo", "Letter, other"],
    ["Mn", "Mark, nonspacing"], ["Mc", "Mark, spacing"], ["Me", "Mark, enclosing"], ["Nd", "Number, decimal digit"], ["Nl", "Number, letter"],
    ["No", "Number, other"], ["Pc", "Punctuation, connector"], ["Pd", "Punctuation, dash"], ["Ps", "Punctuation, open"], ["Pe", "Punctuation, close"],
    ["Pi", "Punctuation, initial quote"], ["Pf", "Punctuation, final quote"], ["Po", "Punctuation, other"], ["Sm", "Symbol, math"],
    ["Sc", "Symbol, currency"], ["Sk", "Symbol, modifier"], ["So", "Symbol, other"], ["Zs", "Separator, space"], ["Zl", "Separator, line"],
    ["Zp", "Separator, paragraph"], ["Cc", "Control"], ["Cf", "Format"], ["Cs", "Surrogate"], ["Co", "Private use"], ["Cn", "Unassigned"],
  ] as const
).map(([c, label]) => [new RegExp(`^\\p{${c}}$`, "u"), label]);

const SCRIPTS = ["Latin", "Greek", "Cyrillic", "Armenian", "Hebrew", "Arabic", "Devanagari", "Bengali", "Tamil", "Thai", "Georgian", "Hangul", "Hiragana", "Katakana", "Han", "Common", "Inherited"].map(
  (s) => [new RegExp(`^\\p{Script=${s}}$`, "u"), s] as const,
);

const category = (ch: string) => CATS.find(([re]) => re.test(ch))?.[1] ?? "Unassigned";
const scriptOf = (ch: string) => SCRIPTS.find(([re]) => re.test(ch))?.[1] ?? "Other";

const BIDI = new Set([0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]);
const MARKS = new Set([0x200e, 0x200f, 0x61c]);
const INVISIBLE = new Set([0x200b, 0x200c, 0x200d, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xfeff, 0xad, 0x34f, 0x180e, 0x115f, 0x1160, 0x3164]);
const isTag = (cp: number) => cp >= 0xe0000 && cp <= 0xe007f;

const CC = /^\p{Cc}$/u;
const ZS = /^\p{Zs}$/u;

function flagOf(cp: number, ch: string): Flag | undefined {
  if (cp >= 0x21 && cp <= 0x7e) return undefined;
  if (cp >= 0xd800 && cp <= 0xdfff) return "lone";
  if (BIDI.has(cp) || MARKS.has(cp)) return "bidi";
  if (isTag(cp)) return "tag";
  if (INVISIBLE.has(cp)) return "invisible";
  if (cp !== 9 && cp !== 10 && cp !== 13 && CC.test(ch)) return "control";
  if (cp !== 0x20 && ZS.test(ch)) return "space";
  if (BY_CP.get(cp)?.[3]) return "confusable";
  return undefined;
}

function showOf(ch: string, cp: number, cat: string): string {
  if (cp < 0x20) return String.fromCharCode(0x2400 + cp);
  if (cp === 0x7f) return "\u2421";
  if (cp === 0x20) return "\u2420";
  if (cp >= 0xd800 && cp <= 0xdfff) return "\ufffd";
  const short = BY_CP.get(cp)?.[2];
  if (short) return `[${short}]`;
  if (isTag(cp)) return cp >= 0xe0020 && cp <= 0xe007e ? `[TAG ${String.fromCharCode(cp - 0xe0000)}]` : "[TAG]";
  if (cat.startsWith("Mark")) return `\u25cc${ch}`;
  if (cat === "Format" || cat.startsWith("Separator") || cat === "Control") return `[${U(cp)}]`;
  return ch;
}

const hex2 = (b: Iterable<number>) => Array.from(b, (x) => x.toString(16).toUpperCase().padStart(2, "0")).join(" ");

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

interface Seen {
  n: number;
  /** First four places, as UTF-16 offset and length. */
  at: [number, number][];
  label: string;
}

export function inspect(text: string): UnicodeView {
  const enc = new TextEncoder();
  const points: Point[] = [];
  // Flagged characters are counted per code point, so memory stays bounded however many there are.
  const byFlag = new Map<Flag, Map<number, Seen>>();
  let hidden = "";
  let total = 0;
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + len);
    const flag = flagOf(cp, ch);
    total++;
    if (points.length < ROW_LIMIT) {
      const cat = category(ch);
      points.push({
        at: i, len, cp, show: showOf(ch, cp, cat), name: nameOf(cp), cat, script: scriptOf(ch),
        utf8: cp >= 0xd800 && cp <= 0xdfff ? "none (lone surrogate)" : hex2(enc.encode(ch)),
        utf16: Array.from({ length: len }, (_, k) => text.charCodeAt(i + k).toString(16).toUpperCase().padStart(4, "0")).join(" "),
        flag,
      });
    }
    if (flag) {
      const m = byFlag.get(flag) ?? new Map<number, Seen>();
      byFlag.set(flag, m);
      let seen = m.get(cp);
      if (!seen) m.set(cp, (seen = { n: 0, at: [], label: nameOf(cp) || category(ch) }));
      seen.n++;
      if (seen.at.length < 4) seen.at.push([i, len]);
      if (flag === "tag" && cp >= 0xe0020 && cp <= 0xe007e && hidden.length < 200) hidden += String.fromCharCode(cp - 0xe0000);
    }
    i += len;
  }

  const warnings: Warning[] = [];
  const where = ([at]: [number, number]) => {
    const { line, column } = lineCol(text, at);
    return `${line}:${column}`;
  };
  const add = (kind: Flag, lead: string) => {
    const m = byFlag.get(kind);
    if (!m?.size) return;
    const groups = [...m].map(([cp, g]) => `${g.n} × ${U(cp)} ${g.label} at ${g.at.map(where).join(", ")}${g.n > 4 ? "…" : ""}`);
    const first = [...m.values()].map((g) => g.at[0]).sort((x, y) => x[0] - y[0])[0];
    warnings.push({ kind, text: `${lead}: ${groups.slice(0, 12).join("; ")}${groups.length > 12 ? `; and ${groups.length - 12} more kinds` : ""}.`, at: first[0], len: first[1] });
  };
  add("bidi", "Bidirectional controls reorder how text is displayed, which can make code read differently from how it runs");
  add("invisible", "Invisible characters");
  add("tag", "Tag characters, which display as nothing");
  if (hidden) warnings.push({ kind: "tag", text: `The tag characters spell out hidden text: “${hidden}”.` });
  add("control", "Control characters");
  add("lone", "Lone surrogates (half of a character); UTF-8 cannot encode them");
  add("space", "Spaces that are not U+0020");

  // Bidi controls left open at the end of a line.
  let lineStart = 0;
  for (const line of text.split("\n")) {
    let embed = 0;
    let isolate = 0;
    for (const ch of line) {
      const cp = ch.codePointAt(0)!;
      if (cp === 0x202a || cp === 0x202b || cp === 0x202d || cp === 0x202e) embed++;
      else if (cp === 0x202c) embed = Math.max(0, embed - 1);
      else if (cp >= 0x2066 && cp <= 0x2068) isolate++;
      else if (cp === 0x2069) isolate = Math.max(0, isolate - 1);
    }
    if (embed || isolate) {
      warnings.push({ kind: "bidi", text: `Line ${lineCol(text, lineStart).line} ends with ${embed + isolate} bidirectional control${embed + isolate > 1 ? "s" : ""} still open, the pattern of a Trojan Source attack (CVE-2021-42574).`, at: lineStart, len: line.length });
      break;
    }
    lineStart += line.length + 1;
  }

  // Words that mix Latin with Cyrillic or Greek letters, and words made only of look-alikes.
  for (const m of text.matchAll(/\p{L}[\p{L}\p{M}]*/gu)) {
    const w = m[0];
    const scripts = new Set<string>();
    for (const ch of w) if (/\p{L}/u.test(ch)) scripts.add(scriptOf(ch));
    const odd = [...w].filter((ch) => BY_CP.get(ch.codePointAt(0)!)?.[3]);
    if (scripts.has("Latin") && (scripts.has("Cyrillic") || scripts.has("Greek")) && odd.length) {
      const list = odd.slice(0, 3).map((ch) => `${ch} (${U(ch.codePointAt(0)!)} ${nameOf(ch.codePointAt(0)!)}) looks like ${BY_CP.get(ch.codePointAt(0)!)![3]}`).join("; ");
      warnings.push({ kind: "mixed", text: `“${w}” mixes Latin with ${["Cyrillic", "Greek"].filter((x) => scripts.has(x)).join(" and ")} letters: ${list}.`, at: m.index, len: w.length });
    } else if (!scripts.has("Latin") && w.length > 1 && odd.length === [...w].length) {
      const latin = [...w].map((ch) => BY_CP.get(ch.codePointAt(0)!)![3]).join("");
      warnings.push({ kind: "mixed", text: `“${w}” is written in ${[...scripts].join(" and ")} letters but reads as the Latin “${latin}”.`, at: m.index, len: w.length });
    }
    if (warnings.length > 40) break;
  }

  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/(?<!\r)\n/g) ?? []).length;
  const cr = (text.match(/\r(?!\n)/g) ?? []).length;
  const kinds = [crlf && "CRLF", lf && "LF", cr && "CR"].filter(Boolean);
  if (kinds.length > 1) warnings.push({ kind: "lines", text: `Mixed line endings: ${[crlf && `${crlf} CRLF`, lf && `${lf} LF`, cr && `${cr} CR`].filter(Boolean).join(", ")}.` });

  const forms = (["NFC", "NFD", "NFKC", "NFKD"] as const).map((form) => {
    const t = text.normalize(form);
    return { form, same: t === text, points: [...t].length, text: t };
  });
  if (!forms[0].same) warnings.push({ kind: "norm", text: "Not in NFC: the same text typed elsewhere may compare as different. Comparing or storing NFC avoids that." });

  const graphemes = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text.length > 1_000_000 ? text.slice(0, 1_000_000) : text)].length;
  const counts: [string, string][] = [
    ["Code points", total.toLocaleString("en")],
    ["Graphemes (what you see as characters)", graphemes.toLocaleString("en") + (text.length > 1_000_000 ? " in the first million units" : "")],
    ["UTF-16 units (JavaScript length)", text.length.toLocaleString("en")],
    ["UTF-8 bytes", enc.encode(text).length.toLocaleString("en")],
  ];
  if (kinds.length) counts.push(["Line endings", kinds.join(" and ")]);
  return { points, truncated: Math.max(0, total - points.length), counts, forms, warnings };
}

/**
 * Removes zero-width spaces, bidi controls, soft hyphens and the like. Keeps the joiners and tag
 * characters that belong to emoji (👩‍💻, subdivision flags), and ZWNJ between non-ASCII letters,
 * where Persian and Indic text needs it.
 */
export function stripHidden(t: string) {
  return t
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD\u061C\u180E]/g, "")
    .replace(/(?<!\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\uFE0F]?)\u200D/gu, "")
    .replace(/(?<=^|[\x00-\x7f])\u200C|\u200C(?=$|[\x00-\x7f])/g, "")
    .replace(/(?<!\u{1F3F4}[\u{E0020}-\u{E007E}]*)[\u{E0000}-\u{E007F}]/gu, "");
}

/** One-line summary of what the inspector would warn about, for the detector. */
export function hiddenSummary(text: string): string | null {
  const found: string[] = [];
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const zw = count(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g);
  const bidi = count(/[\u202A-\u202E\u2066-\u2069]/g);
  const tags = count(/[\u{E0000}-\u{E007F}]/gu);
  if (zw) found.push(plural(zw, "invisible character"));
  if (bidi) found.push(plural(bidi, "bidirectional control"));
  if (tags) found.push(plural(tags, "hidden tag character"));
  return found.length ? `Text with ${found.join(", ")}` : null;
}

export const ops: Record<string, Op> = {
  inspect: {
    label: "Inspect Unicode",
    in: "text",
    out: "view",
    cost: "live",
    run: async (i) => {
      const text = await asText(i);
      if (!text) return fail("The input is empty");
      const view = inspect(text);
      return ok("", { view, stats: view.counts.slice(0, 1) });
    },
  },
};
