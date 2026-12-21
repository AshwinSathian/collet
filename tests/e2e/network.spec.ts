import { test, expect, openTool } from "./fixtures";

test("typed input never appears in any request, and nothing goes to another site", async ({ page, context }) => {
  const seen: string[] = [];
  context.on("request", (r) => seen.push(`${r.method()} ${r.url()} ${r.postData() ?? ""}`));
  const marker = "canary-7f3a9c";
  for (const path of ["/json", "/"]) {
    await page.goto(path);
    const field = page.locator(path === "/" ? "#paste" : "#input");
    await field.fill(`{"secret":"${marker}"}`);
    await page.waitForTimeout(400);
  }
  await openTool(page, "/json");
  await page.waitForLoadState("networkidle");
  const origin = new URL(page.url()).origin;
  expect(seen.filter((s) => s.includes(marker))).toEqual([]);
  expect(seen.filter((s) => !s.split(" ")[1].startsWith(origin))).toEqual([]);
  expect(seen.filter((s) => !/^(GET|HEAD) /.test(s))).toEqual([]);
});

test("the policy blocks a fetch to another site", async ({ page, problems }) => {
  await openTool(page, "/json");
  const blocked = await page.evaluate(async () => {
    try {
      await fetch("https://example.com/");
      return false;
    } catch {
      return true;
    }
  });
  expect(blocked).toBe(true);
  problems.length = 0; // the violation report is expected here
});
