import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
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
              group: ["@/controllers", "@/controllers/*", "@/routes", "@/routes/*"],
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
              group: ["@/controllers", "@/controllers/*", "@/routes", "@/routes/*"],
              message:
                "Pure utils must not import server-only controllers or routes.",
            },
            {
              group: ["@/types", "@/types/*"],
              message:
                "Pure utils must not import domain entities or database types under src/types/.",
            },
            {
              group: ["@/dto", "@/dto/*"],
              message:
                "Pure utils must not import transfer objects under src/dto/.",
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
    "out/**",
    "build/**",
    ".opencode/**",
    "reports/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
