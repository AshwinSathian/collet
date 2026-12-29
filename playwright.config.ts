import { defineConfig, devices } from "@playwright/test";

const remote = process.env.COLLET_URL;
const port = 8817;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: remote ? 1 : 0,
  // One local wrangler dev serves every worker; at 4, WASM-heavy pages time out under load.
  workers: process.env.CI ? 2 : 3,
  reporter: [["list"]],
  timeout: 30_000,
  use: { baseURL: remote ?? `http://localhost:${port}`, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
  webServer: remote
    ? undefined
    : { command: `WRANGLER_HIDE_BANNER=true npx wrangler dev --port ${port} --local --log-level warn`, url: `http://localhost:${port}/robots.txt`, reuseExistingServer: false, timeout: 60_000 },
});
