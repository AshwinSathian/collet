import { test, expect } from "./fixtures";

test("diff: side by side, unified, next change and a pasted patch", async ({ page }) => {
  await page.goto("/diff");
  await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
  await page.locator("#view [data-sample]").click();
  const result = page.locator(".df-table");
  await expect(result.locator("mark").first()).toBeVisible();
  await expect(page.locator(".df-result .status")).toContainText("Added: 3 lines");
  await page.locator("#opts select[name=layout]").selectOption("unified");
  await expect(result).toHaveClass(/df-unified/);
  await expect(result.locator("tr.df-del").first()).toContainText("server_name example.com;");
  await page.getByRole("button", { name: "Next change" }).click();
  await expect(result.locator('tr[aria-current="true"]')).toHaveCount(1);

  const patch = "--- a/x.txt\n+++ b/x.txt\n@@ -1,2 +1,2 @@\n keep\n-old line\n+new line\n";
  await page.getByLabel("Changed").fill("");
  await page.getByLabel("Original").fill(patch);
  await expect(page.locator("#df-result")).toHaveText("Patch: 1 file");
  await expect(page.locator(".df-file")).toContainText("new line");
});
