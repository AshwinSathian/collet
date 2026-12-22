import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { fromBase64, toBase64, utf8 } from "../core/bytes";

// bcrypt, argon2 and scrypt through hash-wasm. scrypt strings use the PHC form that passlib writes:
// $scrypt$ln=17,r=8,p=1$<salt>$<hash>, with unpadded Base64.

const MAX_KIB = 1024 * 1024; // 1 GiB: more than a browser tab can be expected to allocate

interface Decoded {
  algorithm: "bcrypt" | "argon2id" | "argon2i" | "argon2d" | "scrypt" | "other";
  rows: [string, string][];
  notes: string[];
  warnings?: string[];
  /** Collet can check a password against it. */
  verifiable: boolean;
  params?: Record<string, number>;
  salt?: Uint8Array;
  hash?: Uint8Array;
}

const b64 = (s: string) => fromBase64(s.replace(/\./g, "+"));
const plural = (n: number, w: string) => `${n.toLocaleString("en")} ${w}${n === 1 ? "" : "s"}`;
const mib = (kib: number) => (kib >= 1024 ? `${+(kib / 1024).toFixed(1)} MiB` : `${kib} KiB`);

export function decode(hashText: string): Decoded | { error: string } {
  const s = hashText.trim();
  let m = /^\$2([abxy])\$(\d\d)\$([./A-Za-z0-9]{22})([./A-Za-z0-9]{31})$/.exec(s);
  if (m) {
    const cost = Number(m[2]);
    const variants: Record<string, string> = {
      a: "$2a$: the original OpenBSD form; same as $2b$ for passwords under 255 bytes",
      b: "$2b$: current OpenBSD form",
      y: "$2y$: PHP's name for the corrected form; same as $2b$",
      x: "$2x$: PHP's marker for hashes made by the buggy pre-2011 crypt_blowfish",
    };
    const warnings: string[] = [];
    if (cost < 10) warnings.push(`Cost ${cost} is below the OWASP minimum of 10. Rehash at the next sign-in.`);
    if (m[1] === "x") warnings.push("$2x$ hashes came from a buggy implementation and cannot be checked reliably.");
    return {
      algorithm: "bcrypt",
      rows: [
        ["Algorithm", "bcrypt"],
        ["Variant", variants[m[1]]],
        ["Cost", `${cost} (2^${cost} = ${plural(2 ** cost, "round")})`],
        ["Salt", `${m[3]} (16 bytes)`],
        ["Hash", `${m[4]} (23 bytes)`],
      ],
      notes: [],
      warnings,
      verifiable: m[1] !== "x" && cost >= 4 && cost <= 31,
      params: { cost },
    };
  }
  m = /^\$(argon2(?:id|i|d))\$(?:v=(\d+)\$)?m=(\d+),t=(\d+),p=(\d+)(?:,[^$]*)?\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(s);
  if (m) {
    const [, alg, v, mm, tt, pp, saltText, hashB64] = m;
    const memory = Number(mm);
    const t = Number(tt);
    const p = Number(pp);
    let salt: Uint8Array;
    let hash: Uint8Array;
    try {
      salt = fromBase64(saltText);
      hash = fromBase64(hashB64);
    } catch {
      return { error: "The salt or hash part of this argon2 string is not valid Base64." };
    }
    const notes: string[] = [];
    const warnings: string[] = [];
    if (alg !== "argon2id") notes.push(`${alg} is a valid variant, but RFC 9106 and OWASP recommend argon2id for passwords.`);
    if (memory * t < 19456 * 2) warnings.push(`Below OWASP's minimum for argon2id (19 MiB with 2 passes, or an equivalent trade of memory for passes).`);
    if (v && v !== "19") notes.push(`Version ${v} is unusual; current libraries write v=19 (0x13).`);
    if (!v) notes.push("No version field: this is the old argon2 1.0 (0x10) format.");
    return {
      algorithm: alg as Decoded["algorithm"],
      rows: [
        ["Algorithm", alg],
        ["Version", v ? `${v} (0x${Number(v).toString(16)})` : "10 (0x10), implied"],
        ["Memory", `${memory.toLocaleString("en")} KiB (${mib(memory)})`],
        ["Passes", String(t)],
        ["Parallelism", plural(p, "lane")],
        ["Salt", `${saltText} (${salt.length} bytes)`],
        ["Hash", `${hash.length} bytes`],
      ],
      notes,
      warnings,
      verifiable: v === "19" && memory <= MAX_KIB,
      params: { m: memory, t, p },
      salt,
      hash,
    };
  }
  m = /^\$scrypt\$ln=(\d+),r=(\d+),p=(\d+)\$([A-Za-z0-9+/.]+)\$([A-Za-z0-9+/.]+)$/.exec(s);
  if (m) {
    const ln = Number(m[1]);
    const r = Number(m[2]);
    const p = Number(m[3]);
    let salt: Uint8Array;
    let hash: Uint8Array;
    try {
      salt = b64(m[4]);
      hash = b64(m[5]);
    } catch {
      return { error: "The salt or hash part of this scrypt string is not valid Base64." };
    }
    const bytes = 128 * r * 2 ** ln;
    const warnings = 2 ** ln * r * p < 2 ** 17 * 8 ? ["Below OWASP's minimum for scrypt (N = 2^17, r = 8, p = 1)."] : [];
    return {
      algorithm: "scrypt",
      rows: [
        ["Algorithm", "scrypt (passlib / PHC form)"],
        ["N", `2^${ln} = ${(2 ** ln).toLocaleString("en")}`],
        ["Block size r", String(r)],
        ["Parallelism p", String(p)],
        ["Memory", `about ${mib(bytes / 1024)}`],
        ["Salt", `${m[4]} (${salt.length} bytes)`],
        ["Hash", `${hash.length} bytes`],
      ],
      notes: [],
      warnings,
      verifiable: ln >= 1 && ln <= 30 && bytes / 1024 <= MAX_KIB,
      params: { ln, r, p },
      salt,
      hash,
    };
  }
  m = /^\$(1|5|6)\$(?:rounds=(\d+)\$)?([^$]{0,16})\$([./A-Za-z0-9]+)$/.exec(s);
  if (m) {
    const name = { "1": "md5crypt", "5": "sha256crypt", "6": "sha512crypt" }[m[1]]!;
    const rows: [string, string][] = [["Algorithm", `${name} ($${m[1]}$)`]];
    if (m[1] !== "1") rows.push(["Rounds", m[2] ?? "5000 (default)"]);
    rows.push(["Salt", m[3]]);
    const notes = ["Collet decodes this format but cannot check a password against it."];
    const warnings = m[1] === "1" ? ["md5crypt is fast to brute-force. Replace it."] : [];
    return { algorithm: "other", rows, notes, warnings, verifiable: false };
  }
  m = /^(?:\$pbkdf2-(sha1|sha256|sha512)\$(\d+)\$|pbkdf2_(sha1|sha256)\$(\d+)\$)/.exec(s);
  if (m) {
    const hashName = (m[1] ?? m[3]).toUpperCase().replace("SHA", "SHA-");
    return {
      algorithm: "other",
      rows: [["Algorithm", `PBKDF2-HMAC-${hashName} (${m[1] ? "passlib" : "Django"} form)`], ["Iterations", Number(m[2] ?? m[4]).toLocaleString("en")]],
      notes: ["Collet decodes this format but cannot check a password against it."],
      verifiable: false,
    };
  }
  if (/^\$y\$/.test(s)) return { algorithm: "other", rows: [["Algorithm", "yescrypt ($y$), the default on recent Linux distributions"]], notes: ["Collet decodes this format but cannot check a password against it."], verifiable: false };
  if (/^\$7\$/.test(s)) return { algorithm: "other", rows: [["Algorithm", "scrypt in libsodium's $7$ form"]], notes: ["Collet decodes this format but cannot check a password against it."], verifiable: false };
  if (!s) return { error: "Paste a password hash, such as one starting with $2b$, $argon2id$ or $scrypt$." };
  if (/^\$2[abxy]\$/.test(s)) return { error: `This looks like bcrypt but is ${s.length} characters; a bcrypt hash is exactly 60.` };
  if (/^\$argon2/.test(s)) return { error: "This looks like argon2 but the parameters are not in the form m=…,t=…,p=…." };
  return { error: "Not a password hash format Collet knows: bcrypt ($2b$), argon2 ($argon2id$), scrypt ($scrypt$), crypt ($1$, $5$, $6$, $y$) or PBKDF2." };
}

const table = (rows: [string, string][]) => {
  const w = Math.max(...rows.map(([k]) => k.length)) + 2;
  return rows.map(([k, v]) => k.padEnd(w) + v).join("\n");
};

function decodeOp(text: string): Result {
  const d = decode(text);
  if ("error" in d) return fail(d.error);
  return ok(table(d.rows), { notes: d.notes, warnings: d.warnings, stats: [["Can verify here", d.verifiable ? "yes" : "no"]] });
}

/** bcrypt uses the first 72 bytes and hash-wasm refuses more, so cut as other libraries do. */
function bcryptPassword(pw: string, warnings: string[]) {
  const b = utf8(pw);
  if (b.length <= 72) return b;
  warnings.push(`bcrypt uses only the first 72 bytes of a password; the other ${b.length - 72} were ignored, as every bcrypt library does.`);
  return b.subarray(0, 72);
}

async function verifyOp(text: string, o: Opts): Promise<Result> {
  const d = decode(text);
  if ("error" in d) return fail(d.error);
  if (!d.verifiable) return fail(`Collet cannot check a password against this ${d.rows[0][1]} hash.`, { hint: "Switch to Decode to see its parameters." });
  const pw = String(o.password ?? "");
  if (!pw) return fail("Type the password to check in the Password field.");
  const h = await import("hash-wasm");
  const notes = [...d.notes];
  const warnings = [...(d.warnings ?? [])];
  let match: boolean;
  const s = text.trim();
  try {
    if (d.algorithm === "bcrypt") match = await h.bcryptVerify({ password: bcryptPassword(pw, warnings), hash: s });
    else if (d.algorithm === "scrypt") {
      const p = d.params!;
      const got = await h.scrypt({ password: pw, salt: d.salt!, costFactor: 2 ** p.ln, blockSize: p.r, parallelism: p.p, hashLength: d.hash!.length, outputType: "binary" });
      match = got.every((x, i) => x === d.hash![i]);
    } else match = await h.argon2Verify({ password: pw, hash: s });
  } catch (e) {
    // hash-wasm rejects parameters it cannot run, such as an argon2 salt under 8 bytes
    return fail(`This hash could not be checked: ${(e as Error).message}.`);
  }
  const head = match ? "Match: this password produces the hash." : "No match: this password does not produce the hash.";
  return ok(`${head}\n\n${table(d.rows)}`, { notes, warnings, stats: [["Result", match ? "match" : "no match"]] });
}

function parseParams(text: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of text.split(/[,\s]+/).filter(Boolean)) {
    const m = /^([A-Za-z]+)\s*=\s*(\d+)$/.exec(part) ?? (/^\d+$/.test(part) ? ["", "cost", part] : null);
    if (!m) throw new Error(`“${part}” is not name=number`);
    out[m[1].toLowerCase()] = Number(m[2]);
  }
  return out;
}

async function hashOp(o: Opts): Promise<Result> {
  const pw = String(o.password ?? "");
  if (!pw) return fail("Type the password to hash in the Password field.");
  let p: Record<string, number>;
  try {
    p = parseParams(String(o.params ?? ""));
  } catch (e) {
    return fail(`Parameters: ${(e as Error).message}. Examples: 12 for bcrypt, m=19456,t=2,p=1 for argon2id, ln=17,r=8,p=1 for scrypt.`);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const h = await import("hash-wasm");
  const alg = String(o.algorithm ?? "argon2id");
  const notes: string[] = [];
  const warnings: string[] = [];
  let out: string;
  if (alg === "bcrypt") {
    const cost = p.cost ?? 12;
    if (!Number.isInteger(cost) || cost < 4 || cost > 20) return fail("bcrypt cost must be from 4 to 20 here (each step doubles the time; 20 takes minutes).");
    out = (await h.bcrypt({ password: bcryptPassword(pw, warnings), salt, costFactor: cost, outputType: "encoded" })).replace(/^\$2a\$/, "$2b$");
  } else if (alg === "scrypt") {
    const ln = p.ln ?? (p.n ? Math.log2(p.n) : 17);
    const r = p.r ?? 8;
    const par = p.p ?? 1;
    if (!Number.isInteger(ln) || ln < 1 || ln > 30) return fail("scrypt N must be a power of two from 2^1 to 2^30 (give ln=17 or N=131072).");
    if (r < 1 || par < 1) return fail("scrypt r and p must be at least 1.");
    if ((128 * r * 2 ** ln) / 1024 > MAX_KIB) return fail("These scrypt settings need more than 1 GiB of memory. Lower ln or r.");
    const hash = await h.scrypt({ password: pw, salt, costFactor: 2 ** ln, blockSize: r, parallelism: par, hashLength: 32, outputType: "binary" });
    out = `$scrypt$ln=${ln},r=${r},p=${par}$${toBase64(salt, false, false)}$${toBase64(hash, false, false)}`;
  } else {
    const m = p.m ?? 19456;
    const t = p.t ?? 2;
    const par = p.p ?? 1;
    if (m > MAX_KIB) return fail("argon2 memory above 1 GiB (m=1048576) is not offered here: the browser tab may run out of memory.");
    if (t < 1 || par < 1 || m < 8 * par) return fail("argon2 needs t of at least 1, p of at least 1 and m of at least 8 × p KiB.");
    out = await h.argon2id({ password: pw, salt, iterations: t, parallelism: par, memorySize: m, hashLength: 32, outputType: "encoded" });
  }
  const d = decode(out);
  if (!("error" in d)) {
    notes.push(...d.notes);
    warnings.push(...(d.warnings ?? []));
  }
  notes.push("A new random salt is used each time, so the hash changes on every run. That is expected.");
  return ok(out, { notes, warnings, stats: [["Algorithm", alg]], filename: "hash.txt" });
}

export const ops: Record<string, Op> = {
  decode: { label: "Decode a password hash", in: "text", out: "text", cost: "live", run: async (i) => decodeOp(await asText(i)) },
  verify: { label: "Check a password against a hash", in: "text", out: "text", cost: "run", run: async (i, o) => verifyOp(await asText(i), o) },
  hash: { label: "Hash a password", in: "none", out: "text", cost: "run", run: (_i, o) => hashOp(o) },
};
