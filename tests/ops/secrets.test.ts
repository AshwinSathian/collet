import { describe, expect, it } from "vitest";
import { redact, scan } from "../../src/detect/secrets";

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
