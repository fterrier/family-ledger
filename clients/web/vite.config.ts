import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { msw } from "msw/vite";
import { defineConfig } from "vitest/config";

// The browser talks to the API under /api on its own origin: nginx proxies it
// in production, this dev server proxies it in development.
const apiTarget = process.env.FAMILY_LEDGER_API_URL ?? "http://localhost:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        // Serves the mock service worker to the test browser only.
        plugins: [msw({ mode: "worker-only" })],
        test: {
          name: "browser",
          include: ["src/**/*.test.tsx"],
          setupFiles: ["src/testing/setup-browser.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
