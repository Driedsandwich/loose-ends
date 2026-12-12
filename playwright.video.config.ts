import { defineConfig } from "@playwright/test";
import browserConfig from "./playwright.config.js";

export default defineConfig({
  ...browserConfig,
  testDir: "./video",
  timeout: 150_000,
});
