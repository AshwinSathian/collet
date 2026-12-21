import { test, expect } from "./fixtures";

const paste = async (page: import("@playwright/test").Page, text: string) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.locator("#paste").fill(text);
};

test("pasted JSON is named, previewed, and opens in the JSON tool with the text", async ({ page }) => {
  await paste(page, '{"b":1,"a":[true,null]}');
  await expect(page.getByText("This is", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /^Open in JSON/ }).click();
  await page.waitForURL("**/json");
  await expect(page.locator("#out")).toContainText('"a": [');
});

test("a cron line opens the cron view with the line filled in", async ({ page }) => {
  await paste(page, "*/15 9-17 * * 1-5");
  await page.getByRole("button", { name: "Open in Cron explainer" }).click();
  await page.waitForURL("**/cron");
  await page.locator("html[data-ready]").waitFor({ state: "attached" });
  await expect(page.locator("#view textarea, #view input[type=text]").first()).toHaveValue("*/15 9-17 * * 1-5");
});

test("text Collet does not recognise says so", async ({ page }) => {
  await paste(page, "just some words");
  await expect(page.getByText("Collet does not recognise this")).toBeVisible();
});
