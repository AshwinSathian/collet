import { test, expect } from "./fixtures";

const ready = async (page: import("@playwright/test").Page) => {
  await expect(page.locator("#view")).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#view")).toBeVisible();
};

test("json-viewer: keyboard, search and paths", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => ((window as unknown as { copied: string }).copied = t) } });
  });
  await page.goto("/json-viewer");
  await ready(page);
  await page.locator("#view [data-sample]").click();
  const tree = page.getByRole("tree", { name: "JSON tree" });
  const root = tree.getByRole("treeitem").first();
  await expect(root).toHaveAttribute("aria-expanded", "true");
  await root.click();
  await expect(root).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const owner = tree.locator('[data-node="3"]');
  await expect(owner).toBeFocused();
  await expect(owner).toHaveAttribute("aria-level", "2");
  await expect(page.locator(".jv-path")).toHaveText(".owner");
  await page.keyboard.press("ArrowRight");
  await expect(owner).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".jv-path")).toHaveText(".owner.team");
  await page.keyboard.press("ArrowLeft");
  await expect(owner).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(owner).toHaveAttribute("aria-expanded", "false");

  await page.getByLabel("Search", { exact: true }).fill("canary");
  await page.getByLabel("Search", { exact: true }).press("Enter");
  await expect(page.locator(".jv-count")).toHaveText("1 of 1");
  await expect(page.locator(".jv-path")).toHaveText(".regions[1].flags.canary");
  await page.getByRole("button", { name: "Copy JSONPath" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe("$.regions[1].flags.canary");
});

test("json-viewer: opens a 30 MB file and expands a node", async ({ page }) => {
  test.setTimeout(120_000);
  const item = (i: number) => `{"id":${i},"name":"item ${i}","price":${(i % 997) / 7},"tags":["alpha","beta","gamma"],"owner":{"team":"t${i % 50}","email":"user${i}@example.com"},"note":"${"x".repeat(60)}"}`;
  const parts: string[] = [];
  let size = 2;
  let n = 0;
  while (size < 30 * 1024 * 1024) {
    const s = item(n++);
    parts.push(s);
    size += s.length + 1;
  }
  const buffer = Buffer.from(`[${parts.join(",")}]`);
  await page.goto("/json-viewer");
  await ready(page);
  await page.locator("#view input[type=file]").setInputFiles({ name: "big.json", mimeType: "application/json", buffer });
  const tree = page.getByRole("tree", { name: "JSON tree" });
  const root = tree.getByRole("treeitem").first();
  await expect(root).toContainText(`[ ${n.toLocaleString("en-US")} items ]`, { timeout: 90_000 });
  await expect(page.locator("#view")).toContainText("big.json (30.0 MB)");
  const first = tree.locator('[data-node="1"]');
  await first.click();
  await page.keyboard.press("ArrowRight");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(tree.locator('[data-node="3"]')).toContainText('name: "item 0"');
  expect(await tree.getByRole("treeitem").count()).toBeLessThan(80);
  await page.keyboard.press("End");
  await expect(page.locator(".jv-path")).toHaveText(`.[${n - 1}]`);
});
