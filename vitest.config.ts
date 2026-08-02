import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Mirrors tsconfig's `@/*` path alias so tests import the same specifiers
  // the app does, rather than a parallel set of relative paths that drift.
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      // `server-only`'s default entry throws on purpose — it is a marker the
      // React bundler resolves away under the `react-server` condition, and
      // there is no bundler here. Without this alias, importing any server
      // module (and therefore testing any route handler) fails at import time
      // with "cannot be imported from a Client Component". Points at the same
      // empty file the production build selects.
      "server-only": path.resolve(__dirname, "node_modules/server-only/empty.js"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 20000,
    hookTimeout: 20000,
  },
});
