// Measures how long tools take on large inputs in Chromium and writes src/docs/limits.md.
// Run against a local build: npm run build && npm run serve, then node scripts/limits.mjs
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import os, { tmpdir } from "node:os";
import { join } from "node:path";

const BASE = process.env.COLLET_URL ?? "http://localhost:8817";
const MB = 1024 * 1024;

const jsonOf = (bytes) => {
  const row = JSON.stringify({ id: 9007199254740993, name: "Ada Lovelace", tags: ["math", "engines"], score: 0.1, ok: true }) + ",";
  return Buffer.from("[" + row.repeat(Math.ceil(bytes / row.length)).slice(0, -1) + "]");
};

/** Each case opens a file of the given size in a tool and presses Run. */
export const CASES = [
  { tool: "json", label: "JSON: format", file: "data.json", make: jsonOf, sizes: [1, 10, 50, 100] },
];

const browser = await chromium.launch();
const rows = [];
for (const c of CASES) {
  for (const size of c.sizes) {
    const page = await browser.newPage();
    await page.goto(`${BASE}/${c.tool}`);
    await page.locator("html[data-ready]").waitFor({ state: "attached" });
    if (c.prepare) await c.prepare(page);
    const buffer = c.make(size * MB);
    await page.evaluate(() => (document.getElementById("out-status").textContent = ""));
    const t0 = Date.now();
    const path = join(tmpdir(), `collet-limits-${c.file}`);
    writeFileSync(path, buffer);
    await page.locator("#file").setInputFiles(path);
    // Small files load into the editor and run as you type; large ones wait for Run.
    const run = page.locator("#run");
    const done = page.locator("#out-status").filter({ hasText: /\d ms/ });
    await Promise.race([run.waitFor({ state: "visible", timeout: 120_000 }), done.waitFor({ timeout: 120_000 })]);
    if (await run.isVisible()) await run.click();
    let result;
    try {
      await page.locator("#out-status").filter({ hasText: /\d ms|error|failed|memory|crash/i }).waitFor({ timeout: 120_000 });
      const status = await page.locator("#out-status").innerText();
      const ok = /\d ms/.test(status) && !(await page.locator("#out-status [data-kind=error], #out-status .err").count());
      result = ok ? `${((Date.now() - t0) / 1000).toFixed(1)} s` : `fails: ${status.split("\n")[0].slice(0, 80)}`;
    } catch {
      result = "over 2 min";
    }
    rows.push({ label: c.label, size, result });
    console.log(c.label, size, "MB", result);
    await page.close();
    if (!result.endsWith(" s")) break;
  }
}
await browser.close();

const cpu = os.cpus()[0].model.replace(/\s+/g, " ");
const md = `# Limits

Collet runs on your device, so its limits are your browser's memory and processor. These figures were measured on ${new Date().toLocaleDateString("en-CA")} in headless Chromium on a computer with an ${cpu} and ${Math.round(os.totalmem() / 2 ** 30)} GB of memory, by opening a generated file in each tool on a fresh page and pressing Run where the tool asks for it. The time runs from opening the file to the result on screen, and includes starting the tool's worker. A phone will be slower and will run out of memory sooner.

| Tool and mode | Input size | Time |
| --- | --- | --- |
${rows.map((r) => `| ${r.label} | ${r.size} MB | ${r.result} |`).join("\n")}

Inputs over 2 MB wait for you to press Run instead of running as you type. A job that takes too long can be cancelled from the status line under the output; cancelling stops the worker, so it frees the memory at once.

The script that produced this page is \`scripts/limits.mjs\` in the repository.
`;
writeFileSync("src/docs/limits.md", md);
