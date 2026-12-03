import {
  defineConfig,
  devices,
  type ReporterDescription,
} from "@playwright/test";

const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ??
  process.env.QA_BASE_URL ??
  "http://localhost:5173";
const apiURL = process.env.QA_API_URL ?? "http://localhost:4318";

const reporters: ReporterDescription[] = [["list"]];

if (process.env.PLAYWRIGHT_JSON_OUTPUT_NAME) {
  reporters.push([
    "json",
    { outputFile: process.env.PLAYWRIGHT_JSON_OUTPUT_NAME },
  ]);
}

reporters.push([
  "html",
  {
    outputFolder:
      process.env.PLAYWRIGHT_HTML_OUTPUT_DIR ?? "playwright-report",
    open: "never",
  },
]);

export default defineConfig({
  testDir: ".",
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: reporters,
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR ?? "test-results",
  use: {
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "e2e",
      testDir: "./specs",
      use: { ...devices["Desktop Chrome"], baseURL },
    },
    {
      name: "api",
      testDir: "./api",
      use: { baseURL: apiURL },
    },
  ],
});
