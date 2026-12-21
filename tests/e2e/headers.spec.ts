import { test, expect } from "./fixtures";

test("headers: puts problems first and explains a request", async ({ page }) => {
  await page.goto("/headers");
  await page.locator("#view [data-sample]").click();
  await expect(page.locator(".hd-body .kit-section").first()).toContainText("Problems (3)");
  await page.locator("#view textarea").fill("GET / HTTP/1.1\nHost: a.example\nAuthorization: Basic eDp5");
  await expect(page.locator(".hd-body")).toContainText("Request headers, 2.");
  await expect(page.locator(".hd-body")).not.toContainText("Missing");
});
