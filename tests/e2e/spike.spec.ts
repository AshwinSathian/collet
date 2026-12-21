import { test, expect } from "./fixtures";

test("engines and service worker run under the policy", async ({ page }) => {
  await page.goto("/spike");
  await expect(page.locator("#jq")).toHaveText("[[1,2]]", { timeout: 20_000 });
  await expect(page.locator("#prettier")).toContainText("const a = { b: 1 };");
  await expect(page.locator("#sqlite")).toHaveText("[[2]]");
  await expect(page.locator("#sw")).toHaveText("registered");
});
