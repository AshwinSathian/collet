// Puts dist/ live, checks that the site serves it, and goes back to the version before if it does not.
// Run it through `npm run deploy`, which checks and builds first.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const SITE = process.env.SHIP_SITE ?? "https://collet.ashwinsathian.com"; // the test points this at a local server
const PAGES = ["/", "/json", "/pipe"];
const WAIT = Number(process.env.SHIP_WAIT ?? 2000);

const wrangler = (...args) => execFileSync("npx", ["--no-install", "wrangler", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

const build = randomUUID();
const MESSAGE = `ship-${build}`; // marks this run's version, so that nobody else's is ever rolled back
/** The live version, whether this run deployed it, and the version that was live just before it. */
function live() {
  const ids = JSON.parse(wrangler("deployments", "list", "--json"))
    .sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on))
    .map((d) => d.versions[0].version_id);
  const { annotations } = JSON.parse(wrangler("versions", "view", ids[0], "--json"));
  return { id: ids[0], ours: annotations?.["workers/message"] === MESSAGE, before: ids.find((id) => id !== ids[0]) };
}
const get = (path) => fetch(`${SITE}${path}?${build}`, { redirect: "manual", signal: AbortSignal.timeout(15_000) });

/** What is wrong with the live site, or nothing. */
async function problem() {
  if ((await (await get("/build.txt")).text()) !== build) return "the site does not serve this build";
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

writeFileSync("dist/build.txt", build);
live(); // fails here, with nothing deployed, if there is no version to go back to
await (await get("/")).arrayBuffer(); // and here, if this machine cannot reach the site

let wrong = "the deploy command failed", unreached = false;
try {
  console.log(wrangler("deploy", "--message", MESSAGE));
  for (let i = 0; i < 30; i++) {
    if (i) await sleep(WAIT);
    try {
      wrong = await problem();
      unreached = false;
    } catch (e) {
      wrong = `no answer from ${SITE} (${e.message})`;
      unreached = true;
    }
    if (!wrong) {
      console.log(`Live and checked: ${SITE}`);
      process.exit(0);
    }
  }
} catch (e) {
  console.error(e.message);
}

console.error(`Failed: ${wrong}.`);
const now = live();
const why =
  !now.ours ? `this run did not deploy the live version, ${now.id}`
  : unreached ? "the fault may be in the network here"
  : "";
if (now.ours) console.error(`To go back by hand: npx wrangler rollback ${now.before} --yes`);
console.error(why ? `Not rolled back, because ${why}.` : "Rolling back.");
if (!why) console.log(wrangler("rollback", now.before, "--yes", "--message", "The check after the deploy failed"));
process.exit(1);
