import { test, expect } from "./fixtures";

test("uuid: generates a v4 on load and a batch of v7 on request", async ({ page }) => {
  await page.goto("/uuid");
  await expect(page.locator("#out")).toHaveText(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/, { timeout: 15_000 });
  await page.locator('select[name="kind"]').selectOption("v7");
  await page.locator('input[name="count"]').fill("5");
  await expect(page.locator("#out")).toHaveText(/^([0-9a-f-]{14}7[0-9a-f-]{21}\n?){5}$/);
});
