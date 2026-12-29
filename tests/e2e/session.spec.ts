import { test, expect, openTool, mod } from "./fixtures";

test.describe("json workbench", () => {
  test("updates as you type, marks errors, keeps the last good result", async ({ page }) => {
    await openTool(page, "/json");
    const input = page.locator("#input");
    await input.fill('{"a":1}');
    await expect(page.locator("#out")).toHaveText('{\n  "a": 1\n}');
    await input.fill('{"a":1,"b"}');
    await expect(page.locator("#in-status")).toContainText("Line 1, column 11");
    await expect(page.locator("#out")).toHaveClass(/stale/);
    await page.getByRole("button", { name: "Go to error" }).click();
    await expect(input).toBeFocused();
  });

  test("input survives a reload in the same tab", async ({ page }) => {
    await openTool(page, "/json");
    await page.locator("#input").fill('{"kept":true}');
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.locator("#input")).toHaveValue('{"kept":true}');
    await expect(page.locator("#out")).toContainText('"kept": true');
  });

  test("large input waits for Run and the page stays responsive", async ({ page }) => {
    await openTool(page, "/json");
    const big = JSON.stringify(Array.from({ length: 120_000 }, (_, i) => ({ i, s: "x".repeat(8) })));
    await page.locator("#input").evaluate((el, v) => {
      (el as HTMLTextAreaElement).value = v;
      el.dispatchEvent(new Event("input"));
    }, big);
    await expect(page.locator("#run")).toBeVisible();
    await expect(page.locator("#in-status")).toContainText("press Run");
    await page.locator("#run").click();
    await expect(page.locator("#out-status")).toContainText("Valid JSON", { timeout: 20_000 });
  });

  test("an engine that fails to load shows an error with a retry", async ({ page, context, browserName }) => {
    test.skip(browserName === "webkit", "Playwright routes do not reach requests made inside a WebKit worker");
    await context.route(/\/_astro\/json-.*\.js$/, (r) => r.abort());
    await openTool(page, "/json");
    await page.locator("#input").fill("{}");
    await expect(page.locator("#in-status")).toContainText("failed to load");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });

  test("a slow connection does not use up a tool's time limit", async ({ page, context, browserName }) => {
    test.skip(browserName === "webkit", "Playwright routes do not reach the script of a WebKit worker");
    // Longer than every limit that a page sets itself: 5 seconds for a tool, 2 for a pattern.
    await context.route(/\/_astro\/worker-.*\.js$/, async (r) => {
      await new Promise((go) => setTimeout(go, 6000));
      await r.continue();
    });
    await openTool(page, "/json");
    await page.locator("#input").fill("[1]");
    await expect(page.locator("#out-status")).toContainText("Valid JSON", { timeout: 15_000 });
    await page.goto("/regex");
    await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
    await page.locator("#rx-text").fill("aa");
    await page.locator("#rx-pattern").fill("a+");
    await expect(page.locator("#view")).toContainText("1 match", { timeout: 15_000 });
  });

  test("Ctrl/Cmd+Enter copies the output", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => ((window as unknown as { copied: string }).copied = t) } });
    });
    await openTool(page, "/json");
    await page.locator("#input").fill("[1]");
    await expect(page.locator("#out")).toContainText("1");
    await page.keyboard.press(`${await mod(page)}+Enter`);
    await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe("[\n  1\n]");
  });
});
