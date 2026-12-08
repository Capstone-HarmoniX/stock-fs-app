import { defineConfig } from "@playwright/test";

const DB_PORT = 54330;
const APP_PORT = 3100;
const SECRET = "e2e-only-secret-at-least-32-characters-long";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "e2e-site/playwright",
  use: { baseURL: `http://localhost:${APP_PORT}`, video: "on", screenshot: "on", trace: "on" },
  webServer: [
    {
      command: "npx tsx e2e/db-server.ts",
      wait: { stdout: /e2e db ready/ },
      reuseExistingServer: false,
      timeout: 120_000,
      env: { AUTH_JWT_SECRET: SECRET, E2E_DB_PORT: String(DB_PORT) },
    },
    {
      command: `npx next start -p ${APP_PORT}`,
      url: `http://localhost:${APP_PORT}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        AUTH_JWT_SECRET: SECRET,
        DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres`,
        DATABASE_POOL_MAX: "1",
        NEXT_DIST_DIR: ".next-e2e",
      },
    },
  ],
});
