import { join } from "node:path";
import { test, expect } from "./fixtures";

test("sse: opens a saved OpenAI stream and joins it", async ({ page }) => {
  await page.goto("/sse");
  await page.locator("#view input[type=file]").setInputFiles(join(import.meta.dirname, "../fixtures/sse/openai-chat.txt"));
  await expect(page.locator(".se-format")).toContainText("OpenAI Chat Completions stream");
  await expect(page.locator(".se-text")).toHaveText("Tea for two");
  await expect(page.locator(".se-table tbody tr")).toHaveCount(6);
});
