import { test, expect, openTool } from "./fixtures";

test("jq: runs the filter, reports filter errors without an input position", async ({ page }) => {
  await openTool(page, "/jq");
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
