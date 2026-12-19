import { defineConfig, devices } from "@playwright/test";

/** End-to-end tests against the real stack: the nginx web image in front of
 * the API and Postgres (docker/compose/docker-compose.web.yml). */
export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8080",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
