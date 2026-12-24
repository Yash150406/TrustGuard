import { defineConfig } from "vitest/config";

// These tests drive a real browser.
export default defineConfig({ test: { testTimeout: 30_000 } });
