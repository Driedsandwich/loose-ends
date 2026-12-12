import { defineConfig } from "@playwright/test";

const appPath = "/loose-ends/";
const previewUrl = "http://127.0.0.1:43179" + appPath;

export default defineConfig({
  testDir: "./e2e",
  use: {
    baseURL: previewUrl,
    viewport: { width: 1600, height: 1000 },
    timezoneId: "Asia/Tokyo",
  },
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${new URL(previewUrl).port} --strictPort --base ${appPath}`,
    url: previewUrl,
    reuseExistingServer: false,
  },
});
