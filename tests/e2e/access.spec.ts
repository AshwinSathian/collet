import AxeBuilder from "@axe-core/playwright";
import { test, expect, openTool, mod } from "./fixtures";
import { PAGES } from "./pages";

for (const path of PAGES) {
  test(`axe: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
}

test("keyboard only: palette opens a tool, the tool runs and copies", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => ((window as unknown as { copied: string }).copied = t) } });
  });
  await page.goto("/");
  await page.keyboard.press(`${await mod(page)}+k`);
  await expect(page.getByRole("combobox", { name: "Search tools and actions" })).toBeFocused();
  await page.keyboard.type("json form");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/json");
  await page.locator("html[data-ready]").waitFor({ state: "attached" });
  await page.locator("#input").focus();
  await page.keyboard.type('{"a":1}');
  await expect(page.locator("#out")).toContainText('"a": 1');
  await page.keyboard.press(`${await mod(page)}+Enter`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied)).toContain('"a": 1');
});

test("Tab leaves the input: no keyboard trap", async ({ page }) => {
  await openTool(page, "/json");
  await page.locator("#input").focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#input")).not.toBeFocused();
});

test("palette closes on Escape and returns focus", async ({ page }) => {
  await openTool(page, "/json");
  const btn = page.locator("#open-palette");
  await btn.click();
  await expect(page.getByRole("combobox", { name: "Search tools and actions" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(btn).toBeFocused();
});
