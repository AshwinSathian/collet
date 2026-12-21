import { test, expect } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => addEventListener("collet:ready", () => ((window as unknown as { ready: boolean }).ready = true)));
});

test("format: switches language, remembers it, and points at syntax errors", async ({ page }) => {
  await page.goto("/format");
  await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready);
  await page.locator("#opts select[name=lang]").selectOption("sql");
  await page.locator("#input").fill("select id, name from users where id = 1");
  await expect(page.locator("#out")).toHaveText("SELECT\n  id,\n  name\nFROM\n  users\nWHERE\n  id = 1", { timeout: 20_000 });
  await page.locator("#opts select[name=lang]").selectOption("css");
  await page.locator("#input").fill("a { color: red;\n  b {");
  await expect(page.locator("#in-status")).toContainText("Line 2, column 3: Unclosed block");
  await page.reload();
  await expect(page.locator("#opts select[name=lang]")).toHaveValue("css");
});
