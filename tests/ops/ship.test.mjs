// Runs ship.mjs against a pretend wrangler and a local site, so nothing real is touched.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "vitest";
import { fileURLToPath } from "node:url";

const SHIP = fileURLToPath(new URL("../../scripts/ship.mjs", import.meta.url));

// "versions" lists what was deployed, newest first. "deploy" copies dist/ to live/ unless told to misbehave, and someone
// else may deploy just before or just after it. Every call is written to calls.
const FAKE = `#!/usr/bin/env node
const fs = require("node:fs"), args = process.argv.slice(4), mode = process.env.MODE;
fs.appendFileSync("calls", args.join(" ") + "\\n");
const versions = JSON.parse(fs.readFileSync("versions", "utf8"));
const add = (id, message) => { versions.unshift({ id, message }); fs.writeFileSync("versions", JSON.stringify(versions)); };
if (args[0] === "deployments") {
  if (mode === "never deployed") process.exit(1);
  console.log(JSON.stringify(versions.map((v, i) => ({ created_on: new Date(1e12 - i), versions: [{ version_id: v.id }] })).reverse()));
}
if (args[0] === "versions") console.log(JSON.stringify({ annotations: { "workers/message": versions.find((v) => v.id === args[2]).message } }));
if (args[0] === "deploy") {
  if (mode.includes("theirs first")) add("theirs");
  if (mode.includes("refused")) process.exit(1);
  if (!mode.includes("stale")) fs.cpSync("dist", "live", { recursive: true });
  if (mode.includes("broken asset")) fs.rmSync("live/app.js");
  add("ours", args[args.indexOf("--message") + 1]);
  if (mode.includes("theirs last")) add("theirs");
}
`;

async function ship(mode) {
  const dir = mkdtempSync(join(tmpdir(), "ship-"));
  mkdirSync(join(dir, "dist"));
  mkdirSync(join(dir, "live"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "versions"), '[{"id":"old"},{"id":"older"}]');
  writeFileSync(join(dir, "calls"), "");
  for (const page of ["index.html", ...["json.html", "pipe.html"]]) writeFileSync(join(dir, "dist", page), '<script src="/app.js"></script>');
  writeFileSync(join(dir, "dist/app.js"), "1");
  writeFileSync(join(dir, "bin/npx"), FAKE);
  chmodSync(join(dir, "bin/npx"), 0o755);
  const site = createServer((req, res) => {
    if (mode === "cut off" && existsSync(join(dir, "live/build.txt"))) return req.socket.destroy();
    const path = req.url.split("?")[0];
    const file = [path === "/" ? "/index.html" : path, `${path}.html`].map((f) => join(dir, "live", f)).find(existsSync);
    res.writeHead(file ? 200 : 404).end(file && readFileSync(file));
  }).listen(0, "127.0.0.1");
  await once(site, "listening");
  const env = { ...process.env, MODE: mode, SHIP_WAIT: "0", SHIP_SITE: `http://127.0.0.1:${site.address().port}`, PATH: join(dir, "bin") + delimiter + process.env.PATH };
  if (mode === "unreachable") site.close();
  const [code] = await once(spawn(process.execPath, [SHIP], { cwd: dir, env, stdio: "ignore" }), "exit");
  site.close();
  const calls = readFileSync(join(dir, "calls"), "utf8");
  rmSync(dir, { recursive: true });
  return { code, tried: /^deploy /m.test(calls), rollback: calls.match(/^rollback (\S+) --yes/m)?.[1] };
}

const cases = {
  "a good deploy stays": ["good", 0, true],
  "a site that still serves the old build is rolled back": ["stale", 1, true, "old"],
  "a page whose script is missing is rolled back": ["broken asset", 1, true, "old"],
  "a deploy that landed while this one was uploading is what it goes back to": ["stale, theirs first", 1, true, "theirs"],
  "someone else's newer deploy is left alone": ["stale, theirs last", 1, true],
  "a refused deploy rolls nothing back": ["refused", 1, true],
  "a refused deploy does not undo someone else's": ["refused, theirs first", 1, true],
  "a network that fails after the deploy rolls nothing back": ["cut off", 1, true],
  "nothing is deployed when this machine cannot reach the site": ["unreachable", 1, false],
  "nothing is deployed when there is no version to go back to": ["never deployed", 1, false],
};
for (const [name, [mode, code, tried, rollback]] of Object.entries(cases)) test(name, async () => assert.deepEqual(await ship(mode), { code, tried, rollback }), 30_000);

// A checkout on an unmerged branch with an unsaved edit. The pretend npm, npx and node write down which commit's files they ran on.
function shipCopy(mode) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "ship-"))), work = join(dir, "work"), log = join(dir, "log");
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: work, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  for (const d of ["work/scripts", "bin"]) mkdirSync(join(dir, d), { recursive: true });
  for (const cmd of ["npm", "npx", "node"]) {
    writeFileSync(join(dir, "bin", cmd), `#!/bin/bash\necho "${cmd} $* on $(cat which)" >> "${log}"\n[ "$MODE" != failing ] || [ "$*" != "test" ]\n`);
    chmodSync(join(dir, "bin", cmd), 0o755);
  }
  copyFileSync(fileURLToPath(new URL("../../scripts/ship.sh", import.meta.url)), join(work, "scripts/ship.sh"));
  writeFileSync(join(work, "which"), "main");
  git("init", "-b", "main");
  git("add", "-A");
  git("commit", "-m", "main");
  git("remote", "add", "origin", work);
  git("checkout", "-b", "wip");
  git("commit", "--allow-empty", "-m", "unmerged");
  writeFileSync(join(work, "which"), "unsaved");
  const { status, stdout } = spawnSync("bash", ["scripts/ship.sh"], { cwd: work, encoding: "utf8", env: { ...env, MODE: mode, PATH: join(dir, "bin") + delimiter + env.PATH } });
  const ran = readFileSync(log, "utf8").trim().split("\n"), copies = git("worktree", "list").trim().split("\n").length - 1;
  rmSync(dir, { recursive: true });
  return { status, stdout, ran, copies };
}
test("origin/main ships, not the branch or the unsaved edit here, and the note names both", () => {
  const { status, stdout, ran, copies } = shipCopy("good");
  assert.equal(status, 0);
  assert.deepEqual(ran.filter((l) => !l.endsWith(" on main")), []);
  assert.match(ran.join("\n"), /^npm ci on[^]*^node .*ship\.mjs/m);
  assert.match(stdout, /M .*which\n\w+ unmerged/);
  assert.equal(copies, 0);
}, 30_000);
test("nothing ships when a check fails, and the copy is still removed", () => {
  const { status, ran, copies } = shipCopy("failing");
  assert.deepEqual([status, ran.filter((l) => /ship\.mjs/.test(l)), copies], [1, [], 0]);
}, 30_000);
