// Runs ship.mjs against a pretend wrangler and a local site, so nothing real is touched.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "vitest";
import { fileURLToPath } from "node:url";

const SHIP = fileURLToPath(new URL("../../scripts/ship.mjs", import.meta.url));

// "deploy" copies dist/ to live/ unless told to misbehave. Every call is written to calls.
const FAKE = `#!/usr/bin/env node
const fs = require("node:fs"), [, , , , ...args] = process.argv, mode = process.env.MODE;
fs.appendFileSync("calls", args.join(" ") + "\\n");
const version = () => fs.readFileSync("version", "utf8");
if (args[0] === "deployments") {
  if (mode === "never deployed") process.exit(1);
  if (mode === "overtaken" && fs.existsSync("live/seen")) fs.writeFileSync("version", "theirs");
  if (version() === "new") fs.writeFileSync("live/seen", "");
  console.log(JSON.stringify({ versions: [{ version_id: version(), percentage: 100 }] }));
}
if (args[0] === "deploy") {
  if (mode === "refused") process.exit(1);
  if (mode !== "stale" && mode !== "overtaken") fs.cpSync("dist", "live", { recursive: true });
  if (mode === "broken asset") fs.rmSync("live/app.js");
  fs.writeFileSync("version", "new");
}
`;

async function ship(mode) {
  const dir = mkdtempSync(join(tmpdir(), "ship-"));
  mkdirSync(join(dir, "dist"));
  mkdirSync(join(dir, "live"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "version"), "old");
  for (const page of ["index.html", ...["json.html", "pipe.html"]]) writeFileSync(join(dir, "dist", page), '<script src="/app.js"></script>');
  writeFileSync(join(dir, "dist/app.js"), "1");
  writeFileSync(join(dir, "bin/npx"), FAKE);
  chmodSync(join(dir, "bin/npx"), 0o755);
  const site = createServer((req, res) => {
    const path = req.url.split("?")[0];
    const file = [path === "/" ? "/index.html" : path, `${path}.html`].map((f) => join(dir, "live", f)).find(existsSync);
    res.writeHead(file ? 200 : 404).end(file && readFileSync(file));
  }).listen(0, "127.0.0.1");
  await once(site, "listening");
  const env = { ...process.env, MODE: mode, SHIP_WAIT: "0", SHIP_SITE: `http://127.0.0.1:${site.address().port}`, PATH: join(dir, "bin") + delimiter + process.env.PATH };
  const [code] = await once(spawn(process.execPath, [SHIP], { cwd: dir, env, stdio: "ignore" }), "exit");
  site.close();
  const calls = readFileSync(join(dir, "calls"), "utf8");
  rmSync(dir, { recursive: true });
  return { code, tried: /^deploy$/m.test(calls), rollback: calls.match(/^rollback (\S+) --yes/m)?.[1] };
}

test("a good deploy stays", async () => assert.deepEqual(await ship("good"), { code: 0, tried: true, rollback: undefined }), 30_000);
test("a site that still serves the old build is rolled back", async () => assert.deepEqual(await ship("stale"), { code: 1, tried: true, rollback: "old" }), 30_000);
test("a page whose script is missing is rolled back", async () => assert.deepEqual(await ship("broken asset"), { code: 1, tried: true, rollback: "old" }), 30_000);
test("someone else's newer deploy is left alone", async () => assert.deepEqual(await ship("overtaken"), { code: 1, tried: true, rollback: undefined }), 30_000);
test("a refused deploy rolls nothing back", async () => assert.deepEqual(await ship("refused"), { code: 1, tried: true, rollback: undefined }), 30_000);
test("nothing is deployed when there is no version to go back to", async () => assert.deepEqual(await ship("never deployed"), { code: 1, tried: false, rollback: undefined }), 30_000);
