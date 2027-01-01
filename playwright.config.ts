import { defineConfig, devices } from "@playwright/test";

const url = "http://localhost:4327";
const phone = { viewport: { width: 320, height: 568 }, hasTouch: true };

export default defineConfig({
  testDir: "e2e",
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: url, locale: "pt-BR", trace: "retain-on-failure" },
  projects: [
    { name: "chromium-portrait", use: { ...devices["Desktop Chrome"], ...phone } },
    {
      name: "chromium-landscape",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 568, height: 320 },
        hasTouch: true,
      },
    },
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-portrait", use: { ...devices["Desktop Safari"], ...phone } },
  ],
  webServer: {
    command: "pnpm build && pnpm --filter @mister/web preview --port 4327 --strictPort",
    url,
  },
});
