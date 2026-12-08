// verifications/tier1/arch/.dependency-cruiser.mjs
// Protected Tier 1 architecture boundary rules for LedgerSplit (hardened from .dependency-cruiser.cjs).

/** @type {import("dependency-cruiser").IConfiguration} */
const config = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment:
        "Circular dependencies complicate modular reasoning and deterministic bundling.",
      from: {
        path: "^src/",
      },
      to: {
        circular: true,
      },
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      comment: "Prevent broken or missing module references.",
      from: {
        path: "^src/",
      },
      to: {
        couldNotResolve: true,
        pathNot: "\\?url$",
      },
    },
    {
      name: "no-client-to-supabase",
      severity: "error",
      comment:
        "Client components must never import @/lib/supabase/* or @supabase/* SDKs.",
      from: {
        path: "^src/(components|app/.*/components)/",
      },
      to: {
        path: ["^src/lib/supabase/", "(^|/)@supabase/"],
      },
    },
    {
      name: "no-client-to-services",
      severity: "error",
      comment:
        "Client components must never import server-only domain services under src/services/.",
      from: {
        path: "^src/(components|app/.*/components)/",
      },
      to: {
        path: "^src/services/",
      },
    },
    {
      name: "no-client-to-server-infra",
      severity: "error",
      comment:
        "Client components must never import server-only auth/security/supabase infrastructure under src/lib/.",
      from: {
        path: "^src/(components|app/.*/components)/",
      },
      to: {
        path: "^src/lib/(auth|security|supabase)/",
      },
    },
    {
      name: "database-types-boundary",
      severity: "error",
      comment:
        "Only src/dto/, src/services/, and src/lib/ server infra may import src/types/database.ts; never src/components/**, src/utils/**, or src/app/**/page.tsx.",
      from: {
        path: "^src/",
        pathNot: [
          "^src/dto/",
          "^src/services/",
          "^src/lib/(supabase|auth|security)/",
          "^src/types/database(\\.ts)?$",
        ],
      },
      to: {
        path: "^src/types/database(\\.ts)?$",
      },
    },
    {
      name: "no-dto-to-runtime",
      severity: "error",
      comment:
        "DTOs in src/dto/ may only import src/types/database or sibling src/dto/ files; never runtime code.",
      from: {
        path: "^src/dto/",
      },
      to: {
        pathNot: ["^src/dto/", "^src/types/database(\\.ts)?$"],
      },
    },
    {
      name: "no-utils-to-domain",
      severity: "error",
      comment:
        "Client-safe utilities under src/utils/ or src/lib/utils/ must never import src/lib/, src/services/, src/app/, src/components/, or @supabase/*.",
      from: {
        path: "^src/(lib/)?utils/",
      },
      to: {
        path: ["^src/(lib|services|app|components)/", "(^|/)@supabase/"],
      },
    },
    {
      name: "no-services-to-ui-or-app",
      severity: "error",
      comment:
        "Domain services under src/services/ and src/lib/ must never import UI components under src/components/ or App Router modules under src/app/.",
      from: {
        path: "^src/(services|lib)/",
      },
      to: {
        path: "^src/(components|app)/",
      },
    },
    {
      name: "no-lib-to-components",
      severity: "error",
      comment:
        "Domain and service modules under src/lib/ must not import UI components under src/components/ or routes under src/app/.",
      from: {
        path: "^src/lib/",
      },
      to: {
        path: "^src/(components|app)/",
      },
    },
    {
      name: "ui-primitives-must-be-pure",
      severity: "error",
      comment:
        "Presentational UI primitives under src/components/ui/ must not import Supabase clients or Next.js route modules.",
      from: {
        path: "^src/components/ui/",
      },
      to: {
        path: "^src/(lib/supabase|app)/",
      },
    },
    {
      name: "no-service-role-in-client",
      severity: "error",
      comment:
        "Client UI components under src/components/ must never import the privileged Supabase admin client ('use client' files under src/app/ are enforced by Semgrep ledgersplit-service-role-client-leak).",
      from: {
        path: "^src/components/",
      },
      to: {
        path: "^src/lib/supabase/admin",
      },
    },
    {
      name: "no-ssr-direct-supabase",
      severity: "error",
      comment:
        "SSR pages and layouts under src/app/ must wire through domain services (src/services/) and auth guards (src/lib/auth/), never importing @/lib/supabase/* or @supabase/* directly.",
      from: {
        path: "^src/app/",
        pathNot: "^src/app/(api|auth)/",
      },
      to: {
        path: ["^src/lib/supabase/", "(^|/)@supabase/"],
      },
    },
    {
      name: "no-page-component-cross-import",
      severity: "error",
      comment:
        "Page-colocated components under src/app/<route>/components/ must not import from sibling route components/ directories; promote shared code to src/components/shared/.",
      from: {
        path: "^src/app/(?:\\(app\\)/|join/\\[)?([a-zA-Z0-9_-]+)\\]?/components/",
      },
      to: {
        path: "^src/app/.+/components/",
        pathNot: "^src/app/(?:\\(app\\)/|join/\\[)?$1\\]?/components/",
      },
    },
    {
      name: "no-non-package-json",
      severity: "error",
      comment: "Do not depend on packages not declared in package.json.",
      from: {
        path: "^src/",
      },
      to: {
        dependencyTypes: ["npm-no-pkg", "npm-unknown"],
      },
    },
    {
      name: "not-to-deprecated",
      severity: "warn",
      comment: "Avoid depending on deprecated core or npm modules.",
      from: {
        path: "^src/",
      },
      to: {
        dependencyTypes: ["deprecated"],
      },
    },
  ],
  options: {
    doNotFollow: {
      path: [
        "(^|/)node_modules(/|$)",
        "(^|/)\\.next(/|$)",
        "(^|/)out(/|$)",
        "(^|/)build(/|$)",
        "(^|/)coverage(/|$)",
      ],
    },
    exclude: {
      path: [
        "^node_modules/",
        "^\\.next/",
        "\\.(test|spec)\\.(ts|tsx|js|jsx|mjs|cjs)$",
        "^src/.*\\.d\\.ts$",
      ],
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: "tsconfig.json",
    },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
      mainFields: ["module", "main", "types", "typings"],
    },
    reporterOptions: {
      dot: {
        collapsePattern: "^src/[^/]+",
      },
    },
  },
};

export default config;
