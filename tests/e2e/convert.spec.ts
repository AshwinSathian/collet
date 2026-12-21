import { test, expect } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => addEventListener("collet:ready", () => ((window as unknown as { ready: boolean }).ready = true)));
});

test("convert: detects the source and notes what CSV cannot hold", async ({ page }) => {
  await page.goto("/convert");
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await page.locator("#opts select[name=to]").selectOption("csv");
  await page.locator("#input").fill('[{"id":1,"a":{"city":"Zürich"},"n":null}]');
  await expect(page.locator("#out")).toHaveText("id,a.city,n\n1,Zürich,", { timeout: 20_000 });
  await expect(page.locator("#out-status")).toContainText("From: JSON (detected)");
  await expect(page.locator("#out-status")).toContainText("dotted names");
});
