import { test, expect } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => addEventListener("collet:ready", () => ((window as unknown as { ready: boolean }).ready = true)));
});

test("json-schema: validates the sample, then infers a schema", async ({ page }) => {
  await page.goto("/json-schema");
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await page.locator("#sample").click();
  await expect(page.locator("#out")).toContainText("minimum: 0 is less than 1.", { timeout: 20_000 });
  await page.locator("#opts").getByText("Infer", { exact: true }).click();
  await expect(page.locator("#out")).toContainText('"format": "email"');
  await expect(page.locator("#opts select[name=draft]")).toBeHidden();
});
