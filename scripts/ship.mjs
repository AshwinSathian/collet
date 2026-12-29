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
const live = () => JSON.parse(wrangler("deployments", "status", "--json")).versions[0].version_id;

const build = randomUUID();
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
const before = live(); // fails here, with nothing deployed, if there is no version to go back to
console.log(wrangler("deploy"));

let ours, wrong;
for (let i = 0; i < 30; i++) {
  if (i) await sleep(WAIT);
  try {
    ours ??= live();
    wrong = await problem();
  } catch (e) {
    wrong = e.message;
  }
  if (!wrong) {
    console.log(`Live and checked: ${SITE}`);
    process.exit(0);
  }
}

console.error(`Failed after the deploy: ${wrong}.`);
if (ours && live() !== ours) {
  console.error("Someone else has deployed since, so nothing was rolled back.");
} else {
  console.error(`Rolling back. If that fails too: npx wrangler rollback ${before} --yes`);
  console.log(wrangler("rollback", before, "--yes", "--message", "The check after the deploy failed"));
}
process.exit(1);
