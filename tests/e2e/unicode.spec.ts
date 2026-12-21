import { test, expect } from "./fixtures";

test("unicode: warnings select their place in the text, and the empty state returns", async ({ page }) => {
  await page.goto("/unicode");
  await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#view")).toContainText("Paste text to see each code point");
  const area = page.getByRole("textbox", { name: "Text", exact: true });
  await area.fill("user\u200Bname");
  const warn = page.locator(".uni-warn li").first();
  await expect(warn).toContainText("U+200B ZERO WIDTH SPACE at 1:5");
  await warn.getByRole("button", { name: "Select" }).click();
  await expect(area).toBeFocused();
  expect(await area.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([4, 5]);
  await expect(page.locator("#view table").last()).toContainText("[ZWSP]");
  await area.fill("");
  await expect(page.locator("#view")).toContainText("Paste text to see each code point");
});
