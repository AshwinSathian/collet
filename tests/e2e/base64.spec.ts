import { test, expect } from "./fixtures";

test("base64: a decoded PNG is named and saved with its extension", async ({ page }) => {
  await page.goto("/base64");
  await page.locator('#opts label:has(input[name="mode"][value="decode"])').click();
  await page.locator("#input").fill("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");
  await expect(page.locator("#out-status")).toContainText("This is a PNG image");
  const download = page.waitForEvent("download");
  await page.locator("#save").click();
  expect((await download).suggestedFilename()).toBe("decoded.png");
});

test("base64: a bad character is reported with its place", async ({ page }) => {
  await page.goto("/base64");
  await page.locator('#opts label:has(input[name="mode"][value="decode"])').click();
  await page.locator("#input").fill("SGVsbG8*");
  await expect(page.locator("#in-status")).toContainText("Line 1, column 8: “*” is not a Base64 character");
});
