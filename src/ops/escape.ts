import type { Op, Opts, Result } from "../core/types";
import { asText, fail, lineCol, ok } from "../core/types";

type Target = "json" | "js" | "html" | "shell" | "regex" | "sql" | "csv";

class EscError extends Error {
  constructor(message: string, readonly at: number, readonly hint?: string) {
    super(message);
  }
}

const hex = (n: number, w: number) => n.toString(16).toUpperCase().padStart(w, "0");
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// ---- JSON and JavaScript ----

function jsonEscape(s: string, asciiOnly: boolean) {
  const body = JSON.stringify(s).slice(1, -1);
  return asciiOnly ? body.replace(/[^\x00-\x7f]/g, (c) => `\\u${hex(c.charCodeAt(0), 4).toLowerCase()}`) : body;
}

const JS_SHORT: Record<string, string> = { "\b": "\\b", "\t": "\\t", "\n": "\\n", "\v": "\\v", "\f": "\\f", "\r": "\\r", '"': '\\"', "'": "\\'", "`": "\\`", "\\": "\\\\" };

function jsEscape(s: string, asciiOnly: boolean) {
  let out = "";
  for (let i = 0; i < s.length; ) {
    const cp = s.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    if (JS_SHORT[ch]) out += JS_SHORT[ch];
    else if (ch === "$" && s[i + 1] === "{") out += "\\$";
    else if (cp === 0) out += /[0-9]/.test(s[i + 1] ?? "") ? "\\x00" : "\\0";
    else if (cp < 0x20 || cp === 0x7f) out += `\\x${hex(cp, 2)}`;
    else if (cp === 0x2028 || cp === 0x2029 || (cp >= 0xd800 && cp <= 0xdfff)) out += `\\u${hex(cp, 4)}`;
    else if (asciiOnly && cp > 0x7f) out += cp > 0xffff ? `\\u{${hex(cp, 1)}}` : `\\u${hex(cp, 4)}`;
    else out += ch;
    i += cp > 0xffff ? 2 : 1;
  }
  return out;
}

/** Reads the body of a JSON or JavaScript string literal. Surrounding quotes are optional. */
function unescapeString(s: string, json: boolean): string {
  let body = s;
  let base = 0;
  const q = s[0];
  if (s.length >= 2 && (q === '"' || (!json && (q === "'" || q === "`"))) && s[s.length - 1] === q) {
    body = s.slice(1, -1);
    base = 1;
  }
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== "\\") {
      if (json && c === '"') throw new EscError("An unescaped double quote inside a JSON string", base + i, "Escape it as \\\".");
      if (json && body.charCodeAt(i) < 0x20) throw new EscError(`A raw control character (U+${hex(body.charCodeAt(i), 4)}) is not allowed in a JSON string`, base + i, "Write it as an escape such as \\n or \\u0009.");
      out += c;
      continue;
    }
    const at = base + i;
    const e = body[++i];
    if (e === undefined) throw new EscError("The text ends with a lone backslash", at, "Write a literal backslash as \\\\.");
    const simple: Record<string, string> = json
      ? { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }
      : { '"': '"', "'": "'", "`": "`", "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", $: "$" };
    if (e in simple) out += simple[e];
    else if (e === "u") {
      if (!json && body[i + 1] === "{") {
        const end = body.indexOf("}", i);
        const digits = end < 0 ? "" : body.slice(i + 2, end);
        if (!/^[0-9a-fA-F]{1,6}$/.test(digits) || parseInt(digits, 16) > 0x10ffff) throw new EscError("\\u{…} needs 1 to 6 hex digits up to 10FFFF", at);
        out += String.fromCodePoint(parseInt(digits, 16));
        i = end;
      } else {
        const digits = body.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(digits)) throw new EscError("\\u needs four hex digits", at, "For example \\u00e9 for é.");
        out += String.fromCharCode(parseInt(digits, 16));
        i += 4;
      }
    } else if (!json && e === "x") {
      const digits = body.slice(i + 1, i + 3);
      if (!/^[0-9a-fA-F]{2}$/.test(digits)) throw new EscError("\\x needs two hex digits", at);
      out += String.fromCharCode(parseInt(digits, 16));
      i += 2;
    } else if (!json && e === "0" && !/[0-9]/.test(body[i + 1] ?? "")) out += "\0";
    else if (!json && (e === "\n" || e === "\r")) {
      if (e === "\r" && body[i + 1] === "\n") i++; // line continuation
    } else if (json) throw new EscError(`\\${e} is not a JSON escape`, at, "JSON allows \\\" \\\\ \\/ \\b \\f \\n \\r \\t and \\uXXXX.");
    else if (/[0-9]/.test(e)) throw new EscError(`\\${e} is an octal escape, which strict-mode JavaScript does not allow`, at, "Use \\x or \\u instead.");
    else out += e; // JavaScript drops a backslash before any other character
  }
  return out;
}

// ---- HTML ----

const HTML_OUT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
// The entities people meet in practice. Numeric references cover everything else.
const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„", laquo: "«", raquo: "»", bull: "•", middot: "·", times: "×", divide: "÷",
  euro: "€", pound: "£", yen: "¥", cent: "¢", sect: "§", para: "¶", deg: "°", plusmn: "±", micro: "µ", shy: "\u00ad", zwj: "\u200d", zwnj: "\u200c",
  ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", le: "≤", ge: "≥", ne: "≠", minus: "−",
  frac12: "½", frac14: "¼", frac34: "¾", sup2: "²", sup3: "³", iexcl: "¡", iquest: "¿", dagger: "†", Dagger: "‡", permil: "‰", prime: "′", Prime: "″",
  eacute: "é", egrave: "è", ecirc: "ê", aacute: "á", agrave: "à", acirc: "â", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü",
  szlig: "ß", ntilde: "ñ", ccedil: "ç", oacute: "ó", iacute: "í", uacute: "ú", aring: "å", oslash: "ø", aelig: "æ", tab: "\t", newline: "\n",
};

// Browsers accept these without the semicolon.
const LEGACY = new Set(["amp", "lt", "gt", "quot", "nbsp", "copy", "reg"]);

function htmlEscape(s: string, asciiOnly: boolean) {
  const out = s.replace(/[&<>"']/g, (c) => HTML_OUT[c]);
  return asciiOnly ? out.replace(/[^\x00-\x7f]/gu, (c) => `&#x${hex(c.codePointAt(0)!, 1)};`) : out;
}

function htmlUnescape(s: string, warnings: string[]) {
  const unknown = new Set<string>();
  const out = s.replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[A-Za-z][A-Za-z0-9]*);?/g, (m, ref: string) => {
    if (ref[0] === "#") {
      const n = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      if (n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return "\ufffd";
      return String.fromCodePoint(n);
    }
    if (Object.hasOwn(NAMED, ref) && (m.endsWith(";") || LEGACY.has(ref))) return NAMED[ref];
    if (m.endsWith(";")) unknown.add(m);
    return m;
  });
  if (unknown.size) warnings.push(`Left ${[...unknown].slice(0, 5).join(" ")} as written: Collet knows the common named entities only. Numeric references (&#233;) always work.`);
  return out;
}

// ---- Shell, regex, SQL, CSV ----

/** POSIX single-quote quoting, as Python's shlex.quote does it. */
function shellQuote(s: string) {
  if (s === "") return "''";
  if (!/[^\w@%+=:,./-]/.test(s)) return s;
  return `'${s.replace(/'/g, `'"'"'`)}'`;
}

/** Splits a POSIX shell word: quotes and backslashes are removed. One word, or several separated by spaces. */
function shellUnquote(s: string): string {
  const words: string[] = [];
  let cur = "";
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0) throw new EscError("A single quote is never closed", i, "Inside '…' nothing is special, so a quote cannot be escaped: close it and write '\\'' or \"'\".");
      cur += s.slice(i + 1, end);
      i = end;
      inWord = true;
    } else if (c === '"') {
      let j = i + 1;
      for (; j < s.length && s[j] !== '"'; j++) {
        if (s[j] === "\\" && /["\\$`\n]/.test(s[j + 1] ?? "")) {
          if (s[j + 1] !== "\n") cur += s[j + 1];
          j++;
        } else cur += s[j];
      }
      if (j >= s.length) throw new EscError("A double quote is never closed", i);
      i = j;
      inWord = true;
    } else if (c === "\\") {
      if (i + 1 >= s.length) throw new EscError("The text ends with a lone backslash", i);
      if (s[i + 1] !== "\n") cur += s[i + 1];
      i++;
      inWord = true;
    } else if (/[ \t\n]/.test(c)) {
      if (inWord) words.push(cur);
      cur = "";
      inWord = false;
    } else {
      cur += c;
      inWord = true;
    }
  }
  if (inWord) words.push(cur);
  return words.join("\n");
}

const SYNTAX = "^$\\.*+?()[]{}|/";
const OTHER_PUNCT = ",-=<>#&!%:;@~'`\"";

/** RegExp.escape as specified in ES2025, for engines that lack it. */
export function regexEscape(s: string) {
  let out = "";
  let first = true;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (first && /[0-9A-Za-z]/.test(ch)) out += `\\x${hex(cp, 2).toLowerCase()}`;
    else if (SYNTAX.includes(ch)) out += `\\${ch}`;
    else if (OTHER_PUNCT.includes(ch) || /^[\s\uFEFF]$/.test(ch) || (cp >= 0xd800 && cp <= 0xdfff)) {
      const short: Record<string, string> = { "\t": "\\t", "\n": "\\n", "\v": "\\v", "\f": "\\f", "\r": "\\r" };
      out += short[ch] ?? (cp <= 0xff ? `\\x${hex(cp, 2).toLowerCase()}` : `\\u${hex(cp, 4).toLowerCase()}`);
    } else out += ch;
    first = false;
  }
  return out;
}

function regexUnescape(s: string) {
  const bad = /\\x(?![0-9a-fA-F]{2})|\\u(?![0-9a-fA-F]{4}|\{[0-9a-fA-F]{1,6}\})/.exec(s);
  if (bad) throw new EscError(bad[0] === "\\x" ? "\\x needs two hex digits" : "\\u needs four hex digits or {…}", bad.index);
  return s.replace(/\\(?:x([0-9a-fA-F]{2})|u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|([tnvfr])|(.))/gsu, (_m, x, ub, u, short, other) => {
    if (x) return String.fromCharCode(parseInt(x, 16));
    if (ub) return String.fromCodePoint(parseInt(ub, 16));
    if (u) return String.fromCharCode(parseInt(u, 16));
    if (short) return { t: "\t", n: "\n", v: "\v", f: "\f", r: "\r" }[short as "t"];
    return other;
  });
}

function quotedUnescape(s: string, q: string, name: string): string {
  const t = s.trim();
  if (!t.startsWith(q)) {
    if (t.includes(q)) throw new EscError(`A ${name} value with a ${q} in it must be wrapped in ${q}…${q}`, s.indexOf(q));
    return s;
  }
  let out = "";
  const start = s.indexOf(q);
  for (let i = start + 1; i < s.length; i++) {
    if (s[i] === q) {
      if (s[i + 1] === q) {
        out += q;
        i++;
        continue;
      }
      if (s.slice(i + 1).trim()) throw new EscError(`Text after the closing ${q}`, i + 1, `Inside the quotes, write ${q} as ${q}${q}.`);
      return out;
    }
    out += s[i];
  }
  throw new EscError(`The opening ${q} is never closed`, start);
}

// ---- ops ----

function escapeText(s: string, o: Opts): Result {
  const t = (o.target as Target) ?? "json";
  const ascii = o.ascii === true;
  const notes: string[] = [];
  const warnings: string[] = [];
  let out: string;
  switch (t) {
    case "json":
      out = jsonEscape(s, ascii);
      if (LONE.test(s)) warnings.push("A lone surrogate became \\udXXX; some JSON parsers reject it.");
      break;
    case "js":
      out = jsEscape(s, ascii);
      notes.push("Works inside '…', \"…\" and `…` quotes.");
      break;
    case "html":
      out = htmlEscape(s, ascii);
      notes.push("Escapes text for element content and quoted attributes. It does not make a URL in href or src harmless: check the scheme too.");
      break;
    case "shell":
      if (s.includes("\0")) return fail("The text contains a NUL character, which no shell argument can hold", { ...lineCol(s, s.indexOf("\0")) });
      out = shellQuote(s);
      if (out === s) notes.push("Only letters, digits and @%+=:,./-_ here, so no quoting is needed.");
      break;
    case "regex": {
      const native = (RegExp as unknown as { escape?: (s: string) => string }).escape;
      out = native ? native(s) : regexEscape(s);
      notes.push("Matches the text literally in a JavaScript regex with or without the u or v flag.");
      break;
    }
    case "sql":
      if (s.includes("\0")) return fail("The text contains a NUL character, which most databases reject in a string", { ...lineCol(s, s.indexOf("\0")) });
      out = `'${s.replace(/'/g, "''")}'`;
      if (s.includes("\\")) warnings.push("MySQL and MariaDB read \\ as an escape unless NO_BACKSLASH_ESCAPES is set: double each backslash for them.");
      notes.push("For values from users, a parameterised query is the reliable way.");
      break;
    case "csv":
      out = /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      if (/^[=+\-@\t\r]/.test(s)) warnings.push("Starts with = + - @, tab or CR: spreadsheet apps may run it as a formula. Prefix it with ' if it goes to Excel or Sheets.");
      break;
  }
  return ok(out, { notes, warnings, stats: [["Length", `${s.length} → ${out.length}`]] });
}

function unescapeText(s: string, o: Opts): Result {
  const t = (o.target as Target) ?? "json";
  const notes: string[] = [];
  const warnings: string[] = [];
  try {
    let out: string;
    switch (t) {
      case "json":
        out = unescapeString(s, true);
        break;
      case "js":
        out = unescapeString(s, false);
        break;
      case "html":
        out = htmlUnescape(s, warnings);
        break;
      case "shell":
        out = shellUnquote(s);
        if (out.includes("\n") && !/\n/.test(s.replace(/\\\n/g, ""))) notes.push("Several words: one per line.");
        break;
      case "regex":
        out = regexUnescape(s);
        break;
      case "sql":
        out = quotedUnescape(s, "'", "SQL string");
        break;
      case "csv":
        out = quotedUnescape(s, '"', "CSV field");
        break;
    }
    return ok(out, { notes, warnings });
  } catch (e) {
    if (e instanceof EscError) return fail(e.message, { ...lineCol(s, e.at), hint: e.hint });
    throw e;
  }
}

export const ops: Record<string, Op> = {
  escape: { label: "Escape", in: "text", out: "text", cost: "live", run: async (i, o) => escapeText(await asText(i), o) },
  unescape: { label: "Unescape", in: "text", out: "text", cost: "live", run: async (i, o) => unescapeText(await asText(i), o) },
};
