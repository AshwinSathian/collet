import { test as base, expect, type Page } from "@playwright/test";

/** Every page test fails on a policy violation, a console error or an uncaught page error. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (e) => {
          console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`);
        });
      });
      page.on("console", (m) => {
        if (m.type() === "error" && !allowed(m.text())) problems.push(m.text());
      });
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
      await use(problems);
      expect(problems, "console errors, policy violations or page errors").toEqual([]);
    },
    { auto: true },
  ],
});

// Cloudflare's JS Detections (a setting of the whole ashwinsathian.com zone) injects an inline script into
// production pages, and the policy blocks it. Only against production are inline-script refusals ignored:
// the local run, which serves the same build without the injection, fails on any inline script of Collet's own.
const allowed = (text: string) =>
  process.env.COLLET_URL !== undefined &&
  (/cdn-cgi\/challenge-platform/.test(text) ||
    /^Executing inline script violates|^Refused to execute a script because its hash|^CSP violation: script-src-elem inline |blocked an inline script \(script-src-elem\)/.test(text));

export { expect };

/** Opens a tool page and waits until its controls are wired. */
export async function openTool(page: Page, path: string) {
  await page.goto(path);
  await page.locator("html[data-ready]").waitFor({ state: "attached" });
}

/** The modifier the page itself treats as Ctrl or Cmd. Playwright's device presets claim Windows or macOS regardless of the host. */
export const mod = (page: Page) =>
  page.evaluate(() => (/mac|iphone|ipad/i.test((navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData?.platform ?? navigator.platform) ? "Meta" : "Control"));
