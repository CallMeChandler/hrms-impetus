import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      "server-only": path.resolve(__dirname, "tests/stubs/empty.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      AUTH_SECRET: "test-secret-test-secret-test-secret-test-secret",
      FILE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      STORAGE_DIR: path.resolve(__dirname, ".data/test-storage"),
      DATABASE_URL: "",
      SMTP_HOST: "",
      HOLIDAY_SEED_FILE: path.resolve(__dirname, "seed-data/LIST OF HOLIDAYS _2027.xlsx"),
      OFFICIAL_ASSET_SEED_DIR: path.resolve(__dirname, "private/official-assets"),
    },
  },
});
