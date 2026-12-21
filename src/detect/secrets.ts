// Rules for text that looks like a live credential. The list is short and will miss things;
// every message built on it says "found by these rules", never "safe".

export interface Finding {
  rule: string;
  label: string;
  start: number;
  end: number;
}

interface Rule {
  id: string;
  label: string;
  re: RegExp;
  /** Capture group holding the secret itself; 0 for the whole match. */
  group?: number;
  /** Minimum Shannon entropy in bits per character for the secret part. */
  entropy?: number;
}

const RULES: Rule[] = [
  { id: "private-key", label: "Private key", re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----(?:[^-]|-(?!----)){0,16384}-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g },
  { id: "aws-key-id", label: "AWS access key ID", re: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g },
  { id: "aws-secret", label: "AWS secret access key", re: /aws_?secret_?access_?key["']?\s*[:=]\s*["']?([A-Za-z0-9/+=]{40})/gi, group: 1 },
  { id: "github", label: "GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{60,255})\b/g },
  { id: "gitlab", label: "GitLab token", re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { id: "slack", label: "Slack token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g },
  { id: "slack-webhook", label: "Slack webhook URL", re: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g },
  { id: "stripe", label: "Stripe key", re: /\b[rs]k_(?:live|test)_[A-Za-z0-9]{20,}\b/g },
  { id: "google", label: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: "anthropic", label: "Anthropic API key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { id: "openai", label: "OpenAI API key", re: /\bsk-(?!ant-)(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g },
  { id: "npm", label: "npm token", re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { id: "jwt", label: "JSON Web Token", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { id: "bearer", label: "Bearer token", re: /\bAuthorization:\s*Bearer\s+([A-Za-z0-9._~+/=-]{16,})/gi, group: 1 },
  { id: "basic", label: "Basic auth credentials", re: /\bAuthorization:\s*Basic\s+([A-Za-z0-9+/=]{8,})/gi, group: 1 },
  { id: "url-credentials", label: "Password in a URL", re: /\b[a-z][a-z0-9+.-]{0,30}:\/\/[^/\s:@]{1,256}:([^/\s@]{1,256})@/gi, group: 1 },
  {
    id: "assignment",
    label: "Secret-looking value",
    // Anchored on the keyword, not on a name prefix: a leading [\w.-]* run backtracks quadratically over text like "a.a.a.…".
    re: /(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|client[_-]?secret|access[_-]?key|private[_-]?key)[\w.-]{0,48}["']?\s*[:=]\s*["']?([^\s"',;]{8,})/gi,
    group: 1,
    entropy: 3,
  },
];

function entropy(s: string) {
  const counts = new Map<string, number>();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let e = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    e -= p * Math.log2(p);
  }
  return e;
}

export function scan(text: string): Finding[] {
  const out: Finding[] = [];
  for (const r of RULES) {
    r.re.lastIndex = 0;
    for (let m = r.re.exec(text); m; m = r.re.exec(text)) {
      const g = r.group ?? 0;
      const value = m[g];
      if (!value) continue;
      if (r.entropy && entropy(value) < r.entropy) continue;
      const start = m.index + m[0].indexOf(value);
      const end = start + value.length;
      if (out.some((f) => start < f.end && end > f.start)) continue;
      out.push({ rule: r.id, label: r.label, start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Replaces each finding with a marker naming what was removed. */
export function redact(text: string, findings = scan(text)): string {
  let out = "";
  let at = 0;
  for (const f of findings) {
    out += text.slice(at, f.start) + `[REDACTED ${f.label}]`;
    at = f.end;
  }
  return out + text.slice(at);
}
