import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname) },
  },
  test: {
    // The default forks/threads pools no longer start test files here (vitest 5.0.3, Node 24): unit files fail at
    // describe() with "Cannot read properties of undefined (reading 'config')" and integration files with "Vitest
    // failed to find the runner". vmThreads runs both. Every project inherits this (extends: true).
    pool: "vmThreads",
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["tests/unit/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          setupFiles: ["tests/integration/setup.ts"],
          // Tests share one dev database; run files one after another.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
      {
        // AI accuracy study (docs/validation/ai-accuracy-protocol.md). Skipped unless AI_EVAL=1: it spends API credits.
        extends: true,
        test: {
          name: "ai-eval",
          include: ["tests/ai-eval/**/*.eval.ts"],
          environment: "node",
        },
      },
      {
        // Client demo evidence on DEV (docs/trust/evidence). Skipped unless EVIDENCE=1: it builds a large study.
        extends: true,
        test: {
          name: "evidence",
          include: ["tests/evidence/**/*.evidence.ts"],
          environment: "node",
          setupFiles: ["tests/integration/setup.ts"],
          fileParallelism: false,
          testTimeout: 900_000,
          hookTimeout: 900_000,
        },
      },
    ],
  },
});
