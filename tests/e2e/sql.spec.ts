import { test, expect } from "./fixtures";

test("sql: sample, files, Ctrl+Enter, errors and export", async ({ page }) => {
  await page.goto("/sql");
  await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
  await page.locator("#view [data-sample]").click();
  const result = page.locator(".sq-result table");
  await expect(result).toContainText("184.75", { timeout: 30_000 });
  await expect(page.locator(".sq-tables")).toContainText("data 5 rows");

  await page.locator("#view input[type=file]").setInputFiles({ name: "people.json", mimeType: "application/json", buffer: Buffer.from('[{"name":"Ada","city":"Zürich"},{"name":"Grace","city":"Arlington"}]') });
  await expect(page.locator(".sq-files")).toContainText("people.json");
  const query = page.locator("#sq-query");
  await query.fill("SELECT d.customer, p.city FROM data d JOIN people p ON p.name = d.customer ORDER BY 1");
  await query.press("ControlOrMeta+Enter");
  await expect(result).toContainText("Zürich");

  await query.fill("SELECT 1;\nSELECT nope FROM data");
  await query.press("ControlOrMeta+Enter");
  await expect(page.locator("#sq-status")).toContainText("Line 2, column 8: no such column: nope");
  await page.getByRole("button", { name: "Go to error" }).click();
  await expect(query).toBeFocused();

  await query.fill("WITH RECURSIVE c(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM c WHERE i < 1500) SELECT i FROM c");
  await query.press("ControlOrMeta+Enter");
  await expect(page.locator("#sq-status")).toContainText("Showing the first 1,000 of 1,500 rows");
  await expect(page.locator("#sq-status .warn")).toContainText("Showing the first 1,000");
  await expect(result.locator("th")).toHaveCSS("text-align", "right");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save CSV" }).click();
  const file = await download;
  const chunks = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(chunks).toString().split("\n")).toHaveLength(1501);
});
