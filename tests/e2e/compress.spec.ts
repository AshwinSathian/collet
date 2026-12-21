import { test, expect } from "./fixtures";

const mode = (page: import("@playwright/test").Page, id: string) => page.locator(`#opts label:has(input[name="mode"][value="${id}"])`).click();

for (const algo of ["brotli", "zstd"]) {
  test(`compress: ${algo} loads its WebAssembly and round-trips through Base64`, async ({ page }) => {
    await page.goto("/compress");
    await page.locator('#opts select[name="algo"]').selectOption(algo);
    await page.locator('#opts select[name="output"]').selectOption("base64");
    await page.locator("#input").fill("round trip ".repeat(50) + "é😀");
    await expect(page.locator("#out-status")).toContainText("smaller", { timeout: 15_000 });
    const b64 = (await page.locator("#out").textContent())!.trim();
    expect(b64).toMatch(/^[A-Za-z0-9+/=]+$/);
    await mode(page, "decompress");
    await page.locator('#opts select[name="from"]').selectOption(algo === "zstd" ? "auto" : "brotli");
    await page.locator("#input").fill(b64);
    await expect(page.locator("#out")).toHaveText("round trip ".repeat(50) + "é😀", { timeout: 15_000 });
    await expect(page.locator("#out-status")).toContainText("Read the input as Base64.");
  });
}

test("compress: gzip in Base64 is detected and a damaged one is reported", async ({ page }) => {
  await page.goto("/compress");
  await mode(page, "decompress");
  // gzip of "hello from collet\n"
  await page.locator("#input").fill("H4sIAAAAAAAAE8tIzcnJV0grys9VSM7PyUkt4QIAVMyWfhIAAAA=");
  await expect(page.locator("#out")).toHaveText("hello from collet\n");
  await expect(page.locator("#out-status")).toContainText("Detected gzip.");
  await page.locator("#input").fill("H4sIAAAAAAAAE8tIzcnJV0grys9VSM7PyUkt4QIAVMyW");
  await expect(page.locator("#in-status")).toContainText("This is not valid gzip data, or it is cut short.");
});
