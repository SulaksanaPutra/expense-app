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
  // Filter out type-invalid mutants early so mutation scores reflect real behavioral gaps
  checkers: ["typescript"],
  tsconfigFile: "tsconfig.json",
  // Dynamically cover pure domain utils, core lib helpers, and business services
  mutate: [
    "src/utils/**/*.ts",
    "src/lib/**/*.ts",
    "src/services/**/*.ts",
    "src/controllers/**/*.ts",
    "src/app/api/**/*.ts",
    "src/lib/supabase/**/*.ts",
    "!src/**/*.test.ts",
    "!src/**/*.spec.ts",
    "!src/**/*.d.ts",
    "!src/**/index.ts",
    "!src/utils/design-tokens.ts",
    "!src/lib/supabase/admin.ts",
    "!src/lib/supabase/server.ts",
    "!src/lib/supabase/mock.ts",
    "!src/lib/supabase/mock-rpc.ts",
    "!src/lib/supabase/mock-state.ts",
  ],
  incremental: true,
  incrementalFile: "reports/stryker-incremental.json",
  jsonReporter: {
    fileName: "reports/mutation/mutation.json",
  },
  cleanTempDir: "always",
  timeoutMS: 30000,
  concurrency: 4,
  ignorePatterns: [".stitch", "/reports", ".next", "tests/e2e", "docs"],
  reporters: ["progress", "clear-text", "json", "html"],
  thresholds: {
    high: 85,
    low: 75,
    break: 70,
  },
};

export default config;
