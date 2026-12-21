import { test, expect, openTool } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => ((window as unknown as { copied: string }).copied = t) } });
  });
});

test("a share link leaves input out by default and restores settings", async ({ page }) => {
  await openTool(page, "/json");
  await page.getByLabel("Sort keys").check();
  await page.locator("#input").fill('{"b":1,"a":2}');
  await page.locator("#share").click();
  await page.getByRole("button", { name: "Copy link" }).click();
  const url = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(url).toMatch(/\/json#s=/);
  const fresh = await page.context().newPage();
  await fresh.goto(url);
  await expect(fresh.getByLabel("Sort keys")).toBeChecked();
  await expect(fresh.locator("#input")).toHaveValue("");
});

test("input in a link waits for Run, and credentials are offered for redaction", async ({ page }) => {
  await openTool(page, "/json");
  const key = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
  await page.locator("#input").fill(`{"k":"${key}"}`);
  await page.locator("#share").click();
  await page.getByLabel("Include the input").check();
  await expect(page.getByText(/like a credential/)).toBeVisible();
  await page.getByRole("button", { name: "Copy link" }).click();
  const url = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  const fresh = await page.context().newPage();
  await fresh.goto(url);
  await expect(fresh.locator("#input")).toHaveValue('{"k":"[REDACTED AWS access key ID]"}');
  await expect(fresh.locator("#held")).toBeVisible();
  await expect(fresh.locator("#out")).not.toContainText("REDACTED");
  await fresh.locator("#run").click();
  await expect(fresh.locator("#out")).toContainText("REDACTED");
});

test("a damaged link loads nothing and says so", async ({ page, problems }) => {
  await page.goto("/json#s=AAAAbroken");
  await expect(page.locator("#in-status")).toContainText("damaged or incomplete");
  await expect(page.locator("#input")).toHaveValue("");
  // Firefox logs the failed decompression itself, even though Collet catches it.
  const firefoxNoise = /Failed to read data from the ReadableStream/;
  const rest = problems.filter((p) => !firefoxNoise.test(p));
  problems.length = 0;
  problems.push(...rest);
});
