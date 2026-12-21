import { test, expect, openTool } from "./fixtures";
import { TOOLS } from "./registry";

for (const tool of TOOLS) {
  test(`${tool.id}: sample gives the expected output`, async ({ page }) => {
    await openTool(page, `/${tool.id}`);
    await expect(page.locator("h1")).toHaveText(tool.name);
    if (tool.kind === "bench") {
      await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
      await page.locator("#view [data-sample]").first().click();
      await expect(page.locator("#view")).toContainText(tool.check, { timeout: 15_000 });
      return;
    }
    await page.locator("#sample").click();
    await expect(page.locator("#out")).toContainText(tool.check, { timeout: 15_000 });
  });
}
