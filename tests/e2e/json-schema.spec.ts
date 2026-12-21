import { test, expect, openTool } from "./fixtures";

test("json-schema: validates the sample, then infers a schema", async ({ page }) => {
  await openTool(page, "/json-schema");
  await page.locator("#sample").click();
  await expect(page.locator("#out")).toContainText("minimum: 0 is less than 1.", { timeout: 20_000 });
  await page.locator("#opts").getByText("Infer", { exact: true }).click();
  await expect(page.locator("#out")).toContainText('"format": "email"');
  await expect(page.locator("#opts select[name=draft]")).toBeHidden();
});
