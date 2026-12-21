import { test, expect } from "./fixtures";

test("json-diff: lists changes, shows the patch and jumps to a line", async ({ page }) => {
  await page.goto("/json-diff");
  await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
  await page.locator("#view [data-sample]").click();
  const table = page.locator(".jd-table");
  await expect(table).toContainText(".limits.memory");
  await table.locator("button.jd-line").last().click();
  await expect(page.getByLabel("Right (new)")).toBeFocused();
  await page.locator("#opts select[name=show]").selectOption("patch");
  await expect(page.locator(".jd-body pre")).toContainText('{ "op": "replace", "path": "/replicas", "value": 3 }');
  await page.getByLabel("Right (new)").fill("{");
  await expect(page.locator(".jd-result .status")).toContainText("Right, line 1, column 2");
});
