// Puts dist/ live, checks that the site serves it, and goes back to the version before if it does not.
// Run it through `npm run deploy`, which checks and builds first.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const SITE = process.env.SHIP_SITE ?? "https://collet.ashwinsathian.com"; // the test points this at a local server
const PAGES = ["/", "/json", "/pipe"];
const WAIT = Number(process.env.SHIP_WAIT ?? 2000);

// In a process group of its own, so that a signal sent to this run does not end wrangler halfway.
const wrangler = (...args) => {
  const { status, stdout, stderr, error } = spawnSync("npx", ["--no-install", "wrangler", ...args], { detached: true, encoding: "utf8", maxBuffer: 1e8, stdio: ["ignore", "pipe", "pipe"] });
  if (stderr) console.error(stderr.trimEnd());
  if (status !== 0) throw new Error(`${stdout ?? ""}\nwrangler ${args.slice(0, 3).join(" ")} failed: ${error?.message ?? `exit ${status}`}`);
  return stdout;
};

const stop = (why) => { console.error(why); process.exit(1); };
const build = randomUUID();
const MESSAGE = `ship-${build}`; // marks this run's version, so that nobody else's is ever rolled back
/** The version that has all the traffic in a deployment, or nothing while a rollout splits it. */
const only = (d) => (d?.versions.length === 1 && d.versions[0].percentage === 100 ? d.versions[0].version_id : undefined);
/** The live version, whether this run deployed it, and the version that was live just before it. */
function live() {
  const history = JSON.parse(wrangler("deployments", "list", "--json")).sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
  const id = only(history[0]);
  if (!id) return {};
  const { annotations } = JSON.parse(wrangler("versions", "view", id, "--json"));
  return { id, ours: annotations?.["workers/message"] === MESSAGE, before: only(history.find((d) => only(d) !== id)) };
}
const get = (path) => fetch(`${SITE}${path}?${build}`, { redirect: "manual", signal: AbortSignal.timeout(15_000) });

/** What is wrong with the live site, or nothing. `undone` is after a rollback, when this build should be gone. */
async function problem(undone) {
  const served = (await (await get("/build.txt")).text()) === build;
  if (served === undone) return undone ? "the site still serves the broken build" : "the site does not serve this build";
  for (const page of PAGES) {
    const answer = await get(page);
    if (answer.status !== 200) return `${page} answers ${answer.status}`;
    for (const [, file] of (await answer.text()).matchAll(/(?:src|href)="(\/(?!cdn-cgi\/)[^"?#]+\.(?:js|css|woff2))"/g)) {
      const asset = await get(file);
      await asset.arrayBuffer();
      if (asset.status !== 200) return `${file}, which ${page} loads, answers ${asset.status}`;
    }
  }
}

/** Checks until the site is right or a minute has passed. Returns what is wrong, if anything, and whether it answered at all. */
async function settle(undone) {
  let wrong, unreached;
  for (let i = 0; i < 30; i++) {
    if (i) await sleep(WAIT);
    try {
      wrong = await problem(undone);
      unreached = false;
    } catch (e) {
      wrong = `no answer from ${SITE} (${e.message})`;
      unreached = true;
    }
    if (!wrong) break;
  }
  return { wrong, unreached };
}

writeFileSync("dist/build.txt", build);
wrangler("deploy", "--dry-run"); // fails here, with nothing deployed, if wrangler cannot use this build
if (!live().id) stop("No single version has all the traffic, so there would be nothing to go back to. Finish that rollout first. Nothing was changed.");
const first = await get("/"); // and here, if this machine cannot reach the site
await first.arrayBuffer();
if ([403, 429].includes(first.status)) stop(`${SITE} answers ${first.status} to this machine, so a deploy could not be checked and a good one would be rolled back. Nothing was changed.`);

// Stopping now would leave a new version live unchecked, so from here on a signal only gets an answer.
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => console.error(`${s} ignored: this ends by itself once the live site is checked.`));
for (const out of [process.stdout, process.stderr]) out.on("error", () => {}); // whoever read them may be gone
console.error("From here on this can't be stopped, until the live site is checked.");

let { wrong, unreached } = { wrong: "the upload failed", unreached: false };
try {
  console.log(wrangler("deploy", "--message", MESSAGE));
  ({ wrong, unreached } = await settle(false));
} catch (e) {
  console.error(e.message);
}
if (!wrong) {
  console.log(`Live and checked: ${SITE}`);
  process.exit(0);
}

console.error(`Failed: ${wrong}.`);
let now;
try {
  now = live();
} catch (e) {
  console.error(`${e.message}\nCloudflare did not say what is live, so it is unknown and nothing was rolled back. Look: npx wrangler deployments list`);
  process.exit(1);
}
const why =
  !now.ours ? `this run did not deploy what is live, ${now.id ?? "a split between versions"}`
  : !now.before ? "no single version was live before this one"
  : unreached ? "the fault may be in the network here"
  : "";
if (now.ours && now.before) console.error(`To go back by hand: npx wrangler rollback ${now.before} --yes`);
console.error(why ? `Not rolled back, because ${why}.` : "Rolling back.");
if (why) process.exit(1);

let failed = "";
try {
  console.log(wrangler("rollback", now.before, "--yes", "--message", "The check after the deploy failed"));
} catch (e) {
  console.error(e.message);
  failed = "the command failed, and ";
}
const after = await settle(true);
console.error(failed || after.wrong ? `After the rollback: ${failed}${after.wrong ?? "the site answers, but the version may still be this one"}. Look: npx wrangler deployments list` : `Version ${now.before} is live again, and the site answers.`);
process.exit(1);
