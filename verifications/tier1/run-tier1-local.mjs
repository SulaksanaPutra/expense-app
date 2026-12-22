#!/usr/bin/env node
/**
 * verifications/tier1/run-tier1-local.mjs
 *
 * Aspect-routed deterministic Tier 1 two-speed local verification orchestrator for LedgerSplit.
 * Uses ONLY Node 22 built-ins so it runs with zero extra installs.
 *
 * Two-speed model:
 *   - Fast inner loop (default local `npm run verify:tier1`, `--aspect=changed`, or subset `--aspect=...`):
 *       * Runs fast static gates in parallel alongside incremental `tsc --noEmit --incremental`.
 *       * Runs changed-files-only `eslint --max-warnings=0 --cache --cache-strategy content`
 *         (LOCAL-ONLY HEURISTIC — never cached in CI or `--aspect=all`).
 *       * Runs `vitest related <changed-files> --run --passWithNoTests`, automatically falling back
 *         to full `vitest run` whenever `vitest.config.*`, `tsconfig.json`, `package.json`,
 *         test fixtures, or `supabase/migrations/**` change.
 *       * Excludes `stryker` from default local runs (kept in CI, `--aspect=all`, and `--gate=stryker`).
 *   - Full uncached matrix (`--aspect=all`, `--full`, `CI=true`, or explicit `--gate=...`):
 *       * Runs strictly uncached `eslint --max-warnings=0 .`, full `vitest run`, `knip`,
 *         `dependency-cruiser`, and `stryker` (when business-logic / all / `--gate=stryker`).
 *
 * Exports:
 *   - ALL_ASPECTS, ASPECT_GATE_MAP, GATE_ORDER, FAST_STATIC_GATES, FAST_LOOP_EXCLUDED_GATES
 *   - VITEST_FULL_FALLBACK_PATTERNS, ESLINT_FULL_FALLBACK_PATTERNS
 *   - parseChecklistTriggers(yamlText)
 *   - matchGlob(filePath, pattern)
 *   - routeChangedFilesToAspects(changedFiles, checklistsDir)
 *   - shouldFallbackToFullVitest(changedFiles)
 *   - shouldFallbackToFullEslint(changedFiles)
 *   - filterLintableFiles(files)
 *   - resolveExecutionPlan(options)
 *
 * CLI usage:
 *   node verifications/tier1/run-tier1-local.mjs [--aspect=all | changed | ui-ux,database,...] [--gate=lint | stryker | gate1,gate2] [--full] [--list] [--errors-only] [--json] [--dry-run] [--root=.]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

/**
 * Validates that a loaded `typescript` module exposes the TypeScript 5.x JavaScript
 * Compiler API (`ts.ScriptTarget`, `ts.createSourceFile`, `ts.SyntaxKind`).
 * Fails fast with an actionable message if a native-only build (e.g. TypeScript 7 `tsgo`)
 * or incompatible package is installed.
 *
 * @param {unknown} tsModule
 * @returns {{ ok: boolean, version: string | null, error?: string }}
 */
export function assertTypeScriptCompilerApi(tsModule) {
  const version =
    tsModule &&
    typeof tsModule === "object" &&
    typeof tsModule.version === "string"
      ? tsModule.version
      : null;

  const hasApi = Boolean(
    tsModule &&
    typeof tsModule === "object" &&
    tsModule.ScriptTarget &&
    typeof tsModule.ScriptTarget.Latest !== "undefined" &&
    typeof tsModule.createSourceFile === "function" &&
    tsModule.SyntaxKind,
  );

  if (!hasApi) {
    const versionHint = version ? ` (detected version: ${version})` : "";
    return {
      ok: false,
      version,
      error:
        `Incompatible TypeScript runtime${versionHint}: installed "typescript" package lacks the JS Compiler API (ts.ScriptTarget / ts.createSourceFile), such as TypeScript 7 (tsgo). ` +
        `Tier 1 AST verification gates require TypeScript 5.x. Pin "typescript": "^5.8.0" in package.json and run "npm ci" or "npm install -D typescript@^5.8.0".`,
    };
  }

  return { ok: true, version };
}

/**
 * Resolves the `typescript` package from `rootDir` (falling back to the harness's own
 * resolution path) and verifies the TypeScript 5.x JS Compiler API is available.
 *
 * @param {string} [rootDir]
 * @returns {{ ok: boolean, version: string | null, error?: string }}
 */
export function checkTypeScriptCompilerRuntime(rootDir = process.cwd()) {
  let tsModule = null;
  let loadError = null;

  try {
    const pkgReq = createRequire(
      path.join(path.resolve(rootDir), "package.json"),
    );
    tsModule = pkgReq("typescript");
  } catch {
    try {
      const localReq = createRequire(import.meta.url);
      tsModule = localReq("typescript");
      loadError = null;
    } catch (fallbackErr) {
      loadError = fallbackErr;
    }
  }

  if (loadError) {
    return {
      ok: false,
      version: null,
      error:
        `Missing TypeScript 5.x runtime: unable to load "typescript" (${loadError instanceof Error ? loadError.message : String(loadError)}). ` +
        `Tier 1 AST verification gates require TypeScript 5.x; run "npm install -D typescript@^5.8.0".`,
    };
  }

  return assertTypeScriptCompilerApi(tsModule);
}

export const ALL_ASPECTS = [
  "ui-ux",
  "database",
  "backend-api",
  "business-logic",
  "architecture",
  "security",
];

/** Fallback triggers used when verifications/checklists/*.yaml is not yet populated. */
const DEFAULT_ASPECT_TRIGGERS = {
  "ui-ux": [
    "src/components/**",
    "src/app/**/page.tsx",
    "src/app/**/layout.tsx",
    "src/app/globals.css",
    "public/**",
    "tests/e2e/**",
    "verifications/tier1/a11y/**",
    "verifications/tier1/run-tier1-local.mjs",
  ],
  database: [
    "supabase/migrations/**",
    "supabase/seed.sql",
    "supabase/config.jsonc",
    "verifications/tier1/db/**",
    "verifications/tier1/run-tier1-local.mjs",
  ],
  "backend-api": [
    "src/app/api/**",
    "src/controllers/**",
    "src/lib/errors/**",
    "src/lib/supabase/**",
    "docs/architecture/openapi.json",
    "verifications/tier1/api/**",
    "verifications/tier1/run-tier1-local.mjs",
  ],
  "business-logic": [
    "src/utils/**",
    "src/services/**",
    "src/controllers/**",
    "src/dto/**",
    "src/types/**",
    "src/lib/errors/**",
    "src/lib/supabase/**",
    "tests/**",
    "tests/e2e/**",
    "verifications/tier1/business-logic/**",
    "verifications/tier1/run-tier1-local.mjs",
  ],
  architecture: [
    "src/**",
    "tsconfig.json",
    "eslint.config.mjs",
    "knip.json",
    "package.json",
    "package-lock.json",
    "verifications/tier1/arch/**",
    "verifications/tier1/perf/**",
    "verifications/tier1/run-tier1-local.mjs",
  ],
  security: [
    "src/app/api/**",
    "src/controllers/**",
    "src/lib/auth/**",
    "src/lib/security/**",
    "src/lib/supabase/**",
    "src/proxy.ts",
    "supabase/migrations/**",
    "verifications/tier1/semgrep/**",
    "verifications/tier1/api/verify-controller-auth-guards.mjs",
    "verifications/tier1/api/public-endpoints-allowlist.json",
    "verifications/tier1/run-tier1-local.mjs",
  ],
};

export const ASPECT_GATE_MAP = {
  "ui-ux": [
    "typecheck",
    "lint",
    "a11y-dom-ids",
    "arbitrary-classes",
    "design-tokens",
    "verify-client-http-contracts",
    "verify-no-use-effect",
    "verify-query-key-factories",
    "verify-no-raw-client-fetch",
    "verify-ui-primitives",
    "verify-route-loading",
    "verify-centralized-formatters",
    "verify-frontend-consistency",
    "anti-mocking-audit",
  ],
  database: [
    "supabase-config-validate",
    "migration-audit",
    "squawk",
    "schema-contracts",
  ],
  "backend-api": [
    "typecheck",
    "lint",
    "openapi-contract-audit",
    "controller-auth-guards",
    "verify-layer-boundaries",
    "verify-error-contracts",
    "verify-typed-constants",
    "verify-ledger-atomicity",
  ],
  "business-logic": [
    "typecheck",
    "lint",
    "verify-error-contracts",
    "verify-typed-constants",
    "verify-ledger-atomicity",
    "anti-mocking-audit",
    "vitest",
    "stryker",
    "stryker-per-file",
  ],
  architecture: [
    "typecheck",
    "lint",
    "knip",
    "dependency-cruiser",
    "verify-layer-boundaries",
    "verify-architecture-patterns",
    "verify-error-contracts",
    "verify-client-http-contracts",
    "verify-typed-constants",
    "verify-ledger-atomicity",
    "verify-no-use-effect",
    "verify-query-key-factories",
    "verify-no-raw-client-fetch",
    "verify-ui-primitives",
    "verify-route-loading",
    "verify-centralized-formatters",
    "verify-frontend-consistency",
    "suppression-gate",
    "production-stub-scan",
    "verify-network-n-plus-one",
  ],
  security: [
    "typecheck",
    "lint",
    "verify-layer-boundaries",
    "verify-error-contracts",
    "verify-typed-constants",
    "verify-ledger-atomicity",
    "anti-mocking-audit",
    "suppression-gate",
    "production-stub-scan",
    "controller-auth-guards",
  ],
};

export const GATE_ORDER = [
  "typecheck",
  "lint",
  "knip",
  "a11y-dom-ids",
  "arbitrary-classes",
  "design-tokens",
  "dependency-cruiser",
  "verify-layer-boundaries",
  "verify-architecture-patterns",
  "verify-error-contracts",
  "verify-client-http-contracts",
  "verify-typed-constants",
  "verify-ledger-atomicity",
  "verify-no-use-effect",
  "verify-query-key-factories",
  "verify-no-raw-client-fetch",
  "verify-ui-primitives",
  "verify-route-loading",
  "verify-centralized-formatters",
  "verify-frontend-consistency",
  "supabase-config-validate",
  "migration-audit",
  "squawk",
  "schema-contracts",
  "openapi-contract-audit",
  "controller-auth-guards",
  "anti-mocking-audit",
  "suppression-gate",
  "production-stub-scan",
  "vitest",
  "verify-network-n-plus-one",
  "stryker",
  "stryker-per-file",
];

/** Fast static gates safe to fan out in parallel (~3-5s wall-clock). */
export const FAST_STATIC_GATES = new Set([
  "a11y-dom-ids",
  "arbitrary-classes",
  "design-tokens",
  "verify-layer-boundaries",
  "verify-architecture-patterns",
  "verify-error-contracts",
  "verify-client-http-contracts",
  "verify-typed-constants",
  "verify-ledger-atomicity",
  "verify-no-use-effect",
  "verify-query-key-factories",
  "verify-no-raw-client-fetch",
  "verify-ui-primitives",
  "verify-route-loading",
  "verify-centralized-formatters",
  "verify-frontend-consistency",
  "supabase-config-validate",
  "migration-audit",
  "squawk",
  "schema-contracts",
  "openapi-contract-audit",
  "controller-auth-guards",
  "anti-mocking-audit",
  "suppression-gate",
  "production-stub-scan",
]);

/** Heavy full-graph / mutation gates excluded from default local fast runs (kept in CI, --aspect=all, and --gate=<name>). */
export const FAST_LOOP_EXCLUDED_GATES = new Set([
  "knip",
  "dependency-cruiser",
  "verify-network-n-plus-one",
  "stryker",
  "stryker-per-file",
]);

/** File patterns that force `vitest related` to fall back to full `vitest run`. */
export const VITEST_FULL_FALLBACK_PATTERNS = [
  "vitest.config.*",
  "tsconfig.json",
  "tsconfig.*.json",
  "package.json",
  "package-lock.json",
  "tests/fixtures/**",
  "**/fixtures/**",
  "**/__fixtures__/**",
  "tests/helpers/**",
  "tests/setup*",
  "supabase/migrations/**",
  "middleware.ts",
  "middleware.js",
  "src/proxy.ts",
  "verifications/tier1/**",
];

/** File patterns that force local cached ESLint to scan the whole repo instead of only changed files. */
export const ESLINT_FULL_FALLBACK_PATTERNS = [
  "eslint.config.*",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "tsconfig.*.json",
];

const ESLINT_LOCAL_CACHE_LOCATION = "node_modules/.cache/eslint/.eslintcache";
const MAX_CLI_ARG_LIST_CHARS = 8_000;

function exceedsCliArgBudget(files) {
  let total = 0;
  for (const file of files) {
    total += file.length + 1;
    if (total > MAX_CLI_ARG_LIST_CHARS) return true;
  }
  return false;
}

const LINTABLE_EXTENSIONS = new Set([
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
]);

const ESLINT_IGNORED_PATTERNS = [
  ".next/**",
  "out/**",
  "build/**",
  "coverage/**",
  ".opencode/**",
  ".hook/**",
  ".verification/**",
  "_trusted_verifications/**",
  ".stitch/**",
  "reports/**",
  "playwright-report/**",
  "test-results/**",
  "next-env.d.ts",
  "node_modules/**",
  ".stryker-tmp/**",
];

/**
 * Parses `aspect` and `path_triggers` from a checklist YAML file without external dependencies.
 *
 * @param {string} yamlText
 * @returns {{ aspect: string | null, path_triggers: string[] }}
 */
export function parseChecklistTriggers(yamlText) {
  const lines = String(yamlText || "").split(/\r?\n/);
  let aspect = null;
  const triggers = [];
  let inTriggers = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const aspectMatch = rawLine.match(/^aspect\s*:\s*["']?([^"'#\s]+)["']?/);
    if (aspectMatch) {
      aspect = aspectMatch[1].trim();
      inTriggers = false;
      continue;
    }

    const inlineTriggersMatch = rawLine.match(
      /^path_triggers\s*:\s*\[(.*)\]\s*(?:#.*)?$/,
    );
    if (inlineTriggersMatch) {
      inTriggers = false;
      const body = inlineTriggersMatch[1].trim();
      if (body) {
        for (const token of body.split(",")) {
          const cleaned = token
            .trim()
            .replace(/^["']|["']$/g, "")
            .trim();
          if (cleaned) triggers.push(cleaned);
        }
      }
      continue;
    }

    if (/^path_triggers\s*:/.test(rawLine)) {
      inTriggers = true;
      continue;
    }

    if (inTriggers) {
      if (/^[a-zA-Z0-9_-]+\s*:/.test(rawLine)) {
        inTriggers = false;
        continue;
      }
      const itemMatch = trimmed.match(/^-\s*["']?([^"'#]+?)["']?\s*(?:#.*)?$/);
      if (itemMatch) {
        triggers.push(itemMatch[1].trim());
      }
    }
  }

  return { aspect, path_triggers: triggers };
}

/**
 * Matches a relative POSIX file path against a glob pattern supporting `**`, `*`, and `?`.
 *
 * @param {string} filePath
 * @param {string} pattern
 * @returns {boolean}
 */
export function matchGlob(filePath, pattern) {
  const normalizedPath = String(filePath || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");
  const normalizedPattern = String(pattern || "")
    .replace(/\\/g, "/")
    .replace(/^\.\//, "");

  if (!normalizedPath || !normalizedPattern) return false;

  let regexStr = "^";
  let i = 0;
  while (i < normalizedPattern.length) {
    const ch = normalizedPattern[i];
    if (ch === "*") {
      if (normalizedPattern[i + 1] === "*") {
        if (normalizedPattern[i + 2] === "/") {
          regexStr += "(?:.+/)?";
          i += 3;
          continue;
        }
        regexStr += ".*";
        i += 2;
        continue;
      }
      regexStr += "[^/]*";
      i += 1;
      continue;
    }
    if (ch === "?") {
      regexStr += "[^/]";
      i += 1;
      continue;
    }
    regexStr += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    i += 1;
  }
  regexStr += "$";

  return new RegExp(regexStr).test(normalizedPath);
}

/**
 * Routes a list of changed file paths to affected verification aspects using
 * `verifications/checklists/*.yaml` path_triggers (with built-in defaults as fallback).
 *
 * @param {string[]} changedFiles
 * @param {string} [checklistsDir]
 * @returns {{ aspects: string[], matchedByAspect: Record<string, string[]> }}
 */
export function routeChangedFilesToAspects(changedFiles, checklistsDir) {
  const triggerMap = new Map();

  if (checklistsDir && fs.existsSync(checklistsDir)) {
    const entries = fs
      .readdirSync(checklistsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(?:ya?ml)$/.test(e.name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const yamlText = fs.readFileSync(
        path.join(checklistsDir, entry.name),
        "utf8",
      );
      const parsed = parseChecklistTriggers(yamlText);
      const aspectName =
        parsed.aspect || entry.name.replace(/\.(?:ya?ml)$/, "");
      if (parsed.path_triggers.length > 0) {
        triggerMap.set(aspectName, parsed.path_triggers);
      }
    }
  }

  if (triggerMap.size === 0) {
    for (const [aspect, patterns] of Object.entries(DEFAULT_ASPECT_TRIGGERS)) {
      triggerMap.set(aspect, patterns);
    }
  }

  const matchedByAspect = {};
  for (const [aspect, patterns] of triggerMap.entries()) {
    const matched = [];
    for (const file of changedFiles) {
      const normalized = String(file).replace(/\\/g, "/");
      if (patterns.some((pat) => matchGlob(normalized, pat))) {
        matched.push(normalized);
      }
    }
    if (matched.length > 0) {
      matchedByAspect[aspect] = matched;
    }
  }

  return {
    aspects: Object.keys(matchedByAspect),
    matchedByAspect,
  };
}

/**
 * Determines whether `vitest related` must fall back to full `vitest run`.
 *
 * @param {string[]} changedFiles
 * @returns {{ fallback: boolean, matchedTriggers: string[], reason: string | null }}
 */
export function shouldFallbackToFullVitest(changedFiles) {
  const normalized = (changedFiles || [])
    .map((f) => String(f).replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter(Boolean);

  if (normalized.length === 0) {
    return {
      fallback: true,
      matchedTriggers: [],
      reason: "no-changed-files",
    };
  }

  const matchedTriggers = normalized.filter((file) =>
    VITEST_FULL_FALLBACK_PATTERNS.some((pattern) => matchGlob(file, pattern)),
  );

  if (matchedTriggers.length > 0) {
    return {
      fallback: true,
      matchedTriggers,
      reason: `fallback-trigger:${matchedTriggers.join(",")}`,
    };
  }

  return {
    fallback: false,
    matchedTriggers: [],
    reason: null,
  };
}

/**
 * Determines whether local fast-loop ESLint should scan the full repo instead of changed files only.
 *
 * @param {string[]} changedFiles
 * @returns {{ fallback: boolean, matchedTriggers: string[], reason: string | null }}
 */
export function shouldFallbackToFullEslint(changedFiles) {
  const normalized = (changedFiles || [])
    .map((f) => String(f).replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter(Boolean);

  if (normalized.length === 0) {
    return {
      fallback: true,
      matchedTriggers: [],
      reason: "no-changed-files",
    };
  }

  const matchedTriggers = normalized.filter((file) =>
    ESLINT_FULL_FALLBACK_PATTERNS.some((pattern) => matchGlob(file, pattern)),
  );

  if (matchedTriggers.length > 0) {
    return {
      fallback: true,
      matchedTriggers,
      reason: `eslint-config-or-deps-changed:${matchedTriggers.join(",")}`,
    };
  }

  return {
    fallback: false,
    matchedTriggers: [],
    reason: null,
  };
}

/**
 * Filters a list of relative file paths to those that ESLint should inspect.
 *
 * @param {string[]} files
 * @returns {string[]}
 */
export function filterLintableFiles(files) {
  return (files || [])
    .map((f) => String(f).replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter((file) => {
      if (!file) return false;
      if (ESLINT_IGNORED_PATTERNS.some((pat) => matchGlob(file, pat))) {
        return false;
      }
      const ext = path.posix.extname(file).toLowerCase();
      return LINTABLE_EXTENSIONS.has(ext);
    });
}

/**
 * Collects changed and untracked files from git relative to rootDir.
 * @param {string} rootDir
 * @returns {string[]}
 */
function detectGitChangedFiles(rootDir) {
  const files = new Set();

  try {
    const diffOut = execFileSync("git", ["diff", "--name-only", "HEAD"], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const line of diffOut.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) files.add(trimmed);
    }
  } catch {
    // Ignore if repository has no HEAD or git is unavailable
  }

  try {
    const untrackedOut = execFileSync(
      "git",
      ["ls-files", "--others", "--exclude-standard"],
      {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    for (const line of untrackedOut.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) files.add(trimmed);
    }
  } catch {
    // Ignore if git is unavailable
  }

  return Array.from(files).sort();
}

/**
 * Lightweight deterministic check for duplicate static `id="..."` literals inside
 * individual TSX components under `src/`.
 * @param {string} rootDir
 */
function runInlineA11yDomIdCheck(rootDir) {
  const srcDir = path.join(rootDir, "src");
  const duplicates = [];

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
        const text = fs.readFileSync(full, "utf8");
        const seen = new Map();
        const re = /\bid="([a-zA-Z0-9_-]+)"/g;
        let m;
        while ((m = re.exec(text)) !== null) {
          const id = m[1];
          seen.set(id, (seen.get(id) || 0) + 1);
        }
        for (const [id, count] of seen.entries()) {
          if (count > 1) {
            duplicates.push(
              `${path.relative(rootDir, full).replace(/\\/g, "/")}: duplicate id="${id}" (${count}x)`,
            );
          }
        }
      }
    }
  }

  walk(srcDir);
  return {
    ok: duplicates.length === 0,
    summary:
      duplicates.length === 0
        ? "Zero duplicate static JSX DOM IDs detected in src/**/*.tsx"
        : `${duplicates.length} duplicate static JSX DOM ID(s) found`,
    details: duplicates,
  };
}

/**
 * Lightweight advisory scan for arbitrary Tailwind bracket classes in `src/components/`.
 * @param {string} rootDir
 */
function runInlineArbitraryClassCheck(rootDir) {
  const compDir = path.join(rootDir, "src", "components");
  let count = 0;

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
        const text = fs.readFileSync(full, "utf8");
        const matches = text.match(/\b[a-z-]+-\[[^\]]+\]/g);
        if (matches) count += matches.length;
      }
    }
  }

  walk(compDir);
  return {
    ok: count === 0,
    summary: `Scanned src/components/**/*.tsx (${count} arbitrary bracket class occurrence(s) found)`,
    details:
      count > 0
        ? [
            `Found ${count} arbitrary Tailwind bracket class occurrence(s) in src/components/`,
          ]
        : [],
  };
}

/**
 * Resolves a Node-based local binary to avoid Windows cmd.exe shell quoting issues
 * (e.g. Next.js route groups like `src/app/(app)/...`) and eliminate wrapper latency.
 */
function resolveNodeBin(rootDir, relJsEntry, binName, args) {
  const nodeCmd = process.execPath;
  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const jsEntryAbs = path.join(rootDir, relJsEntry);

  if (fs.existsSync(jsEntryAbs)) {
    return {
      cmd: nodeCmd,
      args: [relJsEntry, ...args],
    };
  }

  const localBin = path.join(
    rootDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? `${binName}.cmd` : binName,
  );
  if (fs.existsSync(localBin)) {
    return {
      cmd: localBin,
      args: [...args],
    };
  }

  return {
    cmd: npxCmd,
    args: ["--no-install", binName, ...args],
  };
}

/**
 * Builds the gate registry for either `fast` (local inner loop) or `full` (uncached CI / --aspect=all).
 *
 * @param {string} rootDir
 * @param {{
 *   mode?: "fast" | "full",
 *   changedFiles?: string[],
 *   existingFileCheck?: (relPath: string) => boolean
 * }} [options]
 */
export function resolveTrustedVerificationsDir(
  rootDir,
  trustedRootOption = null,
) {
  const raw = trustedRootOption || process.env.TIER1_TRUSTED_ROOT || null;
  if (!raw) {
    return {
      isTrustedOverride: false,
      verificationsDir: path.join(rootDir, "verifications"),
      trustedRepoRoot: rootDir,
    };
  }
  const resolved = path.isAbsolute(raw) ? raw : path.resolve(rootDir, raw);
  const nested = path.join(resolved, "verifications");
  if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) {
    return {
      isTrustedOverride: true,
      verificationsDir: nested,
      trustedRepoRoot: resolved,
    };
  }
  return {
    isTrustedOverride: true,
    verificationsDir: resolved,
    trustedRepoRoot: path.dirname(resolved),
  };
}

export function buildGateRegistry(rootDir, options = {}) {
  const mode = options.mode === "fast" ? "fast" : "full";
  const changedFiles = (options.changedFiles || [])
    .map((f) => String(f).replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter(Boolean);
  const fileExists =
    options.existingFileCheck ||
    ((relPath) => fs.existsSync(path.join(rootDir, relPath)));

  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const nodeCmd = process.execPath;
  const supabaseBin = path.join(
    rootDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "supabase.cmd" : "supabase",
  );
  const hasLocalSupabase = fs.existsSync(supabaseBin);
  const trustedInfo = resolveTrustedVerificationsDir(
    rootDir,
    options.trustedRoot,
  );
  const vDir = trustedInfo.verificationsDir;
  const vPath = (...parts) => path.join(vDir, ...parts);
  const a11yDomIdsScript = vPath("tier1", "a11y", "audit-a11y-dom-ids.mjs");
  const arbitraryClassesScript = vPath(
    "tier1",
    "a11y",
    "audit-arbitrary-classes.mjs",
  );

  const existingChangedFiles = changedFiles.filter((file) => fileExists(file));

  // Typecheck: incremental `tsc --noEmit --incremental` in fast mode, full `tsc --noEmit` in full mode.
  const tscArgs =
    mode === "fast" ? ["--noEmit", "--incremental"] : ["--noEmit"];
  const tscCommand = resolveNodeBin(
    rootDir,
    "node_modules/typescript/bin/tsc",
    "tsc",
    tscArgs,
  );

  // ESLint:
  // - Full mode (--aspect=all, CI, --gate=lint): strictly uncached `eslint --max-warnings=0 .`.
  // - Fast mode (local-only heuristic, NEVER cached in CI):
  //     `eslint --max-warnings=0 --cache --cache-strategy content --cache-location node_modules/.cache/eslint/.eslintcache <changed-files>`
  //     (falls back to full cached scan when eslint config / deps change or no changed files are present).
  let lintGate;
  let eslintStrategy;
  const trustedEslintArgs = [];
  if (trustedInfo.isTrustedOverride) {
    const repoEslint = path.join(
      trustedInfo.trustedRepoRoot,
      "eslint.config.mjs",
    );
    const cfgPath = fs.existsSync(repoEslint)
      ? repoEslint
      : vPath("tier1", "configs", "eslint.config.recommended.mjs");
    trustedEslintArgs.push("--no-config-lookup", "--config", cfgPath);
  }
  if (mode === "full") {
    const eslintCommand = resolveNodeBin(
      rootDir,
      "node_modules/eslint/bin/eslint.js",
      "eslint",
      [...trustedEslintArgs, "--max-warnings=0", "."],
    );
    eslintStrategy = "full-uncached";
    lintGate = {
      name: "lint",
      type: "command",
      ...eslintCommand,
      strategy: eslintStrategy,
    };
  } else {
    const eslintFallback = shouldFallbackToFullEslint(changedFiles);
    if (eslintFallback.fallback) {
      const eslintCommand = resolveNodeBin(
        rootDir,
        "node_modules/eslint/bin/eslint.js",
        "eslint",
        [
          "--max-warnings=0",
          "--cache",
          "--cache-strategy",
          "content",
          "--cache-location",
          ESLINT_LOCAL_CACHE_LOCATION,
          ".",
        ],
      );
      eslintStrategy = "full-cached-local-heuristic";
      lintGate = {
        name: "lint",
        type: "command",
        ...eslintCommand,
        strategy: eslintStrategy,
        timeoutMs: 300_000,
      };
    } else {
      const lintableChanged = filterLintableFiles(existingChangedFiles);
      const lintableDeletedOnly =
        lintableChanged.length === 0 &&
        filterLintableFiles(changedFiles).length > 0;
      if (lintableDeletedOnly) {
        const eslintCommand = resolveNodeBin(
          rootDir,
          "node_modules/eslint/bin/eslint.js",
          "eslint",
          [
            "--max-warnings=0",
            "--cache",
            "--cache-strategy",
            "content",
            "--cache-location",
            ESLINT_LOCAL_CACHE_LOCATION,
            ".",
          ],
        );
        eslintStrategy = "full-cached-delete-only-fallback";
        lintGate = {
          name: "lint",
          type: "command",
          ...eslintCommand,
          strategy: eslintStrategy,
          timeoutMs: 300_000,
        };
      } else if (lintableChanged.length === 0) {
        eslintStrategy = "skip-no-lintable-files";
        lintGate = {
          name: "lint",
          type: "inline",
          strategy: eslintStrategy,
          run: () => ({
            ok: true,
            summary:
              "Skipped ESLint in local fast loop (no lintable changed files)",
            details: [],
          }),
        };
      } else if (exceedsCliArgBudget(lintableChanged)) {
        const eslintCommand = resolveNodeBin(
          rootDir,
          "node_modules/eslint/bin/eslint.js",
          "eslint",
          [
            "--max-warnings=0",
            "--cache",
            "--cache-strategy",
            "content",
            "--cache-location",
            ESLINT_LOCAL_CACHE_LOCATION,
            ".",
          ],
        );
        eslintStrategy = "full-cached-local-heuristic";
        lintGate = {
          name: "lint",
          type: "command",
          ...eslintCommand,
          strategy: eslintStrategy,
        };
      } else {
        const eslintCommand = resolveNodeBin(
          rootDir,
          "node_modules/eslint/bin/eslint.js",
          "eslint",
          [
            "--max-warnings=0",
            "--cache",
            "--cache-strategy",
            "content",
            "--cache-location",
            ESLINT_LOCAL_CACHE_LOCATION,
            ...lintableChanged,
          ],
        );
        eslintStrategy = "changed-cached-local-heuristic";
        lintGate = {
          name: "lint",
          type: "command",
          ...eslintCommand,
          strategy: eslintStrategy,
        };
      }
    }
  }

  // Vitest:
  // - Full mode (--aspect=all, CI, --gate=vitest): full `vitest run`.
  // - Fast mode: `vitest related <changed-files> --run --passWithNoTests`, with automatic fallback
  //   to full `vitest run` whenever vitest.config.*, tsconfig.json, package.json, test fixtures,
  //   or supabase/migrations/** change (or when no existing changed files remain).
  let vitestGate;
  let vitestStrategy;
  let vitestFallbackTriggers = [];
  if (mode === "full") {
    const vitestCommand = resolveNodeBin(
      rootDir,
      "node_modules/vitest/vitest.mjs",
      "vitest",
      ["run"],
    );
    vitestStrategy = "full";
    vitestGate = {
      name: "vitest",
      type: "command",
      ...vitestCommand,
      strategy: vitestStrategy,
      timeoutMs: 300_000,
    };
  } else {
    const vitestFallback = shouldFallbackToFullVitest(changedFiles);
    vitestFallbackTriggers = vitestFallback.matchedTriggers;
    if (
      vitestFallback.fallback ||
      existingChangedFiles.length === 0 ||
      exceedsCliArgBudget(existingChangedFiles)
    ) {
      const vitestCommand = resolveNodeBin(
        rootDir,
        "node_modules/vitest/vitest.mjs",
        "vitest",
        ["run"],
      );
      vitestStrategy = "full";
      vitestGate = {
        name: "vitest",
        type: "command",
        ...vitestCommand,
        strategy: vitestStrategy,
        timeoutMs: 300_000,
        fallbackReason:
          vitestFallback.reason ||
          (existingChangedFiles.length === 0
            ? "no-existing-changed-files"
            : "changed-files-exceed-cli-arg-budget"),
      };
    } else {
      const vitestCommand = resolveNodeBin(
        rootDir,
        "node_modules/vitest/vitest.mjs",
        "vitest",
        ["related", ...existingChangedFiles, "--run", "--passWithNoTests"],
      );
      vitestStrategy = "related";
      vitestGate = {
        name: "vitest",
        type: "command",
        ...vitestCommand,
        strategy: vitestStrategy,
      };
    }
  }

  const trustedKnipArgs = [];
  if (trustedInfo.isTrustedOverride) {
    const repoKnip = path.join(trustedInfo.trustedRepoRoot, "knip.json");
    if (fs.existsSync(repoKnip)) {
      trustedKnipArgs.push("--config", repoKnip);
    }
  }
  const knipCommand = resolveNodeBin(
    rootDir,
    "node_modules/knip/bin/knip.js",
    "knip",
    trustedKnipArgs,
  );
  const depcruiseCommand = resolveNodeBin(
    rootDir,
    "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs",
    "depcruise",
    ["--config", vPath("tier1", "arch", ".dependency-cruiser.mjs"), "src"],
  );
  const strykerCommand = resolveNodeBin(
    rootDir,
    "node_modules/@stryker-mutator/core/bin/stryker.js",
    "stryker",
    [
      "run",
      vPath("tier1", "business-logic", "stryker.config.mjs"),
      "--incremental",
    ],
  );
  const networkAuditCommand = resolveNodeBin(
    rootDir,
    "node_modules/@playwright/test/cli.js",
    "playwright",
    [
      "test",
      "--config",
      vPath("tier1", "perf", "playwright.network-n-plus-one.config.ts"),
    ],
  );

  return {
    gates: {
      typecheck: {
        name: "typecheck",
        type: "command",
        ...tscCommand,
        strategy: mode === "fast" ? "incremental" : "full",
      },
      lint: lintGate,
      knip: {
        name: "knip",
        type: "command",
        ...knipCommand,
      },
      "a11y-dom-ids": fs.existsSync(a11yDomIdsScript)
        ? {
            name: "a11y-dom-ids",
            type: "command",
            cmd: nodeCmd,
            args: [
              vPath("tier1", "a11y", "audit-a11y-dom-ids.mjs"),
              "--fail-on-violation",
            ],
          }
        : {
            name: "a11y-dom-ids",
            type: "inline",
            run: () => runInlineA11yDomIdCheck(rootDir),
          },
      "arbitrary-classes": fs.existsSync(arbitraryClassesScript)
        ? {
            name: "arbitrary-classes",
            type: "command",
            cmd: nodeCmd,
            args: [
              vPath("tier1", "a11y", "audit-arbitrary-classes.mjs"),
              "--fail-on-match",
            ],
          }
        : {
            name: "arbitrary-classes",
            type: "inline",
            run: () => runInlineArbitraryClassCheck(rootDir),
          },
      "verify-layer-boundaries": {
        name: "verify-layer-boundaries",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-layer-boundaries.mjs")],
      },
      "verify-architecture-patterns": {
        name: "verify-architecture-patterns",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-architecture-patterns.mjs")],
      },
      "verify-error-contracts": {
        name: "verify-error-contracts",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-error-contracts.mjs")],
      },
      "verify-client-http-contracts": {
        name: "verify-client-http-contracts",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-client-http-contracts.mjs")],
      },
      "verify-typed-constants": {
        name: "verify-typed-constants",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-typed-constants.mjs")],
      },
      "verify-ledger-atomicity": {
        name: "verify-ledger-atomicity",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-ledger-atomicity.mjs")],
      },
      "verify-no-use-effect": {
        name: "verify-no-use-effect",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-no-use-effect.mjs")],
      },
      "verify-query-key-factories": {
        name: "verify-query-key-factories",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-query-key-factories.mjs")],
      },
      "verify-no-raw-client-fetch": {
        name: "verify-no-raw-client-fetch",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-no-raw-client-fetch.mjs")],
      },
      "verify-ui-primitives": {
        name: "verify-ui-primitives",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-ui-primitives.mjs")],
      },
      "verify-route-loading": {
        name: "verify-route-loading",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-route-loading.mjs")],
      },
      "verify-centralized-formatters": {
        name: "verify-centralized-formatters",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-centralized-formatters.mjs")],
      },
      "verify-frontend-consistency": {
        name: "verify-frontend-consistency",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "arch", "verify-frontend-consistency.mjs")],
      },
      "verify-network-n-plus-one": {
        name: "verify-network-n-plus-one",
        type: "command",
        ...networkAuditCommand,
        timeoutMs: 300_000,
      },
      "dependency-cruiser": {
        name: "dependency-cruiser",
        type: "command",
        ...depcruiseCommand,
      },
      "supabase-config-validate": {
        name: "supabase-config-validate",
        type: "command",
        cmd: hasLocalSupabase ? supabaseBin : npxCmd,
        args: hasLocalSupabase
          ? ["config", "validate"]
          : ["--no-install", "supabase", "config", "validate"],
      },
      "migration-audit": {
        name: "migration-audit",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "db", "check-migrations.mjs"), "--strict"],
      },
      squawk: {
        name: "squawk",
        type: "command",
        cmd: nodeCmd,
        args: [
          vPath("tier1", "db", "run-squawk.mjs"),
          `--config=${vPath("tier1", "db", ".squawk.toml")}`,
        ],
      },
      "schema-contracts": {
        name: "schema-contracts",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "db", "check-schema-contracts.mjs")],
      },
      "openapi-contract-audit": {
        name: "openapi-contract-audit",
        type: "command",
        cmd: nodeCmd,
        args: [
          vPath("tier1", "api", "openapi-contract-check.mjs"),
          "--strict",
          ...(options.baselineAllowlist
            ? [
                `--public-allowlist=${path.join(options.baselineAllowlist, "tier1", "api", "public-endpoints-allowlist.json")}`,
              ]
            : []),
        ],
      },
      "controller-auth-guards": {
        name: "controller-auth-guards",
        type: "command",
        cmd: nodeCmd,
        args: ["verifications/tier1/api/verify-controller-auth-guards.mjs"],
      },
      "anti-mocking-audit": {
        name: "anti-mocking-audit",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "semgrep", "check-anti-mocking.mjs"), "--strict"],
      },
      "suppression-gate": {
        name: "suppression-gate",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "semgrep", "check-suppressions.mjs")],
      },
      "production-stub-scan": {
        name: "production-stub-scan",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "semgrep", "check-production-stubs.mjs")],
      },
      "design-tokens": {
        name: "design-tokens",
        type: "command",
        cmd: nodeCmd,
        args: [vPath("tier1", "a11y", "check-design-tokens.mjs")],
      },
      vitest: vitestGate,
      stryker: {
        name: "stryker",
        type: "command",
        ...strykerCommand,
        timeoutMs: 1_800_000,
      },
      "stryker-per-file": {
        name: "stryker-per-file",
        type: "command",
        cmd: nodeCmd,
        args: [
          vPath("tier1", "business-logic", "check-stryker-per-file.mjs"),
          "--report=reports/mutation/mutation.json",
          "--min-score=70",
        ],
      },
    },
    meta: {
      eslintStrategy,
      vitestStrategy,
      vitestFallbackTriggers,
      typecheckStrategy: mode === "fast" ? "incremental" : "full",
    },
  };
}

/**
 * Pure, deterministic planner that resolves fast-vs-full mode, aspect routing,
 * excluded gates (e.g., Stryker in default local runs), and exact gate commands.
 *
 * @param {{
 *   aspect?: string | null,
 *   gate?: string | null,
 *   full?: boolean,
 *   ci?: boolean,
 *   changedFiles?: string[],
 *   rootDir: string,
 *   checklistsDir?: string,
 *   existingFileCheck?: (relPath: string) => boolean
 * }} options
 */
export function resolveExecutionPlan(options) {
  const aspect = options.aspect ?? null;
  const gate = options.gate ?? null;
  const full = Boolean(options.full);
  const ci = Boolean(options.ci);
  const rootDir = options.rootDir;
  const checklistsDir =
    options.checklistsDir ?? path.join(rootDir, "verifications", "checklists");
  const changedFiles = (options.changedFiles || [])
    .map((f) => String(f).replace(/\\/g, "/").replace(/^\.\//, ""))
    .filter(Boolean);

  if (gate !== null && aspect !== null) {
    return {
      ok: false,
      error: "Cannot specify both --gate and --aspect.",
    };
  }

  let mode;
  let selectedAspects;
  let routingSource;
  let matchedByAspect = {};
  let orderedGates;
  let excludedGates = [];

  if (gate !== null) {
    const requested = gate
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const unknown = requested.filter((g) => !GATE_ORDER.includes(g));
    if (requested.length === 0 || unknown.length > 0) {
      return {
        ok: false,
        error:
          unknown.length > 0
            ? `Unknown --gate value(s): ${unknown.join(", ")}. Valid gates: ${GATE_ORDER.join(", ")}.`
            : `Empty --gate value. Valid gates: ${GATE_ORDER.join(", ")}.`,
        availableGates: [...GATE_ORDER],
      };
    }
    mode = "full";
    const requestedSet = new Set(requested);
    orderedGates = GATE_ORDER.filter((g) => requestedSet.has(g));
    selectedAspects = ALL_ASPECTS.filter((a) =>
      (ASPECT_GATE_MAP[a] || []).some((g) => requestedSet.has(g)),
    );
    routingSource = `cli:--gate=${orderedGates.join(",")}`;
  } else {
    if (aspect === "all") {
      mode = "full";
      selectedAspects = [...ALL_ASPECTS];
      routingSource = "cli:--aspect=all";
    } else if (aspect !== null && aspect !== "changed") {
      const requested = aspect
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const unknown = requested.filter((a) => !ALL_ASPECTS.includes(a));
      if (requested.length === 0 || unknown.length > 0) {
        return {
          ok: false,
          error:
            unknown.length > 0
              ? `Unknown --aspect value(s): ${unknown.join(", ")}. Valid aspects: all, changed, ${ALL_ASPECTS.join(", ")}.`
              : `Empty --aspect value. Valid aspects: all, changed, ${ALL_ASPECTS.join(", ")}.`,
          availableAspects: ["all", "changed", ...ALL_ASPECTS],
        };
      }
      mode = ci || full ? "full" : "fast";
      selectedAspects = requested;
      routingSource = `cli:--aspect=${aspect}`;
    } else {
      mode = ci || full ? "full" : "fast";
      if (changedFiles.length === 0) {
        selectedAspects = [...ALL_ASPECTS];
        routingSource =
          aspect === "changed"
            ? "cli:--aspect=changed:empty-fallback-all"
            : "git-diff:empty-fallback-all";
      } else {
        const routed = routeChangedFilesToAspects(changedFiles, checklistsDir);
        if (routed.aspects.length === 0) {
          selectedAspects = [...ALL_ASPECTS];
          routingSource =
            aspect === "changed"
              ? "cli:--aspect=changed:unmatched-fallback-all"
              : "git-diff:unmatched-fallback-all";
        } else {
          selectedAspects = routed.aspects;
          matchedByAspect = routed.matchedByAspect;
          routingSource =
            aspect === "changed"
              ? "cli:--aspect=changed"
              : "git-diff:checklist-triggers";
        }
      }
    }

    const neededGateSet = new Set();
    for (const selectedAspect of selectedAspects) {
      for (const gateName of ASPECT_GATE_MAP[selectedAspect] || []) {
        neededGateSet.add(gateName);
      }
    }

    if (mode === "fast") {
      excludedGates = GATE_ORDER.filter(
        (g) => neededGateSet.has(g) && FAST_LOOP_EXCLUDED_GATES.has(g),
      );
      for (const excluded of excludedGates) {
        neededGateSet.delete(excluded);
      }
    }

    orderedGates = GATE_ORDER.filter((g) => neededGateSet.has(g));
  }

  const built = buildGateRegistry(rootDir, {
    mode,
    changedFiles,
    existingFileCheck: options.existingFileCheck,
    baselineAllowlist: options.baselineAllowlist ?? null,
  });

  const hasLint = orderedGates.includes("lint");
  const hasVitest = orderedGates.includes("vitest");
  const hasTypecheck = orderedGates.includes("typecheck");

  return {
    ok: true,
    mode,
    routingSource,
    selectedAspects,
    matchedByAspect,
    changedFiles,
    orderedGates,
    excludedGates,
    eslintStrategy: hasLint ? built.meta.eslintStrategy : "none",
    vitestStrategy: hasVitest ? built.meta.vitestStrategy : "none",
    vitestFallbackTriggers: hasVitest ? built.meta.vitestFallbackTriggers : [],
    typecheckStrategy: hasTypecheck ? built.meta.typecheckStrategy : "none",
    registry: built.gates,
  };
}

/**
 * Executes a single gate asynchronously so fast static gates can fan out in parallel.
 */
function stripAnsi(text) {
  return String(text ?? "").replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, "");
}

function summarizeVitestOutput(cleanText) {
  const lines = cleanText.split(/\r?\n/);
  const failedFiles = new Set();
  const failedTests = [];
  const unhandledErrors = [];
  const summaryLines = [];

  const isStackLine = (line) =>
    /^\s*(?:at\s+|>?\s*node_modules\/|❯\s+node_modules\/)/.test(line);

  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();

    if (/^(?:Test Files|Tests|Errors)\s+\d+/.test(trimmed)) {
      summaryLines.push(trimmed);
      continue;
    }

    if (/^FAIL\s+/.test(trimmed)) {
      const target = trimmed.replace(/^FAIL\s+/, "").trim();
      const [filePart, ...testParts] = target.split(/\s+>\s+/);
      const file = filePart.trim();
      const testName = testParts.join(" > ").trim();
      if (file) failedFiles.add(file);

      const details = [];
      let j = i + 1;
      while (j < lines.length && details.length < 6) {
        const nextTrimmed = lines[j].trim();
        if (
          !nextTrimmed ||
          /^[-─]{4,}/.test(nextTrimmed) ||
          /^(?:FAIL|✓|×|stderr\s+\||stdout\s+\||Test Files|Tests|Errors)\b/.test(
            nextTrimmed,
          )
        ) {
          if (details.length > 0) break;
          j += 1;
          continue;
        }
        if (!isStackLine(lines[j])) {
          details.push(nextTrimmed);
        }
        j += 1;
      }

      failedTests.push({
        file,
        ...(testName ? { test: testName } : {}),
        ...(details.length > 0 ? { error: details.join(" | ") } : {}),
      });
      continue;
    }

    if (/^Unhandled Error$/i.test(trimmed)) {
      let message = "";
      let cause = "";
      let file = "";
      let j = i + 1;
      while (j < lines.length && j <= i + 15) {
        const nextTrimmed = lines[j].trim();
        if (!nextTrimmed || /^[-─]{4,}/.test(nextTrimmed)) {
          if (message) break;
          j += 1;
          continue;
        }
        if (
          /^(?:Error|TypeError|ReferenceError|RangeError):/.test(nextTrimmed) &&
          !message
        ) {
          message = nextTrimmed;
          const workerFileMatch = nextTrimmed.match(/for test files?\s+(.+)$/i);
          if (workerFileMatch) {
            file = workerFileMatch[1].trim();
            failedFiles.add(file);
          }
        } else if (/^Caused by:/i.test(nextTrimmed) && !cause) {
          cause = nextTrimmed;
        }
        j += 1;
      }
      if (message) {
        unhandledErrors.push({
          message,
          ...(cause ? { cause } : {}),
          ...(file ? { file } : {}),
        });
      }
    }
  }

  if (
    failedTests.length === 0 &&
    unhandledErrors.length === 0 &&
    summaryLines.length === 0
  ) {
    return null;
  }

  const out = [];
  if (failedFiles.size > 0) {
    out.push(`Failed files (${failedFiles.size}):`);
    for (const file of failedFiles) {
      out.push(`  - ${file}`);
    }
  }

  if (failedTests.length > 0) {
    out.push(`Test failures (${failedTests.length}):`);
    for (const item of failedTests.slice(0, 15)) {
      out.push(`  - ${item.file}${item.test ? ` > ${item.test}` : ""}`);
      if (item.error) out.push(`    ${item.error}`);
    }
    if (failedTests.length > 15) {
      out.push(`  ... (+${failedTests.length - 15} more failures)`);
    }
  }

  if (unhandledErrors.length > 0) {
    out.push(`Unhandled errors (${unhandledErrors.length}):`);
    for (const err of unhandledErrors.slice(0, 10)) {
      out.push(`  - ${err.message}`);
      if (err.cause) out.push(`    ${err.cause}`);
    }
    if (unhandledErrors.length > 10) {
      out.push(`  ... (+${unhandledErrors.length - 10} more unhandled errors)`);
    }
  }

  if (summaryLines.length > 0) {
    out.push("Summary:");
    for (const line of summaryLines) {
      out.push(`  ${line}`);
    }
  }

  out.push("(Re-run with --verbose for full raw Vitest output)");

  return {
    formatted: out.join("\n"),
    failureSummary: {
      failedFiles: [...failedFiles],
      failedTests,
      unhandledErrors,
      summaryLines,
    },
  };
}

export function summarizeGateFailureOutput(gateName, rawOutput, maxLines = 60) {
  const cleanText = stripAnsi(rawOutput).trim();
  if (!cleanText) {
    return { formatted: "", failureSummary: null };
  }

  if (gateName === "vitest") {
    const vitestSummary = summarizeVitestOutput(cleanText);
    if (vitestSummary) {
      return vitestSummary;
    }
  }

  const lines = cleanText.split(/\r?\n/);
  if (lines.length <= maxLines) {
    return { formatted: cleanText, failureSummary: null };
  }

  const headCount = Math.floor(maxLines * 0.65);
  const tailCount = maxLines - headCount;
  const omitted = lines.length - headCount - tailCount;
  const formatted = [
    ...lines.slice(0, headCount),
    `... (${omitted} lines omitted; re-run with --verbose for full output)`,
    ...lines.slice(-tailCount),
  ].join("\n");

  return { formatted, failureSummary: null };
}

function executeGateAsync(gate, rootDir, dryRun) {
  const startedAt = Date.now();

  if (dryRun) {
    return Promise.resolve({
      gate: gate.name,
      status: "skipped",
      exitCode: 0,
      durationMs: 0,
      command:
        gate.type === "command"
          ? `${gate.cmd} ${gate.args.join(" ")}`
          : "inline",
      ...(gate.strategy ? { strategy: gate.strategy } : {}),
    });
  }

  if (gate.type === "inline") {
    const res = gate.run();
    return Promise.resolve({
      gate: gate.name,
      status: res.ok ? "passed" : "failed",
      exitCode: res.ok ? 0 : 1,
      durationMs: Date.now() - startedAt,
      summary: res.summary,
      details: res.details,
      ...(gate.strategy ? { strategy: gate.strategy } : {}),
    });
  }

  return new Promise((resolve) => {
    const needsShell =
      process.platform === "win32" && /\.(?:cmd|bat)$/i.test(gate.cmd);
    const timeoutMs = gate.timeoutMs ?? 180_000;
    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;
    let timedOut = false;

    const child = spawn(gate.cmd, gate.args, {
      cwd: rootDir,
      stdio: ["ignore", "pipe", "pipe"],
      ...(needsShell ? { shell: true } : {}),
    });

    let killTimer = null;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // Ignore kill error
      }
      killTimer = setTimeout(() => {
        if (!settled) {
          try {
            child.kill("SIGKILL");
          } catch {
            // Ignore kill error
          }
        }
      }, 5_000);
    }, timeoutMs);

    child.stdout?.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr?.on("data", (chunk) => stderrChunks.push(chunk));

    const finish = (exitCode, errorMessage) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (killTimer) clearTimeout(killTimer);
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      const timeoutMsg = timedOut
        ? `Gate timed out after ${timeoutMs}ms`
        : null;
      const combinedOutput = [errorMessage, timeoutMsg, stdout, stderr]
        .filter(Boolean)
        .join("\n")
        .trim();

      resolve({
        gate: gate.name,
        status: exitCode === 0 && !timedOut ? "passed" : "failed",
        exitCode: timedOut ? 1 : exitCode,
        durationMs: Date.now() - startedAt,
        command: `${gate.cmd} ${gate.args.join(" ")}`,
        ...(gate.strategy ? { strategy: gate.strategy } : {}),
        ...(errorMessage ? { error: errorMessage } : {}),
        output: combinedOutput,
      });
    };

    child.on("error", (err) => {
      finish(1, err.message);
    });

    child.on("close", (code) => {
      finish(typeof code === "number" ? code : 1, null);
    });
  });
}

export function groupGatesBySpeed(orderedGates) {
  const mediumSet = new Set([
    "typecheck",
    "lint",
    "knip",
    "dependency-cruiser",
  ]);
  const heavySet = new Set(["vitest", "verify-network-n-plus-one"]);
  const heaviestSet = new Set(["stryker", "stryker-per-file"]);

  const fastest = [];
  const medium = [];
  const heavy = [];
  const heaviest = [];

  for (const gate of orderedGates) {
    if (FAST_STATIC_GATES.has(gate)) fastest.push(gate);
    else if (mediumSet.has(gate)) medium.push(gate);
    else if (heavySet.has(gate)) heavy.push(gate);
    else if (heaviestSet.has(gate)) heaviest.push(gate);
    else medium.push(gate);
  }

  return [
    { name: "fast-static", gates: fastest, sequential: false },
    { name: "typecheck-lint-graph", gates: medium, sequential: false },
    { name: "vitest", gates: heavy, sequential: true },
    { name: "mutation", gates: heaviest, sequential: true },
  ].filter((stage) => stage.gates.length > 0);
}

/**
 * Executes a list of async tasks with a bounded concurrency limit.
 */
async function runWithConcurrency(
  items,
  concurrency,
  worker,
  shouldStop = () => false,
) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length && !shouldStop()) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results.filter(Boolean);
}

function parseCliArgs(argv) {
  const args = {
    aspect: null,
    gate: null,
    full: false,
    list: false,
    errorsOnly: false,
    json: false,
    verbose: false,
    failFast: false,
    dryRun: false,
    strict: false,
    baselineAllowlist: null,
    trustedRoot: process.env.TIER1_TRUSTED_ROOT || null,
    root: process.cwd(),
  };

  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg === "--fail-fast") args.failFast = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--full") args.full = true;
    else if (arg === "--list") args.list = true;
    else if (arg === "--errors-only") args.errorsOnly = true;
    else if (arg === "--strict") args.strict = true;
    else if (arg.startsWith("--baseline-allowlist="))
      args.baselineAllowlist = arg.slice("--baseline-allowlist=".length);
    else if (arg.startsWith("--trusted-root="))
      args.trustedRoot = arg.slice("--trusted-root=".length);
    else if (arg.startsWith("--aspect="))
      args.aspect = arg.slice("--aspect=".length);
    else if (arg.startsWith("--gate=")) args.gate = arg.slice("--gate=".length);
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
  }

  return args;
}

async function main() {
  const runStartedAt = Date.now();
  const args = parseCliArgs(process.argv.slice(2));
  const rootDir = path.resolve(args.root);
  const checklistsDir = path.join(rootDir, "verifications", "checklists");

  if (args.list) {
    const options = {
      ok: true,
      tier: 1,
      aspects: [...ALL_ASPECTS],
      gates: [...GATE_ORDER],
      aspectGates: ASPECT_GATE_MAP,
      fastLoopExcludedGates: [...FAST_LOOP_EXCLUDED_GATES],
    };
    if (args.json) {
      console.log(JSON.stringify(options, null, 2));
    } else {
      console.log(`[tier1:local] Tier: 1`);
      console.log(`[tier1:local] Aspects: ${ALL_ASPECTS.join(", ")}`);
      console.log(`[tier1:local] Gates: ${GATE_ORDER.join(", ")}`);
    }
    process.exit(0);
  }

  const isCi = process.env.CI === "true" || process.env.CI === "1";
  const needsGitDiff =
    args.gate === null && args.aspect !== "all" && !isCi && !args.full;
  const changedFiles = needsGitDiff ? detectGitChangedFiles(rootDir) : [];

  const plan = resolveExecutionPlan({
    aspect: args.aspect,
    gate: args.gate,
    full: args.full,
    ci: isCi,
    changedFiles,
    rootDir,
    checklistsDir,
    baselineAllowlist: args.baselineAllowlist,
    trustedRoot: args.trustedRoot,
  });

  if (!plan.ok) {
    if (args.json) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.error(`[tier1:local] ERROR: ${plan.error}`);
    }
    process.exit(1);
  }

  // Fail fast if the installed `typescript` package lacks the 5.x JS Compiler API (e.g. TS 7 tsgo)
  if (!args.dryRun && plan.orderedGates.length > 0) {
    const tsCheck = checkTypeScriptCompilerRuntime(rootDir);
    if (!tsCheck.ok) {
      const errReport = {
        ok: false,
        tier: 1,
        error: tsCheck.error,
        typescriptVersion: tsCheck.version,
      };
      if (args.json) {
        console.log(JSON.stringify(errReport, null, 2));
      } else {
        console.error(`[tier1:local] ERROR: ${tsCheck.error}`);
      }
      process.exit(1);
    }
  }

  // Run independent gates in parallel with bounded concurrency; run Stryker sequentially
  // at the end (if selected) so its internal Vitest worker pool does not thrash CPU.
  const parallelGateNames = plan.orderedGates.filter((g) => g !== "stryker");
  const sequentialGateNames = plan.orderedGates.filter((g) => g === "stryker");
  const maxConcurrency = Math.max(2, Math.min(os.cpus().length, 6));

  const totalGates = plan.orderedGates.length;
  const showProgress = !args.dryRun && totalGates > 0;
  const logProgress = (msg) => {
    if (args.json) {
      console.error(msg);
    } else {
      console.log(msg);
    }
  };
  const activeGates = new Set();
  let completedCount = 0;

  if (showProgress) {
    logProgress(
      `[tier1:local] Running ${totalGates} gate${totalGates === 1 ? "" : "s"} (mode: ${plan.mode}, concurrency: ${maxConcurrency})...`,
    );
  }

  const heartbeatTimer = showProgress
    ? setInterval(() => {
        if (activeGates.size === 0) return;
        const elapsedSec = Math.round((Date.now() - runStartedAt) / 1000);
        logProgress(
          `[tier1:local] ... still running (${elapsedSec}s elapsed, ${completedCount}/${totalGates} done): ${[...activeGates].join(", ")}`,
        );
      }, 15_000)
    : null;
  heartbeatTimer?.unref?.();

  const runGateWithProgress = async (gateName) => {
    const gate = plan.registry[gateName];
    const strategyNote = gate?.strategy ? ` [${gate.strategy}]` : "";
    activeGates.add(gateName);
    if (showProgress) {
      logProgress(
        `[tier1:local] [${completedCount}/${totalGates}] START ${gateName}${strategyNote}`,
      );
    }
    try {
      const res = await executeGateAsync(gate, rootDir, args.dryRun);
      completedCount += 1;
      activeGates.delete(gateName);
      if (showProgress) {
        const icon =
          res.status === "passed"
            ? "PASS"
            : res.status === "skipped"
              ? "SKIP"
              : "FAIL";
        const secs = (res.durationMs / 1000).toFixed(1);
        logProgress(
          `[tier1:local] [${completedCount}/${totalGates}] ${icon}  ${res.gate}${strategyNote} (${secs}s)`,
        );
      }
      return res;
    } catch (err) {
      activeGates.delete(gateName);
      throw err;
    }
  };

  const resultMap = new Map();
  let failFastTriggered = false;
  try {
    if (args.failFast && !args.dryRun) {
      const stages = groupGatesBySpeed(plan.orderedGates);
      for (const stage of stages) {
        if (failFastTriggered) break;
        if (stage.sequential) {
          for (const gateName of stage.gates) {
            if (failFastTriggered) break;
            const res = await runGateWithProgress(gateName);
            resultMap.set(res.gate, res);
            if (res.status === "failed") {
              failFastTriggered = true;
            }
          }
        } else {
          const stageResults = await runWithConcurrency(
            stage.gates,
            maxConcurrency,
            async (gateName) => {
              const res = await runGateWithProgress(gateName);
              if (res.status === "failed") {
                failFastTriggered = true;
              }
              return res;
            },
            () => failFastTriggered,
          );
          for (const res of stageResults) {
            resultMap.set(res.gate, res);
          }
        }
      }

      if (failFastTriggered) {
        for (const gateName of plan.orderedGates) {
          if (!resultMap.has(gateName)) {
            completedCount += 1;
            resultMap.set(gateName, {
              gate: gateName,
              status: "skipped",
              exitCode: 0,
              durationMs: 0,
              summary: "Skipped due to --fail-fast after earlier failure",
              output: "Skipped due to --fail-fast after earlier failure.",
            });
          }
        }
        if (showProgress) {
          logProgress(
            `[tier1:local] --fail-fast triggered: stopping early before heavier gates.`,
          );
        }
      }
    } else {
      if (parallelGateNames.length > 0) {
        const parallelResults = await runWithConcurrency(
          parallelGateNames,
          maxConcurrency,
          (gateName) => runGateWithProgress(gateName),
        );
        for (const res of parallelResults) {
          resultMap.set(res.gate, res);
        }
      }

      const typecheckFailed = resultMap.get("typecheck")?.status === "failed";
      for (const gateName of sequentialGateNames) {
        if (gateName === "stryker" && typecheckFailed && !args.dryRun) {
          completedCount += 1;
          const skippedRes = {
            gate: gateName,
            status: "skipped",
            exitCode: 0,
            durationMs: 0,
            summary: "Skipped Stryker because typecheck failed (fail-fast)",
            output: "Skipped Stryker because typecheck failed.",
          };
          if (showProgress) {
            logProgress(
              `[tier1:local] [${completedCount}/${totalGates}] SKIP  ${gateName} (typecheck failed)`,
            );
          }
          resultMap.set(gateName, skippedRes);
          continue;
        }
        const res = await runGateWithProgress(gateName);
        resultMap.set(res.gate, res);
      }
    }
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
  }

  // Preserve deterministic GATE_ORDER in output.
  const results = plan.orderedGates.map((gateName) => {
    const res = resultMap.get(gateName);
    if (!res || res.status !== "failed" || !res.output || args.verbose) {
      return res;
    }
    const summarized = summarizeGateFailureOutput(res.gate, res.output);
    return {
      ...res,
      output: summarized.formatted,
      ...(summarized.failureSummary
        ? { failureSummary: summarized.failureSummary }
        : {}),
    };
  });
  const totalDurationMs = Date.now() - runStartedAt;

  const passed = results.filter((r) => r.status === "passed");
  const failed = results.filter((r) => r.status === "failed");
  const skipped = results.filter((r) => r.status === "skipped");
  const reportedResults = args.errorsOnly ? failed : results;

  const report = {
    ok: failed.length === 0,
    tier: 1,
    mode: plan.mode,
    routingSource: plan.routingSource,
    aspects: plan.selectedAspects,
    matchedByAspect: plan.matchedByAspect,
    errorsOnly: args.errorsOnly,
    totalDurationMs,
    gatesExecuted: results.length,
    gatesPassed: passed.length,
    gatesFailed: failed.length,
    passedGates: passed.map((r) => r.gate),
    ...(skipped.length > 0 ? { skippedGates: skipped.map((r) => r.gate) } : {}),
    ...(plan.excludedGates.length > 0
      ? { excludedGates: plan.excludedGates }
      : {}),
    failedGates: failed.map((r) => r.gate),
    fastLoopDetails: {
      eslintStrategy: plan.eslintStrategy,
      vitestStrategy: plan.vitestStrategy,
      vitestFallbackTriggers: plan.vitestFallbackTriggers,
      typecheckStrategy: plan.typecheckStrategy,
    },
    results: reportedResults,
  };

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[tier1:local] Mode: ${plan.mode} | Aspects: ${plan.selectedAspects.join(", ") || "none"} (${plan.routingSource})`,
    );
    if (plan.excludedGates.length > 0) {
      console.log(
        `[tier1:local] Excluded from local fast loop: ${plan.excludedGates.join(", ")} (run with --aspect=all or --gate=<name>)`,
      );
    }
    for (const r of results) {
      if (args.errorsOnly && r.status !== "failed") {
        continue;
      }
      const icon =
        r.status === "passed"
          ? "PASS"
          : r.status === "skipped"
            ? "SKIP"
            : "FAIL";
      const strategyNote = r.strategy ? ` [${r.strategy}]` : "";
      console.log(`  [${icon}] ${r.gate}${strategyNote} (${r.durationMs}ms)`);
      if (r.status === "failed" && r.output) {
        console.log(r.output);
      }
    }
    console.log(
      `[tier1:local] Result: ${report.ok ? "PASS" : "FAIL"} (${passed.length}/${results.length} gates passed in ${totalDurationMs}ms).`,
    );
  }

  process.exit(report.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    fileURLToPath(import.meta.url).toLowerCase();

if (isDirectExecution) {
  main().catch((err) => {
    console.error(
      `[tier1:local] FATAL: ${err instanceof Error ? err.message : String(err)}`,
    );
    process.exit(1);
  });
}
