import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    exclude: ["test/build-runtime.test.ts"],
    hookTimeout: 30_000,
    testTimeout: 10_000,
  },
});
