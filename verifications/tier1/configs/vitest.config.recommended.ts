// verifications/tier1/configs/vitest.config.recommended.ts
// Drop-in recommended Vitest config enforcing assertion integrity (Audit C-32).

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    allowOnly: false,
    passWithNoTests: false,
    expect: {
      requireAssertions: true,
    },
    reporters: ["default", "json"],
    outputFile: {
      json: "reports/vitest.json",
    },
  },
});
