import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, expect } from "./fixtures";

const fixture = join(import.meta.dirname, "../fixtures/har/shop.har");
const secrets = ["demo-session-7f3a9c2e41b8d605", "f4k3t0k3n9b2c1e7d5a3f8e6c0a1b2c3", "demo-refresh-6c1d2e3f4a5b6c7d8e9f"];

test("har: opens a file, filters, sorts and shows one request", async ({ page }) => {
  await page.goto("/har");
  await page.locator("#view input[type=file]").setInputFiles(fixture);
  const rows = page.locator(".har-table tbody tr:not(.har-spacer-row)");
  await expect(rows).toHaveCount(4);
  await page.getByLabel("Status").selectOption("4");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("404");
  await page.getByLabel("Status").selectOption("");
  await page.getByLabel("Filter").fill("api.");
  await expect(rows).toHaveCount(1);
  await page.getByLabel("Filter").fill("");
  await page.getByRole("button", { name: /^Size/ }).click();
  await expect(rows.first()).toContainText("image");
  await rows.filter({ hasText: "POST" }).click();
  await expect(page.locator(".har-side")).toContainText("Request headers (4)");
  await expect(page.locator(".har-side")).toContainText('"expires_in": 3600');
});

test("har: arrow keys move the selection", async ({ page }) => {
  await page.goto("/har");
  await page.locator("#view [data-sample]").click();
  await expect(page.locator(".har-table tbody tr")).toHaveCount(4);
  await page.locator(".har-scroll").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('.har-table tr[aria-selected="true"]')).toContainText("index-4f2a9c.js");
  await expect(page.locator(".har-url")).toHaveText("https://shop.example/assets/index-4f2a9c.js");
});

test("har: lists what it will remove and saves a HAR without it", async ({ page }) => {
  await page.goto("/har");
  await page.locator("#view [data-sample]").click();
  await page.getByRole("button", { name: "Find credentials" }).click();
  await expect(page.locator(".har-side h3")).toHaveText(/items to remove/);
  await expect(page.locator(".har-warn")).toContainText("Review this list");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save sanitised HAR" }).click()]);
  expect(download.suggestedFilename()).toBe("sample.sanitised.har");
  const text = readFileSync(await download.path(), "utf8");
  for (const s of secrets) expect(text).not.toContain(s);
  expect(JSON.parse(text).log.entries).toHaveLength(4);
});

test("har: says what is wrong with a file that is not a HAR", async ({ page }) => {
  await page.goto("/har");
  await page.locator("#view textarea").fill('{"hello": 1}');
  await expect(page.locator("#view .status").first()).toContainText("not a HAR file");
});
