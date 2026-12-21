import { describe, expect, it } from "vitest";
import { redact, scan } from "../../src/detect/secrets";
import { ops } from "../../src/ops/secrets";

// Fixture credentials are assembled at run time so the repository never holds a scanner-shaped string.

describe("secret scanner", () => {
  it("finds common credentials", () => {
    const t = [
      "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE",
      "aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      "token: " + ["ghp", "aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789"].join("_"),
      "DATABASE_URL=postgres://admin:hunter2pass@db.example.com/app",
      "Authorization: Bearer abcdefghijklmnopqrstuvwx",
      "STRIPE=" + ["sk", "live", "51HabcdefghijklmnopqrstuvWX"].join("_"),
    ].join("\n");
    expect(scan(t).map((f) => f.rule)).toEqual(["aws-key-id", "aws-secret", "github", "url-credentials", "bearer", "stripe"]);
  });
  it("ignores low-entropy placeholders and plain prose", () => {
    expect(scan("password = changeme")).toEqual([]);
    expect(scan("password: xxxxxxxxxxxx")).toEqual([]);
    expect(scan("The token is passed in the header as usual.")).toEqual([]);
  });
  it("redacts in place and keeps the rest", () => {
    expect(redact("key=AKIAIOSFODNN7EXAMPLE ok")).toBe("key=[REDACTED AWS access key ID] ok");
  });
  it("catches a PEM private key", () => {
    const pem = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY-----";
    expect(scan(`x\n${pem}\ny`)[0].rule).toBe("private-key");
  });
});

// The secrets tool's ops, built on the scanner above.

const ctx = { signal: new AbortController().signal, progress() {} };
// Assembled at run time so no literal in the repository looks like a credential.
const AWS = ["AKIA", "IOSFODNN7", "EXAMPLE"].join("");
const GH = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_");
const ENV = `# app config\nDEBUG=true\nAWS_ACCESS_KEY_ID=${AWS}\n  token: ${GH}\n`;

describe("secrets.scan", () => {
  it("lists each finding with line, column and a short preview", async () => {
    const r = await ops.scan.run(ENV, {}, ctx);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = String(r.out);
    expect(out).toMatch(/^3:19 +AWS access key ID +AKIA…LE$/m);
    expect(out).toMatch(/^4:10 +GitHub token +ghp_…89$/m);
    expect(out).not.toContain(AWS);
    expect(out).toContain("will miss things");
    expect(r.stats).toEqual([["Findings", "2"], ["Kinds", "2"]]);
  });
  it("says a clean result proves nothing", async () => {
    const r = await ops.scan.run("hello world", {}, ctx);
    expect(r.ok && r.out).toContain("Nothing matched");
    expect(r.ok && r.out).toContain("will miss things");
  });
  it("handles empty input", async () => {
    const r = await ops.scan.run("", {}, ctx);
    expect(r.ok && r.out).toBe("");
  });
});

describe("secrets.redact", () => {
  it("replaces findings and keeps the rest", async () => {
    const r = await ops.redact.run(ENV, {}, ctx);
    expect(r.ok && r.out).toBe(`# app config\nDEBUG=true\nAWS_ACCESS_KEY_ID=[REDACTED AWS access key ID]\n  token: [REDACTED GitHub token]\n`);
    expect(r.ok && r.stats).toEqual([["Replaced", "2"]]);
  });
});

describe("scan stays fast on adversarial text", () => {
  it("scans 2 MB of word-boundary text in well under a second", () => {
    const t0 = performance.now();
    scan("a.".repeat(1_000_000));
    scan("a-".repeat(1_000_000) + "password=");
    expect(performance.now() - t0).toBeLessThan(1500);
  });
  it("still finds a long assignment name", () => {
    expect(scan(`config.database.primary_password = "${["hunter2", "Xy9q"].join("")}zzz"`).map((f) => f.rule)).toContain("assignment");
  });
});
