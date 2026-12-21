import { join } from "node:path";
import { test, expect } from "./fixtures";

const dir = join(import.meta.dirname, "../fixtures/sourcemap");

test("sourcemap: resolves a Firefox trace with an opened .map file", async ({ page }) => {
  await page.goto("/sourcemap");
  await page.locator("#view textarea").fill("n@https://shop.example/assets/index-4f2a9c.js:1:51\nc@https://shop.example/assets/index-4f2a9c.js:1:145");
  await expect(page.locator(".sm-frame.unresolved")).toHaveCount(2);
  await page.locator("#view input[type=file]").setInputFiles([join(dir, "index-4f2a9c.js.map")]);
  await expect(page.locator(".sm-files")).toContainText("index-4f2a9c.js.map");
  await expect(page.locator(".sm-orig").first()).toHaveText("src/cart.ts:8:27");
  await expect(page.locator(".sm-src .here").first()).toContainText("throw new RangeError");
  await page.locator(".sm-files").getByRole("button", { name: "Remove" }).click();
  await expect(page.locator(".sm-frame.unresolved")).toHaveCount(2);
});

test("sourcemap: reads the inline map in a minified file", async ({ page }) => {
  await page.goto("/sourcemap");
  await page.locator("#view input[type=file]").setInputFiles([join(dir, "inline.js")]);
  await page.locator("#view textarea").fill("    at n (https://cdn.example/inline.js:1:51)");
  await expect(page.locator(".sm-orig")).toHaveText("src/cart.ts:8:27");
});
