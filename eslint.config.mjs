import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/components/**/*.{ts,tsx}", "src/utils/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/supabase", "@/lib/supabase/*", "@supabase/*"],
              message:
                "Client components and utils must not import Supabase SDKs or server Supabase clients. Call BFF /api/* routes instead.",
            },
            {
              group: ["@/services", "@/services/*"],
              message:
                "Client components and utils must not import server-only domain services under src/services/.",
            },
            {
              group: ["@/types/database", "@/types/database/*"],
              message:
                "Client components and utils must not import raw database types. Import DTOs from @/dto/* instead.",
            },
          ],
        },
      ],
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
