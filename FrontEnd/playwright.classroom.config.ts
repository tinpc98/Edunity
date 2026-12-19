import { defineConfig } from "@playwright/test";
import { fileURLToPath } from "url";
import path from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  testDir: path.resolve(__dirname, "e2e"),
  testMatch: /classroom-layout-context\.spec\.ts$/,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4174",
    browserName: "chromium",
    ...(process.platform === "win32" ? { channel: "msedge" as const } : {}),
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: "node ./node_modules/vite/bin/vite.js --host=127.0.0.1 --port=4174",
    port: 4174,
    cwd: __dirname,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
