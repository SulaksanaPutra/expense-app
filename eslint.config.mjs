import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettierConfig from "eslint-config-prettier";

const REACT_NEXT_FILES = [
  "src/app/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
  "src/components/**/*.{js,jsx,mjs,ts,tsx,mts,cts}",
  "tests/**/*.{jsx,tsx}",
];

const scopedNextVitals = nextVitals.flatMap((entry) => {
  if (entry.name === "next" && entry.rules) {
    const importRules = {};
    const reactNextRules = {};
    for (const [ruleName, ruleConfig] of Object.entries(entry.rules)) {
      if (ruleName.startsWith("import/")) {
        importRules[ruleName] = ruleConfig;
      } else {
        reactNextRules[ruleName] = ruleConfig;
      }
    }
    const { import: importPlugin, ...reactNextPlugins } = entry.plugins ?? {};
    const { react: _reactSettings, ...importSettings } = entry.settings ?? {};
    void _reactSettings;

    return [
      {
        name: "next/base-imports",
        files: entry.files,
        languageOptions: entry.languageOptions,
        plugins: importPlugin ? { import: importPlugin } : {},
        settings: importSettings,
        rules: importRules,
      },
      {
        name: "next/react-and-next",
        files: REACT_NEXT_FILES,
        ignores: ["src/app/api/**"],
        plugins: reactNextPlugins,
        settings: {
          react: { version: "19.2" },
        },
        rules: reactNextRules,
      },
    ];
  }

  if (entry.name === "next/core-web-vitals") {
    return [
      {
        ...entry,
        files: REACT_NEXT_FILES,
        ignores: ["src/app/api/**"],
      },
    ];
  }

  return [entry];
});

const eslintConfig = defineConfig([
  {
    linterOptions: {
      reportUnusedDisableDirectives: "error",
    },
  },
  ...scopedNextVitals,
  ...nextTs,
  {
    files: ["src/app/layout.tsx"],
    rules: {
      "@next/next/no-page-custom-font": "off",
    },
  },
  {
    files: ["src/components/ui/avatar.tsx"],
    rules: {
      "@next/next/no-img-element": "off",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@hono/zod-openapi", "@hono/zod-openapi/*"],
              message:
                "@hono/zod-openapi is forbidden; use direct Hono catch-all dispatch and controller-owned Zod validation.",
            },
            {
              group: ["@/routes", "@/routes/*"],
              message:
                "src/routes/ is forbidden; dispatch directly from src/app/api/[[...route]]/route.ts to src/controllers/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "src/components/**/*.{ts,tsx}",
      "src/app/**/components/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@hono/zod-openapi", "@hono/zod-openapi/*"],
              message: "@hono/zod-openapi is forbidden.",
            },
            {
              group: ["@/lib/supabase", "@/lib/supabase/*", "@supabase/*"],
              message:
                "Client components must not import Supabase SDKs or server Supabase clients. Call API routes instead.",
            },
            {
              group: ["@/services", "@/services/*"],
              message:
                "Client components must not import server-only domain services under src/services/.",
            },
            {
              group: [
                "@/controllers",
                "@/controllers/*",
                "@/routes",
                "@/routes/*",
              ],
              message:
                "Client components must not import server-only controllers or routes.",
            },
            {
              group: ["@/types", "@/types/*"],
              message:
                "Client components must not import server-only domain entities or database types. Import DTOs from @/dto/* instead.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/utils/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@hono/zod-openapi", "@hono/zod-openapi/*"],
              message: "@hono/zod-openapi is forbidden.",
            },
            {
              group: ["@/lib/supabase", "@/lib/supabase/*", "@supabase/*"],
              message:
                "Pure utils must not import Supabase SDKs or server Supabase clients.",
            },
            {
              group: ["@/services", "@/services/*"],
              message:
                "Pure utils must not import server-only domain services under src/services/.",
            },
            {
              group: [
                "@/controllers",
                "@/controllers/*",
                "@/routes",
                "@/routes/*",
              ],
              message:
                "Pure utils must not import server-only controllers or routes.",
            },
            {
              group: ["@/types/database", "@/types/database/*"],
              message:
                "Pure utils must not import database types under src/types/database.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "src/services/**/*.ts",
      "src/controllers/**/*.ts",
      "src/utils/**/*.ts",
      "src/lib/**/*.ts",
      "src/app/api/[[...route]]/route.ts",
    ],
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/explicit-function-return-type": [
        "error",
        {
          allowTypedFunctionExpressions: true,
          allowHigherOrderFunctions: true,
        },
      ],
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  globalIgnores([
    ".next/**",
    ".stryker-tmp/**",
    "out/**",
    "build/**",
    "coverage/**",
    ".opencode/**",
    ".hook/**",
    ".verification/**",
    "_trusted_verifications/**",
    "verifications/**",
    ".stitch/**",
    "reports/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
  ]),
  prettierConfig,
]);

export default eslintConfig;
