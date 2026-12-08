import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: [
      "src/components/**/*.{ts,tsx}",
      "src/app/**/components/**/*.{ts,tsx}",
      "src/utils/**/*.{ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/supabase", "@/lib/supabase/*", "@supabase/*"],
              message:
                "Client components and utils must not import Supabase SDKs or server Supabase clients. Call API routes instead.",
            },
            {
              group: ["@/services", "@/services/*"],
              message:
                "Client components and utils must not import server-only domain services under src/services/.",
            },
            {
              group: ["@/controllers", "@/controllers/*", "@/routes", "@/routes/*"],
              message:
                "Client components and utils must not import server-only controllers or routes.",
            },
            {
              group: ["@/types", "@/types/*"],
              message:
                "Client components and utils must not import server-only domain entities or database types. Import DTOs from @/dto/* instead.",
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
      "src/routes/**/*.ts",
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
