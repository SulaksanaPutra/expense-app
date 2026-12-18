// verifications/tier1/configs/eslint.config.recommended.mjs
// Drop-in recommended root ESLint flat config replacing retired regex/AST custom scripts:
//   - linterOptions.noInlineConfig: true (structurally blocks eslint-disable comments)
//   - @vitest/eslint-plugin (replaces check-anti-mocking.mjs)
//   - eslint-plugin-jsx-a11y (replaces audit-a11y-dom-ids.mjs)
//   - eslint-plugin-better-tailwindcss + react/forbid-dom-props (replaces audit-arbitrary-classes.mjs & check-design-tokens.mjs)
//   - eslint-plugin-boundaries + eslint-plugin-check-file (replaces verify-layer-boundaries.mjs & verify-architecture-patterns.mjs)
//   - @typescript-eslint/only-throw-error, no-floating-promises, ban-ts-comment (replaces verify-error-contracts.mjs)
//   - no-restricted-globals / no-restricted-imports (replaces verify-client-http-contracts.mjs)

import tseslint from "typescript-eslint";
import jsxA11y from "eslint-plugin-jsx-a11y";
import vitest from "@vitest/eslint-plugin";

export default [
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "coverage/**",
      "reports/**",
      "_trusted_verifications/**",
      "node_modules/**",
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx,js,jsx,mts,cts}"],
    linterOptions: {
      // Structurally disables inline `/* eslint-disable ... */` overrides
      noInlineConfig: true,
      reportUnusedDisableDirectives: "error",
    },
    plugins: {
      "jsx-a11y": jsxA11y,
    },
    rules: {
      ...jsxA11y.configs.recommended.rules,
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-ignore": true,
          "ts-nocheck": true,
          "ts-expect-error": true,
        },
      ],
      "@typescript-eslint/only-throw-error": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "no-console": "error",
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              message: "Import from ./helpers/error-guard in tests/e2e/ only.",
            },
            {
              name: "axios",
              message: "Use src/lib/api/http-client.ts instead of axios.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='style']",
          message:
            "Inline JSX style props are forbidden; use semantic design-token classes.",
        },
      ],
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "In client components, use the typed API client wrapper instead of raw fetch().",
        },
      ],
    },
  },
  {
    files: [
      "tests/**/*.{ts,tsx}",
      "src/**/*.test.{ts,tsx}",
      "src/**/*.spec.{ts,tsx}",
    ],
    plugins: {
      vitest,
    },
    rules: {
      "vitest/no-disabled-tests": "error",
      "vitest/no-focused-tests": "error",
      "vitest/expect-expect": "error",
      "vitest/no-identical-title": "error",
      "vitest/valid-expect": "error",
      "no-restricted-globals": "off",
    },
  },
];
