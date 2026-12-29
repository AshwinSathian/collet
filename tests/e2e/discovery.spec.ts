import { test, expect } from "./fixtures";
import { PAGES } from "./pages";

test("every page has one h1, a unique title and description, and a canonical URL", async ({ page }) => {
  test.slow(); // one visit to each of the pages, each waited out until its network is idle
  const titles = new Map<string, string>();
  for (const path of PAGES) {
    await page.goto(path);
    await page.waitForLoadState("networkidle"); // leaving mid-import makes WebKit report the aborted import as a page error
    await expect(page.locator("h1"), path).toHaveCount(1);
    const title = await page.title();
    expect(titles.has(title), `${path} repeats the title of ${titles.get(title)}`).toBe(false);
    titles.set(title, path);
    const desc = await page.locator('meta[name="description"]').getAttribute("content");
    expect(desc!.length, path).toBeGreaterThan(50);
    expect(desc!.length, path).toBeLessThanOrEqual(160);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https:\/\/collet\.ashwinsathian\.com/);
  }
});

test("every page is linked from the home page or the sitemap lists it", async ({ page, request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  await page.goto("/");
  const links = await page.locator("a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  for (const path of PAGES) {
    expect(sitemap.includes(`https://collet.ashwinsathian.com${path === "/" ? "/" : path}<`), `${path} in sitemap`).toBe(true);
    if (!path.startsWith("/docs/") && path !== "/") expect(links, `${path} linked from home`).toContain(path);
  }
});

test("no two tool pages share most of their reference text", async ({ page }) => {
  test.slow(); // as above
  const grams = new Map<string, Set<string>>();
  for (const path of PAGES.filter((p) => !p.startsWith("/docs") && p !== "/" && p !== "/pipe")) {
    await page.goto(path);
    await page.waitForLoadState("networkidle"); // leaving mid-import makes WebKit report the aborted import as a page error
    const words = (await page.locator("article.ref").innerText()).toLowerCase().split(/\W+/).filter(Boolean);
    grams.set(path, new Set(words.slice(2).map((w, i) => `${words[i]} ${words[i + 1]} ${w}`)));
  }
  const keys = [...grams.keys()];
  for (let i = 0; i < keys.length; i++)
    for (let j = i + 1; j < keys.length; j++) {
      const a = grams.get(keys[i])!;
      const b = grams.get(keys[j])!;
      const inter = [...a].filter((g) => b.has(g)).length;
      const jac = inter / (a.size + b.size - inter);
      expect(jac, `${keys[i]} vs ${keys[j]}`).toBeLessThan(0.5);
    }
});
