import { test, expect, openTool } from "./fixtures";

test("convert: detects the source and notes what CSV cannot hold", async ({ page }) => {
  await openTool(page, "/convert");
  await page.locator("#opts select[name=to]").selectOption("csv");
  await page.locator("#input").fill('[{"id":1,"a":{"city":"Zürich"},"n":null}]');
  await expect(page.locator("#out")).toHaveText("id,a.city,n\n1,Zürich,", { timeout: 20_000 });
  await expect(page.locator("#out-status")).toContainText("From: JSON (detected)");
  await expect(page.locator("#out-status")).toContainText("dotted names");
});
