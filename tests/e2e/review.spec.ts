import { test, expect, openTool } from "./fixtures";

// Behaviour added after the loupe and burnish reviews.

test("Clear and Sample can be undone from the input status line", async ({ page }) => {
  await openTool(page, "/json");
  const input = page.locator("#input");
  await input.fill('{"mine":1}');
  await page.locator("#clear").click();
  await expect(input).toHaveValue("");
  await page.locator("#in-status").getByRole("button", { name: "Undo" }).click();
  await expect(input).toHaveValue('{"mine":1}');
  await page.locator("#sample").click();
  await expect(input).not.toHaveValue('{"mine":1}');
  await page.locator("#in-status").getByRole("button", { name: "Undo" }).click();
  await expect(input).toHaveValue('{"mine":1}');
});

test("a click on the pane divider steps its width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openTool(page, "/json");
  const split = page.locator("#split");
  await expect(split).toHaveAttribute("aria-valuenow", "50");
  await split.click();
  await expect(split).toHaveAttribute("aria-valuenow", "65");
  await split.focus();
  await page.keyboard.press("Home");
  await expect(split).toHaveAttribute("aria-valuenow", "20");
});

test("the JWT key field appears only for Verify and Sign", async ({ page }) => {
  await openTool(page, "/jwt");
  await expect(page.locator("#second")).toBeHidden();
  await page.locator('select[name="mode"], input[name="mode"][value="verify"]').first().evaluate((el) => {
    if (el instanceof HTMLSelectElement) el.value = "verify";
    else (el as HTMLInputElement).checked = true;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#second")).toBeVisible();
});

test("messages without a status line are shown, not only announced", async ({ page }) => {
  await openTool(page, "/json");
  await page.locator("#save").click();
  await expect(page.locator("#announce")).toBeVisible();
  await expect(page.locator("#announce")).toHaveText("Nothing to save yet.");
});

test("output that needs a new Run is marked out of date", async ({ page }) => {
  await openTool(page, "/json");
  await page.locator("#input").fill('{"a":1}');
  await expect(page.locator("#out")).toContainText('"a"');
  await page.locator("#input").fill(`{"a":"${"x".repeat(2_100_000)}"}`);
  await expect(page.locator("#out")).toHaveClass(/stale/);
  await expect(page.locator("#out-status")).toContainText("Out of date");
});
