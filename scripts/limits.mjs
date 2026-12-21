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
const option = (name, value) => (page) => page.locator(`#opts [name="${name}"]`).selectOption(value);

export const CASES = [
  { tool: "json", label: "JSON: format", file: "data.json", make: jsonOf, sizes: [1, 10, 50, 100] },
  { tool: "jq", label: "jq: `.[0]`", file: "data.json", make: jsonOf, sizes: [1, 10, 15, 20], prepare: (page) => page.locator("#second").fill(".[0]") },
  { tool: "convert", label: "Convert: JSON to YAML", file: "data.json", make: jsonOf, sizes: [1, 10, 50, 100], prepare: option("to", "yaml") },
  { tool: "hash", label: "Hash: every digest", file: "data.bin", make: jsonOf, sizes: [10, 100, 500] },
  { tool: "compress", label: "Compress: gzip", file: "data.json", make: jsonOf, sizes: [10, 100, 500] },
  { tool: "base64", label: "Base64: encode", file: "data.bin", make: jsonOf, sizes: [10, 50, 100] },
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
      // A result shows its time in the output status; a refusal or failure shows in the input status.
      const timed = page.locator("#out-status").filter({ hasText: /\d ms/ });
      const failed = page.locator("#in-status .err, #in-status [role=alert]");
      await Promise.race([timed.waitFor({ timeout: 120_000 }), failed.first().waitFor({ timeout: 120_000 })]);
      result = (await failed.count()) ? `refused: ${(await failed.first().innerText()).split("\n")[0].slice(0, 90)}` : `${((Date.now() - t0) / 1000).toFixed(1)} s`;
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
