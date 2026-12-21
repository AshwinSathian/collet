import { test, expect, openTool } from "./fixtures";
import { TOOLS } from "./registry";

const sizes = [
  { name: "desktop", width: 1280, height: 720 },
  { name: "phone", width: 390, height: 844 },
];

for (const s of sizes) {
  test(`primary action is in view on every op tool (${s.name})`, async ({ page }) => {
    await page.setViewportSize({ width: s.width, height: s.height });
    for (const t of TOOLS.filter((x) => x.kind === "op")) {
      await openTool(page, `/${t.id}`);
      const target = s.name === "phone" ? page.locator("#m-primary") : page.locator("#copy");
      await expect(target, t.id).toBeInViewport();
      const box = await target.boundingBox();
      expect(box!.height, `${t.id} target height`).toBeGreaterThanOrEqual(s.name === "phone" ? 44 : 24);
    }
  });
}

test("no sideways scroll at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/json", "/pipe", "/docs/privacy"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over, path).toBeLessThanOrEqual(0);
  }
});

test("reference prose is visible below the workbench", async ({ page }) => {
  await openTool(page, "/json");
  await expect(page.locator("article.ref h2").first()).toBeVisible();
});
