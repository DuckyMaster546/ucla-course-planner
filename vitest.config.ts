import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@ucla-course-planner/core": path.resolve(__dirname, "packages/planner-core/src/index.ts"),
    },
  },
  test: { include: ["tests/**/*.test.ts"] },
});
