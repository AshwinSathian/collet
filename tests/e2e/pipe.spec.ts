import { test, expect } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => ((window as unknown as { copied: string }).copied = t) } });
  });
});

test("the sample pipeline decodes, decompresses and queries", async ({ page }) => {
  await page.goto("/pipe");
  await page.waitForLoadState("networkidle");
  await page.locator("#pipe-sample").click();
  await expect(page.locator("#pipe-status")).toHaveText("Done: 3 steps.", { timeout: 20_000 });
  await expect(page.getByLabel("Output of step 3")).toHaveText('"Ada"');
});

test("a shared pipeline restores its steps and waits for Run", async ({ page, context }) => {
  await page.goto("/pipe");
  await page.waitForLoadState("networkidle");
  await page.locator("#pipe-sample").click();
  await expect(page.locator("#pipe-status")).toHaveText("Done: 3 steps.", { timeout: 20_000 });
  await page.locator("#pipe-share").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied)).toMatch(/\/pipe#p=/);
  const url = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  const fresh = await context.newPage();
  await fresh.goto(url);
  await expect(fresh.locator("#pipe-status")).toContainText("press Run");
  await expect(fresh.locator("#steps > li.step")).toHaveCount(3);
  await expect(fresh.getByLabel("Output of step 3")).toHaveText("");
});
