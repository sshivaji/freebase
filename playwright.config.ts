import { defineConfig } from "@playwright/test";
const port = Number(process.env.FREEBASE_TEST_PORT || 5187);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error("FREEBASE_TEST_PORT must be an unprivileged TCP port (1024–65535).");
const baseURL = new URL(process.env.FREEBASE_BASE || "/freebase/", `http://127.0.0.1:${port}`).href;
const browser = process.env.FREEBASE_BROWSER || "chromium";
if (browser !== "chromium" && browser !== "firefox" && browser !== "webkit")
  throw new Error("FREEBASE_BROWSER must be chromium, firefox or webkit.");
const production = process.env.FREEBASE_TEST_PREVIEW === "1";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  outputDir: `test-results/${browser}${production ? "-production" : ""}`,
  workers: 1,
  timeout: 60000,
  use: {
    baseURL,
    browserName: browser,
    headless: true,
    viewport: { width: 1440, height: 1060 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    launchOptions: browser === "chromium" ? { executablePath: process.env.FREEBASE_CHROMIUM } : {},
  },
  webServer: {
    // Normal regressions never contact TWIC or change their fixtures on startup.
    // TWIC-specific tests intercept the local download routes.
    env: { FREEBASE_TWIC: "0" },
    command: `npm run ${production ? "preview" : "dev"} -- --port ${port}`,
    url: baseURL,
    // Never use the user's running app or browser data for automated tests.
    reuseExistingServer: process.env.FREEBASE_REUSE_TEST_SERVER === "1",
  },
});
