#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-layer-boundaries.mjs
 *
 * Deterministic Tier 1 architecture layer-boundary audit for LedgerSplit (ADR-0010 + Phase 1C).
 * Uses only Node built-ins (Node 18+ compatible) with zero external installs.
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-layer-boundaries.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const ALLOWED_COMPONENT_DIRS = new Set(["ui", "shell", "onboarding", "shared"]);
const ALLOWED_UTILS_FILES = new Set([
  "cn.ts",
  "cycles.ts",
  "design-tokens.ts",
  "export.ts",
  "formatters.ts",
  "money.ts",
  "split-preview.ts",
  "url-state.ts",
]);
const LEGACY_LIB_DOMAINS = new Set(["expenses", "groups", "settings"]);
const DROPPED_V1_FIELDS = [
  "exchangeRateSource",
  "originalAmountCents",
  "originalCurrency",
  "exchangeRate",
  "isRecurringGenerated",
  "recurringRuleId",
  "recurringRuleCount",
  "recurring_rule_count",
  "receiptStorageUsedBytes",
  "instantSettlementTag",
  "simplifyDebts",
  "leaseEndDate",
];

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "out" ||
      entry.name === "build" ||
      entry.name === "coverage"
    ) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(fullPath, out);
    } else if (entry.isFile() && CODE_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(fullPath);
    }
  }
  return out;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ");
}

function extractImportSpecifiers(content) {
  const specifiers = [];
  const patterns = [
    /(?:^|\n)\s*import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /(?:^|\n)\s*export\s+(?:type\s+)?(?:\*|\{[\s\S]*?\})\s+from\s+["']([^"']+)["']/g,
    /\bimport\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    let match;
    while ((match = re.exec(content)) !== null) {
      specifiers.push(match[1]);
    }
  }
  return specifiers;
}

function extractNamedDtoImports(content) {
  const names = [];
  const re =
    /import\s+(?:type\s+)?\{([\s\S]*?)\}\s+from\s+["']@\/dto(?:\/[^"']*)?["']/g;
  let match;
  while ((match = re.exec(content)) !== null) {
    const inner = match[1];
    for (const part of inner.split(",")) {
      const cleaned = part
        .replace(/\btype\b/g, "")
        .trim()
        .split(/\s+as\s+/)[0]
        .trim();
      if (cleaned) names.push(cleaned);
    }
  }
  return names;
}

function isUseClientFile(content) {
  return /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']\s*;?/.test(
    content,
  );
}

function isColocatedClientPath(rel) {
  return (
    rel.startsWith("src/components/") ||
    /^src\/app\/(?:.*\/)?components\//.test(rel)
  );
}

function extractTypeBlockBody(source, startIndex) {
  const afterEq = source.slice(startIndex);
  const braceIdx = afterEq.indexOf("{");
  const semiIdx = afterEq.indexOf(";");
  if (braceIdx !== -1 && (semiIdx === -1 || braceIdx < semiIdx)) {
    let depth = 0;
    for (let i = braceIdx; i < afterEq.length; i++) {
      if (afterEq[i] === "{") depth += 1;
      else if (afterEq[i] === "}") {
        depth -= 1;
        if (depth === 0) return afterEq.slice(braceIdx, i + 1);
      }
    }
  }
  if (semiIdx !== -1) {
    return afterEq.slice(0, semiIdx);
  }
  return afterEq.slice(0, 400);
}

function hasExportedFunctionWithParams(cleanContent) {
  const fnRe =
    /\bexport\s+(?:async\s+)?function\s+[A-Za-z0-9_]+\s*\(([^)]*)\)/g;
  let match;
  while ((match = fnRe.exec(cleanContent)) !== null) {
    if (match[1].trim().length > 0) return true;
  }
  const arrowRe =
    /\bexport\s+const\s+[A-Za-z0-9_]+\s*=\s*(?:async\s*)?\(([^)]*)\)\s*(?::[^=]+)?=>/g;
  while ((match = arrowRe.exec(cleanContent)) !== null) {
    if (match[1].trim().length > 0) return true;
  }
  return false;
}

/**
 * Runs deterministic layer-boundary checks against `rootDir`.
 *
 * @param {string} rootDir
 * @returns {{ ok: boolean, violations: Array<{ rule: string, file: string, detail: string }> }}
 */
export function auditLayerBoundaries(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const srcDir = path.join(resolvedRoot, "src");
  const testsDir = path.join(resolvedRoot, "tests");
  const violations = [];

  // 0. no-zod-openapi in package.json
  const pkgPath = path.join(resolvedRoot, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      if (
        pkg?.dependencies?.["@hono/zod-openapi"] ||
        pkg?.devDependencies?.["@hono/zod-openapi"]
      ) {
        violations.push({
          rule: "no-zod-openapi",
          file: "package.json",
          detail: "@hono/zod-openapi must not appear in package.json dependencies.",
        });
      }
    } catch {
      // Ignore malformed package.json in synthetic test fixtures
    }
  }

  // 1. Zero browser Supabase client module
  const browserClientPath = path.join(srcDir, "lib", "supabase", "client.ts");
  if (fs.existsSync(browserClientPath)) {
    violations.push({
      rule: "no-browser-supabase-client",
      file: "src/lib/supabase/client.ts",
      detail:
        "Browser Supabase client module src/lib/supabase/client.ts must not exist.",
    });
  }

  // 2. Top-level src/components/ colocation boundary: strictly {ui, shell, onboarding, shared}
  const componentsDir = path.join(srcDir, "components");
  if (fs.existsSync(componentsDir)) {
    for (const entry of fs.readdirSync(componentsDir, { withFileTypes: true })) {
      const relEntry = `src/components/${entry.name}`;
      if (entry.isDirectory()) {
        if (!ALLOWED_COMPONENT_DIRS.has(entry.name)) {
          violations.push({
            rule: "components-colocation-boundary",
            file: relEntry,
            detail: `Unexpected directory "${relEntry}/"; top-level src/components/ must contain only {ui, shell, onboarding, shared}.`,
          });
        }
      } else {
        violations.push({
          rule: "components-colocation-boundary",
          file: relEntry,
          detail: `Unexpected file "${relEntry}"; top-level src/components/ must contain only {ui, shell, onboarding, shared} directories.`,
        });
      }
    }
  }

  // 3. single-api-catchall: src/app/api/[[...route]]/route.ts MUST exist AND be the ONLY file/dir inside src/app/api/
  const apiDir = path.join(srcDir, "app", "api");
  const catchAllRouteFile = path.join(apiDir, "[[...route]]", "route.ts");
  if (!fs.existsSync(catchAllRouteFile)) {
    violations.push({
      rule: "single-api-catchall",
      file: "src/app/api/[[...route]]/route.ts",
      detail:
        "Missing required Hono catch-all entrypoint src/app/api/[[...route]]/route.ts.",
    });
  }
  if (fs.existsSync(apiDir)) {
    for (const entry of fs.readdirSync(apiDir, { withFileTypes: true })) {
      const relEntry = `src/app/api/${entry.name}`;
      if (entry.name !== "[[...route]]" || !entry.isDirectory()) {
        violations.push({
          rule: "single-api-catchall",
          file: relEntry,
          detail: `Unexpected entry "${relEntry}"; src/app/api/ must contain ONLY [[...route]]/route.ts.`,
        });
      } else {
        const catchAllDir = path.join(apiDir, "[[...route]]");
        for (const sub of fs.readdirSync(catchAllDir, { withFileTypes: true })) {
          if (sub.name !== "route.ts" || !sub.isFile()) {
            violations.push({
              rule: "single-api-catchall",
              file: `src/app/api/[[...route]]/${sub.name}`,
              detail: `Unexpected entry in src/app/api/[[...route]]/; only route.ts is allowed.`,
            });
          }
        }
      }
    }
  }

  // 3b. no-routes-directory: src/routes/ must not exist at all
  const routesDir = path.join(srcDir, "routes");
  if (fs.existsSync(routesDir)) {
    violations.push({
      rule: "no-routes-directory",
      file: "src/routes",
      detail:
        "src/routes/ directory is forbidden; dispatch directly from src/app/api/[[...route]]/route.ts.",
    });
  }

  // 4. utils-allowlist: src/utils/ must contain ONLY allowlisted pure files
  const utilsDir = path.join(srcDir, "utils");
  if (fs.existsSync(utilsDir)) {
    for (const entry of fs.readdirSync(utilsDir, { withFileTypes: true })) {
      const relEntry = `src/utils/${entry.name}`;
      if (!entry.isFile() || !ALLOWED_UTILS_FILES.has(entry.name)) {
        violations.push({
          rule: "utils-allowlist",
          file: relEntry,
          detail: `Unexpected entry "${relEntry}"; src/utils/ may contain only {${Array.from(ALLOWED_UTILS_FILES).join(", ")}}.`,
        });
      }
    }
  }

  // 5. no-legacy-lib-domains: zero src/lib/{expenses,groups,settings}/ directories
  const libDir = path.join(srcDir, "lib");
  if (fs.existsSync(libDir)) {
    for (const entry of fs.readdirSync(libDir, { withFileTypes: true })) {
      if (entry.isDirectory() && LEGACY_LIB_DOMAINS.has(entry.name)) {
        violations.push({
          rule: "no-legacy-lib-domains",
          file: `src/lib/${entry.name}`,
          detail: `Legacy domain directory "src/lib/${entry.name}/" must not exist (ADR-0010).`,
        });
      }
    }
  }

  // 5b. no-legacy-service-subdirs: in src/services/, ONLY engines/ subdir and *.service.ts files allowed
  const servicesDir = path.join(srcDir, "services");
  if (fs.existsSync(servicesDir)) {
    for (const entry of fs.readdirSync(servicesDir, { withFileTypes: true })) {
      const relEntry = `src/services/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== "engines") {
          violations.push({
            rule: "no-legacy-service-subdirs",
            file: relEntry,
            detail: `Forbidden service subdirectory "${relEntry}/"; only src/services/engines/ is allowed.`,
          });
        }
      } else if (entry.isFile() && !entry.name.endsWith(".service.ts")) {
        violations.push({
          rule: "no-legacy-service-subdirs",
          file: relEntry,
          detail: `Forbidden file "${relEntry}"; every file directly under src/services/ must end in .service.ts.`,
        });
      }
    }
  }

  const srcFiles = walkSourceFiles(srcDir);
  const fileContents = new Map();
  for (const fullPath of srcFiles) {
    fileContents.set(toPosixRel(resolvedRoot, fullPath), fs.readFileSync(fullPath, "utf8"));
  }

  // Track exported DTO symbols for orphan-export check
  const dtoExports = [];

  for (const [rel, content] of fileContents.entries()) {
    const cleanContent = stripComments(content);
    const specifiers = extractImportSpecifiers(content);

    // 5c. no-zod-openapi & no-routes-directory imports in src/
    for (const spec of specifiers) {
      if (spec === "@hono/zod-openapi" || spec.startsWith("@hono/zod-openapi/")) {
        violations.push({
          rule: "no-zod-openapi",
          file: rel,
          detail: `Forbidden import "${spec}"; @hono/zod-openapi is removed.`,
        });
      }
      if (spec === "@/routes" || spec.startsWith("@/routes/")) {
        violations.push({
          rule: "no-routes-directory",
          file: rel,
          detail: `Forbidden import "${spec}"; src/routes/ is removed.`,
        });
      }
    }

    // 5d. no-validation-in-api-entrypoint
    if (rel === "src/app/api/[[...route]]/route.ts") {
      for (const spec of specifiers) {
        if (spec === "zod" || spec.startsWith("zod/")) {
          violations.push({
            rule: "no-validation-in-api-entrypoint",
            file: rel,
            detail: `API entrypoint must not import "${spec}"; Zod validation belongs in src/controllers/*.controller.ts.`,
          });
        }
      }
      if (
        /\bz\.(?:object|string|number|enum|array|boolean|coerce|union|literal)\s*\(/.test(
          cleanContent,
        ) ||
        /\bzodValidationDefaultHook\b/.test(cleanContent)
      ) {
        violations.push({
          rule: "no-validation-in-api-entrypoint",
          file: rel,
          detail:
            "API entrypoint must not define Zod schemas or zodValidationDefaultHook; validate inputs inside controllers.",
        });
      }
    }

    // 5e. controller-zod-validation
    if (
      /^src\/controllers\/[^/]+\.controller\.ts$/.test(rel) &&
      hasExportedFunctionWithParams(cleanContent)
    ) {
      const importsZod = specifiers.some(
        (spec) => spec === "zod" || spec.startsWith("zod/"),
      );
      const usesSafeParse = /\.safeParse\s*\(/.test(cleanContent);
      if (!importsZod || !usesSafeParse) {
        violations.push({
          rule: "controller-zod-validation",
          file: rel,
          detail:
            "Controller with parameterized exports must import `zod` and validate inputs via `.safeParse(...)`.",
        });
      }
    }

    // 5f. no-http-json-in-services-or-lib
    if (rel.startsWith("src/services/") || rel.startsWith("src/lib/")) {
      if (
        /\b(?:NextResponse|Response)\s*\.\s*json\s*\(/.test(cleanContent) ||
        /\bnew\s+Response\s*\(/.test(cleanContent) ||
        /\{\s*ok\s*:\s*false\s*,\s*(?:[^}]*\b)?status\s*:/.test(cleanContent)
      ) {
        violations.push({
          rule: "no-http-json-in-services-or-lib",
          file: rel,
          detail:
            "Services and lib modules must not construct HTTP Response/NextResponse.json or return `{ ok: false, status }` envelopes; throw typed AppError instead.",
        });
      }
    }

    // 6. Zero createBrowserClient anywhere in src/
    if (/\bcreateBrowserClient\b/.test(cleanContent)) {
      violations.push({
        rule: "no-browser-supabase-client",
        file: rel,
        detail: "Forbidden reference to createBrowserClient in src/.",
      });
    }

    // 6b. no-database-entity-reexport: src/types/database.ts must not re-export *
    if (
      rel === "src/types/database.ts" &&
      /\bexport\s+(?:type\s+)?\*\s+from\b/.test(cleanContent)
    ) {
      violations.push({
        rule: "no-database-entity-reexport",
        file: rel,
        detail:
          "src/types/database.ts must not contain `export * from` or `export type * from` backward-compatibility shims.",
      });
    }

    // 6c. no-legacy-nested-api-urls: zero legacy nested v1 API URLs in src/
    const legacyUrlMatch =
      cleanContent.match(
        /\/api\/groups\/[^"'\s`]+\/(?:expenses|settlements|members|invites|audit-logs?|reminders|recurring-rules)\b/,
      ) || cleanContent.match(/\/api\/(?:expenses|settings)\/export\b/);
    if (legacyUrlMatch) {
      violations.push({
        rule: "no-legacy-nested-api-urls",
        file: rel,
        detail: `Legacy nested or export API URL "${legacyUrlMatch[0]}" found; use flattened ADR-0010 URLs.`,
      });
    }

    // 7. no-service-god-files: zero src/services/**/{service,queries,types}.ts and zero 1-line utils shims
    if (/^src\/services\/.+\/(?:service|queries|types)\.ts$/.test(rel)) {
      violations.push({
        rule: "no-service-god-files",
        file: rel,
        detail: `Forbidden nested service god-file "${rel}"; use flat src/services/<domain>.service.ts.`,
      });
    }
    if (/^\s*export\s+\*\s+from\s+["']@\/utils\/[^"']+["'];?\s*$/.test(content)) {
      violations.push({
        rule: "no-service-god-files",
        file: rel,
        detail: `Forbidden 1-line utils re-export shim in "${rel}".`,
      });
    }

    // 8. no-server-export-attachments
    if (
      rel.startsWith("src/controllers/") ||
      rel.startsWith("src/services/") ||
      rel.startsWith("src/app/api/")
    ) {
      if (/Content-Disposition[\s\S]{0,60}attachment/i.test(content)) {
        violations.push({
          rule: "no-server-export-attachments",
          file: rel,
          detail:
            "Server-side Content-Disposition attachment download is forbidden; return JSON reports and serialize on the client.",
        });
      }
      if (
        rel.startsWith("src/app/api/") &&
        /["'][^"']*\/export["']/.test(content)
      ) {
        violations.push({
          rule: "no-server-export-attachments",
          file: rel,
          detail:
            'Forbidden "/export" API route; use "/report" JSON endpoints instead.',
        });
      }
    }

    // 9. Client isolation & utils purity
    const isClientModule = isUseClientFile(content) || isColocatedClientPath(rel);
    const isUtilsModule =
      rel.startsWith("src/utils/") || rel.startsWith("src/lib/utils/");

    if (isClientModule) {
      for (const spec of specifiers) {
        if (
          spec === "@supabase" ||
          spec.startsWith("@supabase/") ||
          spec === "@/lib/supabase" ||
          spec.startsWith("@/lib/supabase/") ||
          spec === "@/lib/auth" ||
          spec.startsWith("@/lib/auth/") ||
          spec === "@/lib/security" ||
          spec.startsWith("@/lib/security/")
        ) {
          violations.push({
            rule: "no-client-to-supabase",
            file: rel,
            detail: `Forbidden client import "${spec}".`,
          });
        } else if (spec === "@/services" || spec.startsWith("@/services/")) {
          violations.push({
            rule: "no-client-to-services",
            file: rel,
            detail: `Forbidden client import "${spec}".`,
          });
        } else if (spec === "@/types/database" || spec.startsWith("@/types/database/")) {
          violations.push({
            rule: "database-types-boundary",
            file: rel,
            detail: `Forbidden client import "${spec}".`,
          });
        } else if (
          spec === "@/types" ||
          spec.startsWith("@/types/") ||
          spec === "@/controllers" ||
          spec.startsWith("@/controllers/")
        ) {
          violations.push({
            rule: "no-client-to-entities-or-controllers",
            file: rel,
            detail: `Forbidden client import "${spec}"; client UI must import DTOs from @/dto/* only.`,
          });
        }
      }
    }

    if (isUtilsModule) {
      for (const spec of specifiers) {
        if (spec === "@/types/database" || spec.startsWith("@/types/database/")) {
          violations.push({
            rule: "database-types-boundary",
            file: rel,
            detail: `Forbidden utils import "${spec}".`,
          });
        } else if (
          spec === "@/dto" ||
          spec.startsWith("@/dto/") ||
          spec === "@/types" ||
          spec.startsWith("@/types/") ||
          spec === "@/services" ||
          spec.startsWith("@/services/") ||
          spec === "@/controllers" ||
          spec.startsWith("@/controllers/") ||
          spec === "@/lib" ||
          spec.startsWith("@/lib/") ||
          spec === "@/components" ||
          spec.startsWith("@/components/") ||
          spec === "@/app" ||
          spec.startsWith("@/app/") ||
          spec === "@supabase" ||
          spec.startsWith("@supabase/")
        ) {
          violations.push({
            rule: "no-utils-to-dto-or-types",
            file: rel,
            detail: `Forbidden utils import "${spec}"; src/utils/ must remain pure and independent of @/dto, @/types, and runtime layers.`,
          });
        }
      }
    }

    // 10. database-types-boundary: ONLY src/lib/supabase/ and src/types/database.ts may import database.ts
    const isAllowedDbTypesFile =
      rel.startsWith("src/lib/supabase/") || rel === "src/types/database.ts";
    if (!isAllowedDbTypesFile && !isClientModule && !isUtilsModule) {
      for (const spec of specifiers) {
        if (
          spec === "@/types/database" ||
          spec.startsWith("@/types/database/") ||
          (rel.startsWith("src/types/") &&
            (spec === "./database" || spec === "./database.ts"))
        ) {
          violations.push({
            rule: "database-types-boundary",
            file: rel,
            detail: `Forbidden import "${spec}"; ONLY src/lib/supabase/ may import src/types/database.ts.`,
          });
        }
      }
    }

    // 11. no-app-to-supabase & no-app-direct-services
    if (rel.startsWith("src/app/") || rel.startsWith("src/controllers/")) {
      for (const spec of specifiers) {
        if (
          spec === "@/lib/supabase" ||
          spec.startsWith("@/lib/supabase/") ||
          spec === "@supabase" ||
          spec.startsWith("@supabase/")
        ) {
          violations.push({
            rule: "no-app-to-supabase",
            file: rel,
            detail: `Forbidden Supabase import "${spec}" in ${rel}.`,
          });
        }
      }
    }

    if (rel.startsWith("src/app/")) {
      const isCatchAllRoute = rel === "src/app/api/[[...route]]/route.ts";
      for (const spec of specifiers) {
        if (spec === "@/services" || spec.startsWith("@/services/")) {
          if (isCatchAllRoute && spec === "@/services/session.service") {
            continue;
          }
          violations.push({
            rule: "no-app-direct-services",
            file: rel,
            detail: `Forbidden direct service import "${spec}"; call src/controllers/** instead.`,
          });
        }
      }
    }

    // 12. no-cross-service-imports: src/services/<domain>.service.ts cannot import sibling domain services
    if (/^src\/services\/[^/]+\.service\.ts$/.test(rel)) {
      for (const spec of specifiers) {
        const matchSibling =
          spec.match(/^@\/services\/([^/]+\.service)$/) ||
          spec.match(/^\.\/([^/]+\.service)$/);
        if (matchSibling && matchSibling[1] !== "session.service") {
          violations.push({
            rule: "no-cross-service-imports",
            file: rel,
            detail: `Forbidden cross-service import "${spec}"; orchestrate multi-table flows in src/controllers/**.`,
          });
        }
      }
    }

    // 13. no-types-to-runtime: src/types/<domain>.ts may only import sibling src/types/ files
    if (
      rel.startsWith("src/types/") &&
      rel !== "src/types/database.ts" &&
      rel !== "src/types/index.ts"
    ) {
      for (const spec of specifiers) {
        const isSiblingType =
          (spec.startsWith("./") && spec !== "./database" && spec !== "./database.ts") ||
          (spec.startsWith("@/types/") &&
            spec !== "@/types/database" &&
            !spec.startsWith("@/types/database/"));
        if (!isSiblingType) {
          violations.push({
            rule: "no-types-to-runtime",
            file: rel,
            detail: `Forbidden import "${spec}" in domain entity file ${rel}.`,
          });
        }
      }
    }

    // 14. supabase-from-boundary: zero .from / .rpc / .storage.from outside src/services/** and src/lib/security/**
    const isAllowedSupabaseQuery =
      rel.startsWith("src/services/") || rel.startsWith("src/lib/security/");
    if (
      !isAllowedSupabaseQuery &&
      /\b(?:supabase|admin|adminClient|serviceClient)\s*(?:\.\s*storage)?\s*\.\s*(?:from|rpc)\s*\(/.test(
        cleanContent,
      )
    ) {
      violations.push({
        rule: "supabase-from-boundary",
        file: rel,
        detail:
          "Direct Supabase query (.from/.rpc/.storage.from) outside src/services/** and src/lib/security/**.",
      });
    }

    // 15. API routes must not leak raw Database[...]["Row"] types
    if (
      rel.startsWith("src/app/api/") &&
      /\bDatabase\s*\[[^\n]*\[["']Row["']\]/.test(cleanContent)
    ) {
      violations.push({
        rule: "api-no-raw-db-row",
        file: rel,
        detail: 'API route references raw Database[...]["Row"] type instead of DTO.',
      });
    }

    // 16. Services must not import *Resource or *Response from @/dto
    if (rel.startsWith("src/services/")) {
      const importedDtoSymbols = extractNamedDtoImports(cleanContent);
      for (const sym of importedDtoSymbols) {
        if (/(?:Resource|Response)$/.test(sym)) {
          violations.push({
            rule: "dto-tier-separation",
            file: rel,
            detail: `Service imports "${sym}" (*Resource/*Response); services must return *Output only.`,
          });
        }
      }
    }

    // 17. Dropped v1 fields in src/dto/** and src/types/**
    if (rel.startsWith("src/dto/") || rel.startsWith("src/types/")) {
      for (const field of DROPPED_V1_FIELDS) {
        if (new RegExp(`\\b${field}\\b`).test(cleanContent)) {
          violations.push({
            rule: "no-dropped-v1-fields",
            file: rel,
            detail: `Dropped v1 schema field "${field}" referenced in ${rel}.`,
          });
        }
      }
    }

    // 18. Strict src/dto/** audit
    if (rel.startsWith("src/dto/") && rel !== "src/dto/index.ts") {
      // 18a. Naming contract: zero *Entity, *Input, *Params, *Payload, *Body, *Query
      const exportTypeRe =
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*)\b/g;
      let match;
      while ((match = exportTypeRe.exec(cleanContent)) !== null) {
        const symName = match[1];
        dtoExports.push({ file: rel, name: symName });

        if (/(?:Entity|Input|Params|Payload|Body|Query)$/.test(symName)) {
          violations.push({
            rule: "dto-naming-contract",
            file: rel,
            detail: `Forbidden DTO type name "${symName}"; use *Request, *Output, *Resource, or *Response (unsuffixed entities belong in src/types/).`,
          });
        }

        // 18b. *Output must never reference *Resource or *Response
        if (symName.endsWith("Output")) {
          const body = extractTypeBlockBody(
            cleanContent,
            match.index + match[0].length,
          );
          const refMatch = body.match(/\b[A-Z][A-Za-z0-9_]*(?:Resource|Response)\b/);
          if (refMatch) {
            violations.push({
              rule: "dto-tier-separation",
              file: rel,
              detail: `Service output "${symName}" references "${refMatch[0]}"; *Output must never reference *Resource or *Response.`,
            });
          }
        }

        // 18c. *Response must never reference *Output
        if (symName.endsWith("Response")) {
          const body = extractTypeBlockBody(
            cleanContent,
            match.index + match[0].length,
          );
          const refMatch = body.match(/\b[A-Z][A-Za-z0-9_]*Output\b/);
          if (refMatch) {
            violations.push({
              rule: "dto-tier-separation",
              file: rel,
              detail: `API response "${symName}" references "${refMatch[0]}"; *Response must never reference *Output.`,
            });
          }
        }
      }
    }
  }

  // 19. dto-no-orphan-exports (only when src/dto/ is populated alongside consumer layers)
  const hasNonDtoFiles = Array.from(fileContents.keys()).some(
    (rel) => !rel.startsWith("src/dto/") && !rel.startsWith("src/types/"),
  );
  if (dtoExports.length > 0 && hasNonDtoFiles) {
    for (const exp of dtoExports) {
      const symRe = new RegExp(`\\b${exp.name}\\b`);
      const symGlobalRe = new RegExp(`\\b${exp.name}\\b`, "g");
      let referenced = false;

      for (const [otherRel, otherContent] of fileContents.entries()) {
        if (otherRel === "src/dto/index.ts") continue;
        if (otherRel === exp.file) {
          const matches = stripComments(otherContent).match(symGlobalRe);
          if (matches && matches.length >= 2) {
            referenced = true;
            break;
          }
          continue;
        }
        if (symRe.test(otherContent)) {
          referenced = true;
          break;
        }
      }

      if (!referenced) {
        violations.push({
          rule: "dto-no-orphan-exports",
          file: exp.file,
          detail: `Exported DTO symbol "${exp.name}" is unreferenced across src/.`,
        });
      }
    }
  }

  // 20. no-legacy-test-imports & no-routes-directory in tests/
  if (fs.existsSync(testsDir)) {
    const testFiles = walkSourceFiles(testsDir);
    for (const fullPath of testFiles) {
      const rel = toPosixRel(resolvedRoot, fullPath);
      if (
        rel === "tests/layer-boundaries-gate.test.ts" ||
        rel === "tests/verification-system.test.ts"
      ) {
        continue;
      }
      const content = fs.readFileSync(fullPath, "utf8");
      const specifiers = extractImportSpecifiers(content);
      for (const spec of specifiers) {
        if (spec === "@/routes" || spec.startsWith("@/routes/")) {
          violations.push({
            rule: "no-routes-directory",
            file: rel,
            detail: `Test imports removed module "${spec}".`,
          });
          continue;
        }

        const isForbiddenApiImport =
          spec.startsWith("@/app/api/") &&
          spec !== "@/app/api/[[...route]]/route";
        const isForbiddenServiceImport =
          /^@\/services\/(?:expenses|groups|settings|notifications|shell)(?:\/|$)/.test(
            spec,
          );
        const isForbiddenLibImport =
          /^@\/lib\/(?:expenses|groups|settings)(?:\/|$)/.test(spec);
        const isForbiddenUtilsImport =
          /^@\/utils\/(?:debt-simplification|split-engine|expense-ledger|group-helpers|redirects)(?:\/|$)/.test(
            spec,
          );

        if (
          isForbiddenApiImport ||
          isForbiddenServiceImport ||
          isForbiddenLibImport ||
          isForbiddenUtilsImport
        ) {
          violations.push({
            rule: "no-legacy-test-imports",
            file: rel,
            detail: `Test imports legacy v1 module "${spec}".`,
          });
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const result = auditLayerBoundaries(args.root);

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      "[verify-layer-boundaries] PASS: Zero layer-boundary violations found.",
    );
  } else {
    console.error(
      `[verify-layer-boundaries] FAIL: ${result.violations.length} layer-boundary violation(s) found:`,
    );
    for (const v of result.violations) {
      console.error(`  - [${v.rule}] ${v.file}: ${v.detail}`);
    }
  }

  process.exit(result.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
