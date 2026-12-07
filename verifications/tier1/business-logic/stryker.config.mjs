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
  // Focus mutation budget on compact, high-value pure domain money, split, and cycle modules
  mutate: [
    "src/utils/money.ts",
    "src/lib/expenses/split-engine.ts",
    "src/lib/expenses/debt-simplification.ts",
    "src/utils/cycles.ts",
  ],
  incremental: true,
  incrementalFile: "reports/stryker-incremental.json",
  cleanTempDir: "always",
  reporters: ["progress", "clear-text", "json", "html"],
  thresholds: {
    high: 85,
    low: 75,
    break: 70,
  },
};

export default config;
