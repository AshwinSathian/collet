import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ops } from "../../src/ops/keys";

const ctx = { signal: new AbortController().signal, progress() {} };
const gen = (o: Record<string, string>) => ops.generate.run("", { format: "pem", ...o }, ctx);
const blocks = (s: string) => s.match(/-----BEGIN [A-Z ]+-----[\s\S]+?-----END [A-Z ]+-----/g) ?? [];
const hasSsh = spawnSync("ssh-keygen", ["-?"]).error === undefined;

describe("keys.generate", () => {
  for (const algorithm of ["rsa-2048", "p256", "p384", "ed25519"]) {
    it(`${algorithm}: PKCS#8 and SPKI that Node reads and that sign and verify`, async () => {
      const r = await gen({ algorithm, comment: "me@host" });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const [priv, pub] = blocks(String(r.out)) as [string, string];
      const msg = Buffer.from("collet");
      const algo = algorithm === "ed25519" ? null : "sha256";
      expect(verify(algo, msg, createPublicKey(pub), sign(algo, msg, createPrivateKey(priv)))).toBe(true);
      const line = String(r.out).trim().split("\n").at(-1)!;
      expect(line).toMatch(/^(ssh-rsa|ecdsa-sha2-nistp256|ecdsa-sha2-nistp384|ssh-ed25519) AAAA[A-Za-z0-9+/=]+ me@host$/);
      expect(r.stats?.map(([k]) => k)).toEqual(["Key", "JWK thumbprint", "OpenSSH fingerprint"]);
    });
  }

  it("X25519 has no OpenSSH form", async () => {
    const r = await gen({ algorithm: "x25519" });
    expect(r.ok && blocks(String(r.out)).length).toBe(2);
    expect(r.ok && r.out).not.toContain("ssh-");
    expect(await gen({ algorithm: "x25519", format: "openssh" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("no X25519") } });
  });

  it("JWK output holds matching private and public keys with the thumbprint as kid", async () => {
    const r = await gen({ algorithm: "p256", format: "jwk" });
    const j = JSON.parse(r.ok ? String(r.out) : "{}");
    expect(j.private.d).toBeTruthy();
    expect(j.public.d).toBeUndefined();
    expect(j.public.x).toBe(j.private.x);
    expect(j.public.kid).toBe(r.ok && r.stats?.[1][1]);
  });

  it("rejects an unknown type and a multi-line comment", async () => {
    expect(await gen({ algorithm: "dsa" })).toMatchObject({ ok: false });
    expect(await gen({ algorithm: "ed25519", comment: "a\nb" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("one line") } });
  });

  it.skipIf(!hasSsh)("OpenSSH private keys load in ssh-keygen, which derives the same public line and fingerprint", async () => {
    const dir = mkdtempSync(join(tmpdir(), "collet-keys-"));
    for (const algorithm of ["rsa-2048", "p256", "p384", "ed25519"]) {
      const r = await gen({ algorithm, format: "openssh", comment: "test" });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      const [priv] = blocks(String(r.out));
      const pubLine = String(r.out).trim().split("\n").at(-1)!;
      const file = join(dir, algorithm);
      writeFileSync(file, priv + "\n");
      chmodSync(file, 0o600);
      const y = spawnSync("ssh-keygen", ["-y", "-f", file], { encoding: "utf8" });
      expect(y.stderr).toBe("");
      expect(y.stdout.trim().split(" ").slice(0, 2)).toEqual(pubLine.split(" ").slice(0, 2));
      writeFileSync(file + ".pub", pubLine + "\n");
      const l = spawnSync("ssh-keygen", ["-l", "-f", file + ".pub"], { encoding: "utf8" });
      expect(l.stdout).toContain(r.stats!.find(([k]) => k === "OpenSSH fingerprint")![1]);
    }
  });
});
