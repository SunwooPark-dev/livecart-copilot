import { defineConfig } from "@playwright/test";

// BASE_URL=https://livecart-copilot.vercel.app npx playwright test  -> run against the hosted app.
const hosted = process.env.BASE_URL;

export default defineConfig({
  testDir: "./tests/ux",
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    browserName: "chromium",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    baseURL: hosted ?? "http://127.0.0.1:4173",
    screenshot: "off",
  },
  webServer: hosted
    ? undefined
    : {
    command: "npx vite preview --host 127.0.0.1 --port 4173 --strictPort",
    port: 4173,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
