import { test as base, expect } from "@playwright/test";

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

// Cloudflare's JS Detections script is injected into production pages and blocked by the policy.
const allowed = (text: string) => process.env.COLLET_URL !== undefined && /cdn-cgi\/challenge-platform/.test(text);

export { expect };
