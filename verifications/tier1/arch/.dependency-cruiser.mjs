// verifications/tier1/arch/.dependency-cruiser.mjs
// Protected Tier 1 architecture boundary rules for LedgerSplit (ADR-0010 + Phase 1C + 003v5).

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
      name: "no-components-to-app",
      severity: "error",
      comment:
        "Shared, shell, and UI components under src/components/** must never import upward from src/app/**.",
      from: {
        path: "^src/components/",
      },
      to: {
        path: "^src/app/",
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
      name: "controllers-only-from-route-entrypoints",
      severity: "error",
      comment:
        "Only Next.js App Router entrypoints (src/app/**/page.tsx, layout.tsx, route.ts) may import src/controllers/** (never src/app/**/utils/**, src/app/**/hooks/**, or client components).",
      from: {
        path: "^src/app/",
        pathNot: [
          "^src/app/(?:page|layout|route)\\.tsx?$",
          "^src/app/.+/(?:page|layout|route)\\.tsx?$",
        ],
      },
      to: {
        path: "^src/controllers/",
      },
    },
    {
      name: "no-controllers-to-lib-security",
      severity: "error",
      comment:
        "Controllers must not import src/lib/security/**; keep security middleware in src/app/api/[[...route]]/route.ts and src/proxy.ts.",
      from: {
        path: "^src/controllers/",
      },
      to: {
        path: "^src/lib/security/",
      },
    },
    {
      name: "no-lib-to-services-or-controllers",
      severity: "error",
      comment:
        "src/lib/** is foundational infrastructure and must never import upward from src/services/** or src/controllers/**.",
      from: {
        path: "^src/lib/",
      },
      to: {
        path: ["^src/services/", "^src/controllers/"],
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
        "DTOs in src/dto/ may only import canonical entities in src/types/ (excluding database.ts), sibling src/dto/ files, or src/lib/transform/; never supabase/auth/security/services/controllers/app.",
      from: {
        path: "^src/dto/",
      },
      to: {
        pathNot: [
          "^src/dto/",
          "^src/types/(?!database(\\.ts)?$)",
          "^src/lib/transform/",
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
        "Presentational UI primitives under src/components/ui/ must not import DTOs, HTTP utils, shared/shell components, Supabase clients, hooks, Next.js navigation/link/router, or App Router modules.",
      from: {
        path: "^src/components/ui/",
      },
      to: {
        path: [
          "^src/(lib/supabase|lib/api|app|hooks|stores)/",
          "^src/app/.+/hooks/",
          "^src/dto/",
          "^src/utils/http",
          "^src/components/(shared|shell)/",
          "(^|/)next/(navigation|link|router)",
        ],
      },
    },
    {
      name: "proxy-and-middleware-purity",
      severity: "error",
      comment:
        "src/proxy.ts and src/middleware.ts must only import next/server, src/lib/supabase/middleware, src/types/common, or src/lib/security/rate-limit; never services, controllers, DTOs, app routes, or admin/server Supabase clients.",
      from: {
        path: "^src/(proxy|middleware)\\.ts$",
      },
      to: {
        path: [
          "^src/(services|controllers|dto|app)/",
          "^src/lib/supabase/(admin|server)",
          "(^|/)@supabase/",
        ],
      },
    },
    {
      name: "no-service-role-in-client",
      severity: "error",
      comment:
        "Client UI components and non-API App Router modules must never import the privileged Supabase admin client.",
      from: {
        path: "^src/(components|app)/",
        pathNot: "^src/app/api/",
      },
      to: {
        path: "^src/lib/supabase/admin",
      },
    },
    {
      name: "no-cross-route-private-imports",
      severity: "error",
      comment:
        "Route files inside a route group (e.g. src/app/(group)/<route>/) must not import another route's private components/, hooks/, or utils/; promote shared code to src/components/shared/ or src/utils/.",
      from: {
        path: "^src/app/\\(([^/]+)\\)/([^/]+)/",
      },
      to: {
        path: "^src/app/.+/_?(components|hooks|utils)/",
        pathNot: "^src/app/\\($1\\)/$2/",
      },
    },
    {
      name: "no-cross-route-private-imports-ungrouped",
      severity: "error",
      comment:
        "Top-level route files (e.g. src/app/<route>/) must not import another route's private components/, hooks/, or utils/; promote shared code to src/components/shared/ or src/utils/.",
      from: {
        path: "^src/app/([^/()]+)/",
      },
      to: {
        path: "^src/app/.+/_?(components|hooks|utils)/",
        pathNot: "^src/app/$1/",
      },
    },
    {
      name: "no-root-app-to-nested-route-private-imports",
      severity: "error",
      comment:
        "Root src/app/*.tsx files must not import nested route-private components/, hooks/, or utils/.",
      from: {
        path: "^src/app/[^/]+\\.tsx?$",
      },
      to: {
        path: "^src/app/.+/_?(components|hooks|utils)/",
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
      severity: "error",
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
