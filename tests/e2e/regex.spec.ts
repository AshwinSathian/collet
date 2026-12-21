import { test, expect } from "./fixtures";

test.describe("regex:", () => {
  test("regex: stops a runaway pattern after 2 seconds and recovers", async ({ page, browserName }) => {
    // JavaScriptCore gives up on this pattern by itself after a backtracking limit and reports no match.
    test.skip(browserName === "webkit", "WebKit's engine abandons the pattern before the 2-second limit");
    await page.goto("/regex");
    await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
    await page.locator("#rx-text").fill("a".repeat(40) + "!");
    await page.locator("#rx-pattern").fill("(a+)+$");
    await expect(page.locator("#view .status")).toContainText("Stopped after 2 seconds", { timeout: 10_000 });
    await expect(page.locator("#view .status")).toContainText("Nested quantifiers");
    await page.locator("#rx-pattern").fill("a+");
    await expect(page.locator("#view")).toContainText("1 match");
    await expect(page.locator("#view mark").first()).toHaveText("a".repeat(40));
  });

  test("regex: RE2 flavour rejects lookbehind with the reason", async ({ page }) => {
    await page.goto("/regex");
    await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
    await page.locator('select[name="flavor"]').selectOption("re2");
    await page.locator("#rx-text").fill("price $42");
    await page.locator("#rx-pattern").fill(String.raw`(?<=\$)\d+`);
    // A pattern the flavour rejects is reported under the pattern, which names it as its description.
    await expect(page.locator("#rx-err")).toContainText("RE2 has no lookaround");
    await expect(page.locator("#rx-pattern")).toHaveAttribute("aria-invalid", "true");
  });
});
