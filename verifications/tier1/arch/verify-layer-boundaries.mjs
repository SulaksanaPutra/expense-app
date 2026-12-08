#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-layer-boundaries.mjs
 *
 * Deterministic Tier 1 architecture layer-boundary audit for LedgerSplit.
 * Uses only Node built-ins (Node 18+ compatible) with zero external installs.
 *
 * Fails non-zero (exit code 1) if:
 *   1. Any "use client" file imports @supabase/*, @/lib/supabase/*, @/services/*, or @/types/database
 *      (or any file under src/utils/ / src/lib/utils/ imports @/types/database, @supabase/*, @/lib/supabase/*, @/services/*)
 *   2. Direct Supabase queries (.from(...), .rpc(...), .storage.from(...)) appear outside src/services/** (and src/app/auth/callback/route.ts)
 *   3. src/lib/supabase/client.ts exists or createBrowserClient appears anywhere in src/
 *   4. Any API route under src/app/api/** leaks raw Database[...]["Row"] types
 *   5. Top-level src/components/ contains any directory or file outside {ui, shell, onboarding, shared}
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-layer-boundaries.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const ALLOWED_COMPONENT_DIRS = new Set(["ui", "shell", "onboarding", "shared"]);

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

function isUseClientFile(content) {
  return /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']\s*;?/.test(
    content,
  );
}

function isForbiddenClientImport(specifier) {
  return (
    specifier === "@supabase" ||
    specifier.startsWith("@supabase/") ||
    specifier === "@/lib/supabase" ||
    specifier.startsWith("@/lib/supabase/") ||
    specifier === "@/services" ||
    specifier.startsWith("@/services/") ||
    specifier === "@/types/database" ||
    specifier.startsWith("@/types/database/")
  );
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
  const violations = [];

  // 1. Zero browser Supabase client module
  const browserClientPath = path.join(srcDir, "lib", "supabase", "client.ts");
  if (fs.existsSync(browserClientPath)) {
    violations.push({
      rule: "no-browser-supabase-client",
      file: "src/lib/supabase/client.ts",
      detail: "Browser Supabase client module src/lib/supabase/client.ts must not exist.",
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

  const srcFiles = walkSourceFiles(srcDir);

  for (const fullPath of srcFiles) {
    const rel = toPosixRel(resolvedRoot, fullPath);
    const content = fs.readFileSync(fullPath, "utf8");

    // 3. Zero createBrowserClient anywhere in src/
    if (/\bcreateBrowserClient\b/.test(content)) {
      violations.push({
        rule: "no-browser-supabase-client",
        file: rel,
        detail: "Forbidden reference to createBrowserClient in src/.",
      });
    }

    // 4. Client isolation: "use client" files and src/utils/** must not import
    //    @supabase/*, @/lib/supabase/*, @/services/*, or @/types/database
    const isClientModule = isUseClientFile(content);
    const isUtilsModule =
      rel.startsWith("src/utils/") || rel.startsWith("src/lib/utils/");
    if (isClientModule || isUtilsModule) {
      const specifiers = extractImportSpecifiers(content);
      for (const spec of specifiers) {
        if (isForbiddenClientImport(spec)) {
          violations.push({
            rule:
              spec.startsWith("@/types/database")
                ? "database-types-boundary"
                : spec.startsWith("@/services")
                  ? "no-client-to-services"
                  : "no-client-to-supabase",
            file: rel,
            detail: `Forbidden ${isClientModule ? '"use client"' : "utils"} import "${spec}".`,
          });
        }
      }
    }

    // 5. database-types-boundary: non-dto, non-service, non-server-infra files must not import @/types/database
    const isAllowedDbTypesFile =
      rel.startsWith("src/dto/") ||
      rel.startsWith("src/services/") ||
      rel.startsWith("src/lib/supabase/") ||
      rel.startsWith("src/lib/auth/") ||
      rel.startsWith("src/lib/security/") ||
      rel === "src/types/database.ts";
    if (!isAllowedDbTypesFile && !isClientModule && !isUtilsModule) {
      const specifiers = extractImportSpecifiers(content);
      for (const spec of specifiers) {
        if (spec === "@/types/database" || spec.startsWith("@/types/database/")) {
          violations.push({
            rule: "database-types-boundary",
            file: rel,
            detail: `Forbidden import "${spec}" outside src/dto/, src/services/, or src/lib/ server infra.`,
          });
        }
      }
    }

    // 6. Direct Supabase queries (.from / .rpc / .storage.from) ONLY inside src/services/** (plus src/lib/security/** and src/app/auth/callback/route.ts)
    const isAllowedSupabaseQuery =
      rel.startsWith("src/services/") ||
      rel.startsWith("src/lib/security/") ||
      rel === "src/app/auth/callback/route.ts";
    if (
      !isAllowedSupabaseQuery &&
      /\b(?:supabase|admin|adminClient|serviceClient)\s*(?:\.\s*storage)?\s*\.\s*(?:from|rpc)\s*\(/.test(
        content,
      )
    ) {
      violations.push({
        rule: "supabase-from-boundary",
        file: rel,
        detail:
          "Direct Supabase query (.from/.rpc/.storage.from) outside src/services/**.",
      });
    }

    // 7. API routes must not leak raw Database[...]["Row"] types
    if (
      rel.startsWith("src/app/api/") &&
      /\bDatabase\s*\[[^\n]*\[["']Row["']\]/.test(content)
    ) {
      violations.push({
        rule: "api-no-raw-db-row",
        file: rel,
        detail: 'API route references raw Database[...]["Row"] type instead of DTO.',
      });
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
    console.log("[verify-layer-boundaries] PASS: Zero layer-boundary violations found.");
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
