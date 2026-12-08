#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-layer-boundaries.mjs
 *
 * Deterministic Tier 1 architecture layer-boundary audit for LedgerSplit (ADR-0010 + Phase 1C).
 * Uses only Node built-ins (Node 18+ compatible) with zero external installs.
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-layer-boundaries.mjs [--root=.] [--json] [--rule=<ruleId>] [--path=<prefix1,prefix2>]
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
const LEGACY_QUERY_PARAM_RE =
  /\/api\/[^"'\s`]*[?&](?:group|cycle|cat|limit)=/;
const HARD_CUTOVER_DROPPED_FIELDS = [
  "default_split_mode",
  "defaultSplitMode",
  "adjustment_for_expense_id",
  "adjustmentForExpenseId",
  "net_balance_cents",
  "netBalanceCents",
  "payerName",
  "recipientName",
  "actorName",
];
const HARD_CUTOVER_DELETED_ENDPOINTS = [
  "/api/dashboard",
  "/api/settings/report",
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
    /(?:^|\n)\s*export\s+(?:type\s+)?(?:\*|\{[^}]*\})\s+from\s+["']([^"']+)["']/g,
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

function extractNamedImportsFromModule(content, modulePatternStr) {
  const names = [];
  const re = new RegExp(
    `import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s+from\\s+["']${modulePatternStr}["']`,
    "g",
  );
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

function extractNamedDtoImports(content) {
  return extractNamedImportsFromModule(content, "@/dto(?:/[^\"']*)?");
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

function extractBalancedParenBlocks(source, callPrefixRe) {
  const blocks = [];
  let match;
  while ((match = callPrefixRe.exec(source)) !== null) {
    const openIdx = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = openIdx; i < source.length; i++) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          blocks.push({
            start: match.index,
            end: i + 1,
            text: source.slice(openIdx + 1, i),
          });
          break;
        }
      }
    }
  }
  return blocks;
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
function matchesPathPrefix(fileRel, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  const normFile = fileRel.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((prefix) => normFile.startsWith(prefix));
}

export function auditLayerBoundaries(rootDir, options = {}) {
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

    // 5d. no-validation-in-api-entrypoint & no-manual-error-json-in-catchall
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

      const allowedErrorHandlers = extractBalancedParenBlocks(
        cleanContent,
        /\bapp\.(?:onError|notFound)\s*\(/g,
      );
      const manualErrJsonRe = /\bc\.json\s*\(\s*\{[^}]*\berror\s*:/g;
      let errJsonMatch;
      while ((errJsonMatch = manualErrJsonRe.exec(cleanContent)) !== null) {
        const idx = errJsonMatch.index;
        const insideGlobalHandler = allowedErrorHandlers.some(
          (b) => idx >= b.start && idx < b.end,
        );
        if (!insideGlobalHandler) {
          violations.push({
            rule: "no-manual-error-json-in-catchall",
            file: rel,
            detail:
              "Catch-all route must not return manual `c.json({ error: ... })` outside `app.onError`/`app.notFound`; throw typed `AppError` instead.",
          });
        }
      }
    }

    // 5e. Controller hygiene & Zod validation
    if (/^src\/controllers\/[^/]+\.controller\.ts$/.test(rel)) {
      // no-cross-controller-imports
      for (const spec of specifiers) {
        if (/^(?:\.\/|@\/controllers\/)[^/]+\.controller$/.test(spec)) {
          violations.push({
            rule: "no-cross-controller-imports",
            file: rel,
            detail: `Controller must not import sibling controller "${spec}".`,
          });
        }
      }

      // no-controller-manual-mapper
      if (
        /\b(?:function\s+(?:to[A-Z][A-Za-z0-9_]*Resource|map[A-Z][A-Za-z0-9_]*ToResource)\b|(?:const|let)\s+(?:to[A-Z][A-Za-z0-9_]*Resource|map[A-Z][A-Za-z0-9_]*ToResource)\s*=)/.test(
          cleanContent,
        )
      ) {
        violations.push({
          rule: "no-controller-manual-mapper",
          file: rel,
          detail:
            "Controller defines ad-hoc `to*Resource` / `map*ToResource` helper; use co-located `TargetResource.from(...)` in `src/dto/*`.",
        });
      }

      // no-duplicate-controller-parse-helper
      if (
        /\b(?:function\s+(?:parseInput|parseOrThrow|validateInput)\b|(?:const|let)\s+(?:parseInput|parseOrThrow|validateInput)\s*=)/.test(
          cleanContent,
        )
      ) {
        violations.push({
          rule: "no-duplicate-controller-parse-helper",
          file: rel,
          detail:
            "Controllers must import `parseInput` from `@/lib/validation` instead of defining local parseInput/parseOrThrow/validateInput helpers.",
        });
      }

      // no-hoisted-controller-schemas
      if (
        /^(?:export\s+)?const\s+[A-Za-z0-9_]*Schema\s*(?::[^=]+)?=\s*z\./m.test(
          cleanContent,
        )
      ) {
        violations.push({
          rule: "no-hoisted-controller-schemas",
          file: rel,
          detail:
            "Controller Zod schemas must be declared inline inside controller functions, not hoisted at module top level.",
        });
      }

      // no-controller-alias-fallbacks (intra-controller field alias fallbacks)
      const aliasRe =
        /\b(?:v|val|data|input|parsed)\.([A-Za-z0-9_]+)\s*\?\?\s*(?:v|val|data|input|parsed)\.([A-Za-z0-9_]+)\b/g;
      let aliasMatch;
      while ((aliasMatch = aliasRe.exec(cleanContent)) !== null) {
        if (aliasMatch[1] !== aliasMatch[2]) {
          violations.push({
            rule: "no-controller-alias-fallbacks",
            file: rel,
            detail: `Forbidden alias fallback "${aliasMatch[0]}" in controller; accept canonical DTO field names only.`,
          });
        }
      }

      // no-controller-returning-output & no-controller-returning-entity
      const importedEntityTypes = extractNamedImportsFromModule(
        cleanContent,
        "@/types(?:/[^\"']*)?",
      ).filter((name) => /^[A-Z][A-Za-z0-9_]*$/.test(name));
      const entityTypeRe =
        importedEntityTypes.length > 0
          ? new RegExp(`\\b(?:${importedEntityTypes.join("|")})\\b`)
          : null;

      const checkControllerReturnType = (fnName, retType) => {
        const outputRef = retType.match(/\b[A-Z][A-Za-z0-9_]*Output\b/);
        if (outputRef) {
          violations.push({
            rule: "no-controller-returning-output",
            file: rel,
            detail: `Controller function "${fnName}" returns "${outputRef[0]}"; controllers must return *Resource or *Response.`,
          });
        }
        if (entityTypeRe) {
          const entityRef = retType.match(entityTypeRe);
          if (entityRef) {
            violations.push({
              rule: "no-controller-returning-entity",
              file: rel,
              detail: `Controller function "${fnName}" returns raw domain entity "${entityRef[0]}" from @/types; map to *Resource or *Response.`,
            });
          }
        }
      };

      const fnRetRe =
        /\bexport\s+(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\((?:[^)(]+|\([^)]*\))*\)\s*:\s*([^{;]+)\{/g;
      let fnRetMatch;
      while ((fnRetMatch = fnRetRe.exec(cleanContent)) !== null) {
        checkControllerReturnType(fnRetMatch[1], fnRetMatch[2]);
      }

      const arrowRetRe =
        /\bexport\s+const\s+([A-Za-z0-9_]+)\s*=\s*(?:async\s*)?\((?:[^)(]+|\([^)]*\))*\)\s*:\s*([^\n]+?)\s*=>/g;
      let arrowRetMatch;
      while ((arrowRetMatch = arrowRetRe.exec(cleanContent)) !== null) {
        checkControllerReturnType(arrowRetMatch[1], arrowRetMatch[2]);
      }

      const exportedDtoInCtrlRe =
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*(?:Resource|Response))\b/g;
      let ctrlDtoMatch;
      while ((ctrlDtoMatch = exportedDtoInCtrlRe.exec(cleanContent)) !== null) {
        violations.push({
          rule: "no-controller-returning-output",
          file: rel,
          detail: `Controller exports DTO type "${ctrlDtoMatch[1]}"; *Resource and *Response types must live strictly in src/dto/*.ts.`,
        });
      }

      // controller-zod-validation (recognizes .safeParse( or parseInput( from @/lib/validation)
      if (hasExportedFunctionWithParams(cleanContent)) {
        const importsZod = specifiers.some(
          (spec) => spec === "zod" || spec.startsWith("zod/"),
        );
        const importsParseInput = specifiers.some(
          (spec) => spec === "@/lib/validation",
        );
        const usesSafeParse = /\.safeParse\s*\(/.test(cleanContent);
        const usesParseInput =
          importsParseInput && /\bparseInput\s*\(/.test(cleanContent);
        if (!importsZod || (!usesSafeParse && !usesParseInput)) {
          violations.push({
            rule: "controller-zod-validation",
            file: rel,
            detail:
              "Controller with parameterized exports must import `zod` and validate inputs via `.safeParse(...)` or `parseInput(...)` from `@/lib/validation`.",
          });
        }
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

    // 5g. no-raw-throw-error in services, controllers, and lib (excluding src/lib/errors.ts)
    if (
      (rel.startsWith("src/services/") ||
        rel.startsWith("src/controllers/") ||
        rel.startsWith("src/lib/")) &&
      rel !== "src/lib/errors.ts"
    ) {
      if (/\bthrow\s+new\s+Error\s*\(/.test(cleanContent)) {
        violations.push({
          rule: "no-raw-throw-error",
          file: rel,
          detail:
            "Raw `throw new Error(...)` is forbidden in services, controllers, and lib; throw a typed `AppError` subclass from `@/lib/errors`.",
        });
      }
    }

    // 5h. no-console-log-in-services-or-controllers
    if (rel.startsWith("src/services/") || rel.startsWith("src/controllers/")) {
      if (/\bconsole\.log\s*\(/.test(cleanContent)) {
        violations.push({
          rule: "no-console-log-in-services-or-controllers",
          file: rel,
          detail: "Use structured logging or omit `console.log(` in services and controllers.",
        });
      }
    }

    // 5i. no-dto-types-in-services & no-service-returning-error-object
    if (/^src\/services\/[^/]+\.service\.ts$/.test(rel)) {
      const localDtoMatch = cleanContent.match(
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*(?:Output|Request))\b/,
      );
      if (localDtoMatch) {
        violations.push({
          rule: "no-dto-types-in-services",
          file: rel,
          detail: `Service declares DTO type "${localDtoMatch[1]}"; *Output and *Request types must live strictly in src/dto/*.ts.`,
        });
      }

      if (/\breturn\s*\{\s*error\s*:/.test(cleanContent)) {
        violations.push({
          rule: "no-service-returning-error-object",
          file: rel,
          detail:
            "Services must not return `{ error: ... }` objects; throw a typed `AppError` instead.",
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

    // 6d. no-controller-alias-fallbacks: legacy query param aliases in src/
    const legacyQueryMatch = cleanContent.match(LEGACY_QUERY_PARAM_RE);
    if (legacyQueryMatch) {
      violations.push({
        rule: "no-controller-alias-fallbacks",
        file: rel,
        detail: `Legacy query parameter alias in "${legacyQueryMatch[0]}"; use canonical query parameter names.`,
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

      // no-client-to-output-dto
      const clientDtoImports = extractNamedDtoImports(cleanContent);
      for (const sym of clientDtoImports) {
        if (sym.endsWith("Output")) {
          violations.push({
            rule: "no-client-to-output-dto",
            file: rel,
            detail: `Client UI imports service output type "${sym}"; client UI may only import *Request, *Resource, or *Response.`,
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

    // 13. no-types-to-runtime & entity-naming-contract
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

      if (
        /\bexport\s+(?:async\s+)?function\s+[A-Za-z0-9_]+\s*\(/.test(cleanContent) ||
        /\bexport\s+(?:const|let)\s+[A-Za-z0-9_]+\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>/.test(
          cleanContent,
        ) ||
        /^\s*(?:async\s+)?function\s+[A-Za-z0-9_]+\s*\(/m.test(cleanContent)
      ) {
        violations.push({
          rule: "no-types-to-runtime",
          file: rel,
          detail: `Runtime function declaration is forbidden in domain entity file ${rel}; only types, interfaces, and pure \`as const\` domain constant objects are allowed.`,
        });
      }

      const entityExportRe =
        /\bexport\s+(?:interface|type)\s+([A-Z][A-Za-z0-9_]*)\b/g;
      let entityMatch;
      while ((entityMatch = entityExportRe.exec(cleanContent)) !== null) {
        if (/(?:Entity|Row|DTO|Dto|Output|Resource|Response)$/.test(entityMatch[1])) {
          violations.push({
            rule: "entity-naming-contract",
            file: rel,
            detail: `Forbidden entity type name "${entityMatch[1]}"; domain entities in src/types/ must use unsuffixed names.`,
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

    // 17b. Hard-cutover residue check (#29) across src/**
    for (const field of HARD_CUTOVER_DROPPED_FIELDS) {
      if (new RegExp(`\\b${field}\\b`).test(cleanContent)) {
        violations.push({
          rule: "hard-cutover-residue",
          file: rel,
          detail: `Dropped legacy field "${field}" referenced in ${rel} (ADR-0011 #29).`,
        });
      }
    }
    for (const endpoint of HARD_CUTOVER_DELETED_ENDPOINTS) {
      const escaped = endpoint.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`${escaped}(?:[?"'\`/\\s]|$)`).test(cleanContent)) {
        violations.push({
          rule: "hard-cutover-residue",
          file: rel,
          detail: `Deleted legacy endpoint "${endpoint}" referenced in ${rel} (ADR-0011 #29).`,
        });
      }
    }

    // 18. Strict src/dto/** audit
    if (rel.startsWith("src/dto/") && rel !== "src/dto/index.ts") {
      // 18z. dto-no-zod & no-dto-to-runtime
      for (const spec of specifiers) {
        if (spec === "zod" || spec.startsWith("zod/")) {
          violations.push({
            rule: "dto-no-zod",
            file: rel,
            detail: `DTO file ${rel} must not import "${spec}"; Zod schemas belong in controllers.`,
          });
          continue;
        }
        const isAllowedDtoImport =
          spec.startsWith("./") ||
          spec === "@/dto" ||
          spec.startsWith("@/dto/") ||
          spec === "@/types" ||
          (spec.startsWith("@/types/") &&
            spec !== "@/types/database" &&
            !spec.startsWith("@/types/database/")) ||
          spec === "@/lib/transform";
        if (!isAllowedDtoImport) {
          violations.push({
            rule: "no-dto-to-runtime",
            file: rel,
            detail: `Forbidden import "${spec}" in DTO file ${rel}; src/dto/ may only import sibling DTOs, canonical entities in src/types/ (excluding database.ts), or @/lib/transform.`,
          });
        }
      }

      // no-silent-fallback-in-transformers
      const transformerBlocks = extractBalancedParenBlocks(
        cleanContent,
        /\bcreateTransformer\s*\(/g,
      );
      for (const block of transformerBlocks) {
        const fallbackMatch = block.text.match(
          /\?\?\s*(?:""|''|(?:0|false)\b)|\|\|\s*(?:""|''|0\b)/,
        );
        if (fallbackMatch) {
          violations.push({
            rule: "no-silent-fallback-in-transformers",
            file: rel,
            detail: `Silent fallback "${fallbackMatch[0]}" inside createTransformer(...) is forbidden; throw AppError or map explicitly.`,
          });
        }
      }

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

  // 20. no-legacy-test-imports, no-routes-directory, and legacy query param aliases in tests/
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
      const cleanTestContent = stripComments(content);
      const legacyQueryMatch = cleanTestContent.match(LEGACY_QUERY_PARAM_RE);
      if (legacyQueryMatch) {
        violations.push({
          rule: "no-controller-alias-fallbacks",
          file: rel,
          detail: `Test uses legacy query parameter alias "${legacyQueryMatch[0]}".`,
        });
      }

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

  const paths = Array.isArray(options.paths) ? options.paths : [];
  const rule = options.rule ?? null;
  const scopedViolations = violations.filter((v) => {
    if (rule && v.rule !== rule) return false;
    if (paths.length > 0 && !matchesPathPrefix(v.file, paths)) return false;
    return true;
  });

  return {
    ok: scopedViolations.length === 0,
    violations: scopedViolations,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    rule: null,
    paths: [],
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
    else if (arg.startsWith("--rule=")) args.rule = arg.slice("--rule=".length);
    else if (arg.startsWith("--path=")) {
      const raw = arg.slice("--path=".length);
      for (const p of raw.split(",")) {
        const norm = p.trim().replace(/\\/g, "/").replace(/^\.\//, "");
        if (norm) args.paths.push(norm);
      }
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const result = auditLayerBoundaries(args.root, {
    paths: args.paths,
    rule: args.rule,
  });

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
