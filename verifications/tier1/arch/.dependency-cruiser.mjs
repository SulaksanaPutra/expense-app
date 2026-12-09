// verifications/tier1/arch/.dependency-cruiser.mjs
// Protected Tier 1 architecture boundary rules for LedgerSplit (ADR-0010 + Phase 1C).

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
      name: "no-zod-openapi",
      severity: "error",
      comment:
        "@hono/zod-openapi is forbidden; use direct Hono catch-all dispatch and controller-owned Zod validation.",
      from: {
        path: "^src/",
      },
      to: {
        path: "(^|/)@hono/zod-openapi",
      },
    },
    {
      name: "database-types-boundary",
      severity: "error",
      comment:
        "ONLY src/lib/supabase/ may import src/types/database.ts (ADR-0010 Section 11).",
      from: {
        path: "^src/",
        pathNot: ["^src/lib/supabase/", "^src/types/database(\\.ts)?$"],
      },
      to: {
        path: "^src/types/database(\\.ts)?$",
      },
    },
    {
      name: "no-client-to-entities-or-controllers",
      severity: "error",
      comment:
        "Client UI (src/components/**, src/app/**/components/**) cannot import src/types/**, src/controllers/**, src/services/**, src/lib/supabase/**, or @supabase/*.",
      from: {
        path: "^src/(components|app/.*/components)/",
      },
      to: {
        path: [
          "^src/types/",
          "^src/controllers/",
          "^src/services/",
          "^src/lib/(supabase|auth|security)/",
          "(^|/)@supabase/",
        ],
      },
    },
    {
      name: "no-app-to-supabase",
      severity: "error",
      comment:
        "src/app/** and src/controllers/** cannot import src/lib/supabase/** or @supabase/*.",
      from: {
        path: "^src/(app|controllers)/",
      },
      to: {
        path: ["^src/lib/supabase/", "(^|/)@supabase/"],
      },
    },
    {
      name: "no-app-direct-services",
      severity: "error",
      comment:
        "src/app/** calls src/controllers/**, never src/services/** directly (except src/app/api/[[...route]]/route.ts importing src/services/session.service.ts).",
      from: {
        path: "^src/app/",
      },
      to: {
        path: "^src/services/",
        pathNot: "^src/services/session\\.service\\.ts$",
      },
    },
    {
      name: "no-app-non-catchall-services",
      severity: "error",
      comment:
        "Only src/app/api/[[...route]]/route.ts may import src/services/session.service.ts; SSR pages and layouts must call src/controllers/**.",
      from: {
        path: "^src/app/",
        pathNot: "^src/app/api/\\[\\[\\.\\.\\.route\\]\\]/route\\.ts$",
      },
      to: {
        path: "^src/services/",
      },
    },
    {
      name: "no-cross-service-imports",
      severity: "error",
      comment:
        "src/services/<domain>.service.ts cannot import sibling domain services (only session.service.ts).",
      from: {
        path: "^src/services/[^/]+\\.service\\.ts$",
      },
      to: {
        path: "^src/services/[^/]+\\.service\\.ts$",
        pathNot: "^src/services/session\\.service\\.ts$",
      },
    },
    {
      name: "no-utils-to-services-or-types",
      severity: "error",
      comment:
        "src/utils/** cannot import src/services/**, src/controllers/**, src/lib/**, src/components/**, src/app/**, or @supabase/* (src/dto/** and src/types/** except database.ts are allowed for typed util I/O).",
      from: {
        path: "^src/utils/",
      },
      to: {
        path: [
          "^src/(services|controllers|lib|components|app)/",
          "(^|/)@supabase/",
        ],
      },
    },
    {
      name: "no-types-to-runtime",
      severity: "error",
      comment:
        "src/types/<domain>.ts may define types/interfaces and pure `as const` domain constant objects, and may only import sibling src/types/ files (never database.ts, src/dto/, src/controllers/, src/services/, src/app/, src/components/, or src/lib/).",
      from: {
        path: "^src/types/",
        pathNot: ["^src/types/database\\.ts$", "^src/types/index\\.ts$"],
      },
      to: {
        pathNot: "^src/types/(?!database(\\.ts)?$)",
      },
    },
    {
      name: "no-dto-to-runtime",
      severity: "error",
      comment:
        "DTOs in src/dto/ may only import canonical entities in src/types/ (excluding database.ts), sibling src/dto/ files, or src/lib/transform.ts; never supabase/auth/security/services/controllers/app.",
      from: {
        path: "^src/dto/",
      },
      to: {
        pathNot: [
          "^src/dto/",
          "^src/types/(?!database(\\.ts)?$)",
          "^src/lib/transform(\\.ts)?$",
        ],
      },
    },
    {
      name: "no-services-to-ui-or-app",
      severity: "error",
      comment:
        "Server modules under src/services/, src/controllers/, and src/lib/ must never import UI components under src/components/ or App Router modules under src/app/.",
      from: {
        path: "^src/(services|controllers|lib)/",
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
        "Client UI components under src/components/ must never import the privileged Supabase admin client.",
      from: {
        path: "^src/components/",
      },
      to: {
        path: "^src/lib/supabase/admin",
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
