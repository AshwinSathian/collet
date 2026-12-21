import { test, expect, openTool } from "./fixtures";


test("after one visit the tool works offline, and the worker refuses writes", async ({ page, context, browserName, problems }) => {
  test.skip(browserName === "webkit", "WebKit in Playwright does not support offline service-worker emulation reliably");
  await openTool(page, "/json");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.locator("#input").fill("[1]");
  await expect(page.locator("#out")).toContainText("1");
  const status = await page.evaluate(async () => (await fetch("/json", { method: "POST", body: "x" })).status);
  expect(status).toBe(403);
  problems.length = 0; // the refused POST logs a 403, which is the point
  await context.setOffline(true);
  await page.reload();
  await page.locator("#input").fill('{"off":true}');
  await expect(page.locator("#out")).toContainText('"off": true');
  await context.setOffline(false);
});
