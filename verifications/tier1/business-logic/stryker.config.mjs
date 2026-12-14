// verifications/tier1/business-logic/stryker.config.mjs
// Protected Tier 1 StrykerJS incremental mutation testing configuration for LedgerSplit.

// @ts-check
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  testRunner: "vitest",
  vitest: {
    configFile: "vitest.config.ts",
    related: true,
  },
  // Focus mutation budget on compact, high-value pure domain + HTTP/error contract modules
  mutate: [
    "src/utils/money.ts",
    "src/lib/expense-splits.ts",
    "src/lib/ledger-guards.ts",
    "src/utils/split-preview.ts",
    "src/utils/cycles.ts",
    "src/utils/http.ts",
    "src/lib/errors/http.ts",
    "src/lib/supabase/wrapper.ts",
  ],
  incremental: true,
  incrementalFile: "reports/stryker-incremental.json",
  cleanTempDir: "always",
  ignorePatterns: [".stitch", "reports", ".next", "e2e", "docs"],
  reporters: ["progress", "clear-text", "json", "html"],
  thresholds: {
    high: 85,
    low: 75,
    break: 70,
  },
};

export default config;
