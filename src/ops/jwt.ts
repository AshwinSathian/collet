import type { Op, Opts, Result } from "../core/types";
import { asText, fail, ok } from "../core/types";
import { fromBase64, fromHex, utf8 } from "../core/bytes";
import { expiry, relTime, splitJwt } from "../detect/jwt";
import { KeyError, describeJwk, isPrivateJwk, publicJwk, readKeys, type Jwk } from "./jwk";

const TIME_CLAIMS: [string, string][] = [
  ["iat", "issued"],
  ["nbf", "valid from"],
  ["exp", "expires"],
  ["auth_time", "signed in"],
];

const HS_MIN: Record<string, number> = { HS256: 32, HS384: 48, HS512: 64 };

function localTime(ms: number) {
  return new Date(ms).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "long" });
}

/** Lines describing the time claims, and warnings for an expired or not-yet-valid token. */
function times(payload: unknown, now: number): { lines: string[]; warnings: string[] } {
  const lines: string[] = [];
  const warnings: string[] = [];
  if (!payload || typeof payload !== "object") return { lines, warnings };
  const p = payload as Record<string, unknown>;
  for (const [claim, label] of TIME_CLAIMS) {
    const v = p[claim];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      warnings.push(`“${claim}” should be a number of seconds since 1970 but is ${JSON.stringify(v)}.`);
      continue;
    }
    if (v > 1e11) warnings.push(`“${claim}” looks like milliseconds; JWT times are in seconds, so this date is far in the future.`);
    const ms = v * 1000;
    const iso = Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString().replace(".000Z", "Z") : "out of range";
    const rel = claim === "exp" ? expiry(v, now / 1000) : `${label} ${relTime(v - now / 1000)}`;
    lines.push(`// ${claim}: ${rel}`, `//   ${iso}`, `//   ${localTime(ms)}`);
  }
  if (typeof p.exp === "number" && p.exp * 1000 <= now) warnings.push(`Expired ${relTime(p.exp - now / 1000)}.`);
  if (typeof p.nbf === "number" && p.nbf * 1000 > now) warnings.push(`Not valid yet: becomes valid ${relTime(p.nbf - now / 1000)}.`);
  if (typeof p.iat === "number" && p.iat * 1000 > now + 60_000) warnings.push(`Issued in the future (${relTime(p.iat - now / 1000)}): check the issuer's clock.`);
  return { lines, warnings };
}

function parse(text: string) {
  const s = text.trim().replace(/^Bearer\s+/i, "");
  if (!s) return { error: fail("Paste a JWT: three Base64url parts separated by dots, starting with eyJ.") };
  const dots = s.split(".").length - 1;
  if (dots === 4) return { error: fail("This has five parts, so it is an encrypted JWE, not a signed JWT. Collet does not decrypt JWEs yet.") };
  if (dots !== 2) return { error: fail(`A JWT has three parts separated by dots; this has ${dots + 1}.`) };
  const bad = s.search(/[^A-Za-z0-9_.-]/);
  if (bad >= 0) return { error: fail(`“${s[bad]}” at position ${bad + 1} is not a Base64url character.`, { hint: "JWTs use - and _ instead of + and /, and no = padding." }) };
  const t = splitJwt(s);
  if (!t) return { error: fail("The header is not Base64url-encoded JSON, so this is not a JWT.") };
  return { token: s, t };
}

function render(t: NonNullable<ReturnType<typeof splitJwt>>, o: Opts, first: string[], extraNotes: string[] = [], extraWarnings: string[] = []): Result {
  const now = Date.now();
  const tm = times(t.payload, now);
  const notes = [...extraNotes];
  const warnings = [...extraWarnings];
  const alg = String(t.header.alg ?? "");
  if (!alg) warnings.push("The header has no “alg”.");
  if (alg.toLowerCase() === "none") warnings.push("alg is “none”: the token is unsigned and anyone can forge it. Never accept it.");
  warnings.push(...tm.warnings);
  if (typeof t.payload === "string") notes.push("The payload is not JSON; it is shown as text.");
  const header = JSON.stringify(t.header, null, 2);
  const payload = typeof t.payload === "string" ? t.payload : JSON.stringify(t.payload, null, 2);
  let sigBytes: number | null = null;
  try {
    sigBytes = fromBase64(t.parts[2] || "").length;
  } catch {
    warnings.push("The signature part is not valid Base64url: the token was probably cut short.");
  }
  const part = String(o.part ?? "all");
  const out =
    part === "payload"
      ? payload
      : part === "header"
        ? header
        : [...first, "// Header", header, "", "// Payload", payload, ...(tm.lines.length ? ["", "// Times: UTC, then this device's time zone", ...tm.lines] : []), "", sigBytes === null ? "// Signature: unreadable" : `// Signature: ${sigBytes} bytes`].join("\n");
  const stats: [string, string][] = [["Algorithm", alg || "none"]];
  if (typeof t.header.kid === "string") stats.push(["kid", t.header.kid]);
  return ok(out + "\n", { lang: "json", notes, warnings, stats });
}

function decode(text: string, o: Opts): Result {
  const p = parse(text);
  if (p.error) return p.error;
  return render(p.t, o, ["// Signature not checked: choose Verify.", ""]);
}

function secretBytes(s: string, enc: unknown): Uint8Array {
  try {
    if (enc === "base64") return fromBase64(s.trim());
    if (enc === "hex") return fromHex(s.trim());
  } catch (e) {
    throw new KeyError(`The secret is not valid ${enc === "hex" ? "hex" : "Base64"}: ${(e as Error).message}`);
  }
  return utf8(s);
}

/** A PEM block anywhere in the text, an OpenSSH public key line, or an RSA/EC/OKP JWK: never an HMAC secret. */
const looksAsymmetric = (t: string) =>
  /-----BEGIN [A-Z0-9 ]*(PUBLIC KEY|PRIVATE KEY|CERTIFICATE|CERTIFICATE REQUEST)-----/.test(t) ||
  /^\s*(ssh-(rsa|ed25519|dss)|ecdsa-sha2-|sk-(ssh|ecdsa)-)\S*\s+AAAA/m.test(t) ||
  /"kty"\s*:\s*"(RSA|EC|OKP)"/.test(t);

type JoseKey = CryptoKey | Uint8Array | ((h: { kid?: string; alg?: string }) => Promise<CryptoKey>);

/** The key for verifying (public) or signing (private), and what it is. */
async function keyFor(text: string, alg: string, use: "verify" | "sign", o: Opts): Promise<{ key: JoseKey; what: string; notes: string[]; warnings: string[] }> {
  const jose = await import("jose");
  const t = text.trim();
  if (!t) throw new KeyError(use === "verify" ? "Paste the key in the Key field: the shared secret for HS algorithms, or a public key, certificate, JWK or JWKS." : "Paste the signing key in the Key field: a secret for HS algorithms, otherwise a private key (PEM or JWK).");
  const notes: string[] = [];
  const warnings: string[] = [];
  if (alg.startsWith("HS")) {
    if (looksAsymmetric(t)) throw new KeyError(`${alg} uses a shared secret, but the Key field holds a public or private key. A token whose header says HS but is checked with a public key is a known attack (algorithm confusion).`);
    let bytes: Uint8Array;
    if (t.startsWith("{")) {
      const [k] = await readKeys(t);
      if (k.jwk.kty !== "oct" || typeof k.jwk.k !== "string") throw new KeyError("An HS algorithm needs an oct JWK (with a “k” member).");
      bytes = fromBase64(k.jwk.k);
    } else bytes = secretBytes(text, o.secretEnc);
    if (bytes.length < HS_MIN[alg]) warnings.push(`The secret is ${bytes.length} bytes. RFC 7518 requires at least ${HS_MIN[alg]} bytes for ${alg}; a short secret can be guessed offline.`);
    return { key: bytes, what: `a ${bytes.length}-byte secret`, notes, warnings };
  }
  if (t.startsWith("{")) {
    let v: { keys?: Jwk[] };
    try {
      v = JSON.parse(t);
    } catch (e) {
      throw new KeyError(`The key starts with “{” but is not valid JSON: ${(e as Error).message}`);
    }
    if (Array.isArray(v.keys)) {
      if (use === "sign") throw new KeyError("To sign, paste one private JWK, not a set.");
      const set = jose.createLocalJWKSet({ keys: v.keys.filter((k) => k && k.kty !== "oct").map((k) => publicJwk(k)) as never });
      return { key: set as unknown as JoseKey, what: `the JWK set (${v.keys.length} keys)`, notes, warnings };
    }
  }
  if (t.startsWith("-----BEGIN CERTIFICATE-----") && use === "verify") {
    try {
      return { key: await jose.importX509(t, alg), what: "the certificate's public key", notes, warnings };
    } catch (e) {
      throw new KeyError(`This certificate's key does not fit ${alg}: ${(e as Error).message}`);
    }
  }
  const [item] = await readKeys(t);
  let j = item.jwk;
  if (use === "sign" && !isPrivateJwk(j)) throw new KeyError("Signing needs a private key; this is a public key.");
  if (use === "verify" && isPrivateJwk(j)) {
    notes.push("Verified with the public half of the private key you pasted. Verifying needs only the public key.");
    j = publicJwk(j);
  }
  try {
    const key = (await jose.importJWK({ ...j, alg: undefined, use: undefined, key_ops: undefined } as never, alg)) as CryptoKey;
    return { key, what: `the ${describeJwk(j)}`, notes, warnings };
  } catch (e) {
    throw new KeyError(`This ${describeJwk(j)} cannot be used with ${alg}: ${(e as Error).message}`);
  }
}

const joseMessage = (e: unknown, alg: string) => {
  const code = (e as { code?: string }).code;
  if (code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED") return "The signature does not match this key. Either the token was changed or it was signed with a different key.";
  if (code === "ERR_JWKS_NO_MATCHING_KEY") return "No key in the JWK set matches this token's kid and algorithm.";
  if (code === "ERR_JWKS_MULTIPLE_MATCHING_KEYS") return "More than one key in the JWK set matches; add a kid to the token header.";
  if (code === "ERR_JOSE_ALG_NOT_ALLOWED" || code === "ERR_JOSE_NOT_SUPPORTED") return `${alg} is not supported here.`;
  return `Could not verify: ${(e as Error).message}`;
};

async function verify(text: string, o: Opts): Promise<Result> {
  const p = parse(text);
  if (p.error) return p.error;
  const alg = String(p.t.header.alg ?? "");
  if (!alg || alg.toLowerCase() === "none") return fail("This token's alg is “none”: it has no signature to check. Reject it.");
  try {
    const { key, what, notes, warnings } = await keyFor(String(o.key ?? ""), alg, "verify", o);
    const { compactVerify } = await import("jose");
    try {
      await compactVerify(p.token, key as never, { algorithms: [alg] });
    } catch (e) {
      return fail(joseMessage(e, alg), { hint: "Check that the key is the one the issuer signs with, and that the token was copied whole." });
    }
    const timeNotes = times(p.t.payload, Date.now()).warnings;
    const head = timeNotes.length ? `// Signature valid (${alg}, checked with ${what}), but see the notes about its times.` : `// Signature valid (${alg}, checked with ${what}).`;
    return render(p.t, o, [head, ""], notes, warnings);
  } catch (e) {
    if (e instanceof KeyError) return fail(e.message, e.hint ? { hint: e.hint } : {});
    throw e;
  }
}

async function sign(text: string, o: Opts): Promise<Result> {
  const src = text.trim();
  if (!src) return fail("Type the payload as a JSON object, for example {\"sub\": \"123\", \"exp\": 1767225600}.");
  let payload: unknown;
  try {
    payload = JSON.parse(src);
  } catch (e) {
    return fail(`The payload is not valid JSON: ${(e as Error).message}`);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return fail("The payload must be a JSON object, like {\"sub\": \"123\"}.");
  const alg = String(o.alg ?? "HS256");
  try {
    const { key, what, notes, warnings } = await keyFor(String(o.key ?? ""), alg, "sign", o);
    const { SignJWT } = await import("jose");
    const header: Record<string, string> = { alg, typ: "JWT" };
    if (typeof o.kid === "string" && o.kid.trim()) header.kid = o.kid.trim();
    let token: string;
    try {
      token = await new SignJWT(payload as Record<string, unknown>).setProtectedHeader(header as never).sign(key as never);
    } catch (e) {
      return fail(`Could not sign with ${what}: ${(e as Error).message}`);
    }
    const tm = times(payload, Date.now());
    if (!("exp" in payload)) warnings.push("The payload has no “exp”, so this token never expires.");
    return ok(token, { notes, warnings: [...warnings, ...tm.warnings], stats: [["Algorithm", alg], ["Length", `${token.length} characters`]], filename: "token.jwt" });
  } catch (e) {
    if (e instanceof KeyError) return fail(e.message, e.hint ? { hint: e.hint } : {});
    throw e;
  }
}

export const ops: Record<string, Op> = {
  decode: { label: "Decode JWT", in: "text", out: "text", cost: "live", run: async (i, o) => decode(await asText(i), o) },
  verify: { label: "Verify JWT signature", in: "text", out: "text", cost: "live", run: async (i, o) => verify(await asText(i), o) },
  sign: { label: "Sign JWT", in: "text", out: "text", cost: "live", run: async (i, o) => sign(await asText(i), o) },
};
