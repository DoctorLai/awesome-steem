import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.mjs"],
    coverage: {
      provider: "v8",
      // The site generator. website/assets/ runs in the browser, not in Node.
      include: ["website/*.mjs"],
      reporter: ["text", "json-summary", "json"],
      reportOnFailure: true,
      // .github/workflows/pages.yml reads these numbers for the pull request comment.
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
      },
    },
  },
});
