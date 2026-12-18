import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.mjs"],
    coverage: {
      provider: "v8",
      // The site generator, the page script (tested in jsdom), and the badge script.
      include: ["website/*.mjs", "website/assets/*.js", "scripts/*.mjs"],
      reporter: ["text", "json-summary", "json"],
      reportOnFailure: true,
      // .github/workflows/ci.yml reads these numbers for the pull request comment.
      thresholds: {
        lines: 80,
        branches: 80,
        functions: 80,
        statements: 80,
      },
    },
  },
});
