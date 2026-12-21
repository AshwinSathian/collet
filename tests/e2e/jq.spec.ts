import { test, expect } from "./fixtures";

// The op bench announces "collet:ready" once its handlers are attached.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => addEventListener("collet:ready", () => ((window as unknown as { ready: boolean }).ready = true)));
});

test("jq: runs the filter, reports filter errors without an input position", async ({ page }) => {
  await page.goto("/jq");
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await page.locator("#sample").click();
  await expect(page.locator("#out")).toContainText('"customer": "Ada"', { timeout: 20_000 });
  await page.locator("#second").fill(".orders[] | .customer.name");
  await expect(page.locator("#out")).toHaveText('"Ada"\n"Grace"\n"Linus"');
  await page.locator("#opts").getByText("Raw output (-r)").click();
  await expect(page.locator("#out")).toHaveText("Ada\nGrace\nLinus");
  await page.locator("#second").fill(".orders[");
  await expect(page.locator("#in-status")).toContainText("Filter error (filter line 1, column");
  await expect(page.getByRole("button", { name: "Go to error" })).toHaveCount(0);
  await expect(page.locator("#out")).toHaveClass(/stale/);
});
