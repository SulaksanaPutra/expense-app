#!/usr/bin/env node
/**
 * verifications/tier1/run-tier1-local.mjs
 *
 * Aspect-routed deterministic Tier 1 local verification orchestrator for LedgerSplit.
 * Uses ONLY Node 22 built-ins so it runs with zero extra installs.
 *
 * Exports:
 *   - parseChecklistTriggers(yamlText)
 *   - matchGlob(filePath, pattern)
 *   - routeChangedFilesToAspects(changedFiles, checklistsDir)
 *
 * CLI usage:
 *   node verifications/tier1/run-tier1-local.mjs [--aspect=all | ui-ux,database,...] [--gate=lint | gate1,gate2] [--list] [--errors-only] [--json] [--dry-run] [--root=.]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ALL_ASPECTS = [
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
  ],
  database: ["supabase/migrations/**", "supabase/seed.sql", "supabase/config.jsonc"],
  "backend-api": [
    "src/app/api/**",
    "src/controllers/**",
    "docs/architecture/openapi.json",
  ],
  "business-logic": [
    "src/utils/**",
    "src/services/**",
    "src/controllers/**",
    "src/dto/**",
    "src/types/**",
    "tests/**",
  ],
  architecture: [
    "src/**",
    "tsconfig.json",
    "eslint.config.mjs",
    "knip.json",
    "package.json",
    "package-lock.json",
    "verifications/tier1/arch/.dependency-cruiser.mjs",
    "verifications/tier1/arch/verify-layer-boundaries.mjs",
    "verifications/tier1/arch/verify-architecture-patterns.mjs",
    "verifications/tier1/arch/verify-error-contracts.mjs",
    "verifications/tier1/arch/verify-typed-constants.mjs",
    "verifications/tier1/arch/verify-ledger-atomicity.mjs",
    "verifications/tier1/arch/ledger-atomicity-allowlist.json",
  ],
  security: [
    "src/app/api/**",
    "src/controllers/**",
    "src/lib/auth/**",
    "src/lib/security/**",
    "src/lib/supabase/**",
    "src/proxy.ts",
    "supabase/migrations/**",
  ],
};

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

    if (/^path_triggers\s*:/.test(rawLine)) {
      inTriggers = true;
      continue;
    }

    if (inTriggers) {
      // Stop reading triggers once another top-level YAML key starts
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
          // "**/" matches zero or more path segments
          regexStr += "(?:.+/)?";
          i += 3;
          continue;
        }
        // "**" matches across path separators
        regexStr += ".*";
        i += 2;
        continue;
      }
      // Single "*" matches within a single path segment
      regexStr += "[^/]*";
      i += 1;
      continue;
    }
    if (ch === "?") {
      regexStr += "[^/]";
      i += 1;
      continue;
    }
    // Escape regex metacharacters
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
      const yamlText = fs.readFileSync(path.join(checklistsDir, entry.name), "utf8");
      const parsed = parseChecklistTriggers(yamlText);
      const aspectName = parsed.aspect || entry.name.replace(/\.(?:ya?ml)$/, "");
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
            duplicates.push(`${path.relative(rootDir, full).replace(/\\/g, "/")}: duplicate id="${id}" (${count}x)`);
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
    ok: true,
    summary: `Scanned src/components/**/*.tsx (${count} arbitrary bracket class occurrence(s) logged)`,
    details: [],
  };
}

const ASPECT_GATE_MAP = {
  "ui-ux": ["typecheck", "lint", "a11y-dom-ids", "arbitrary-classes", "design-tokens", "vitest"],
  database: ["supabase-config-validate", "migration-audit", "schema-contracts"],
  "backend-api": ["typecheck", "lint", "openapi-contract-audit", "controller-auth-guards", "verify-error-contracts", "verify-typed-constants", "verify-ledger-atomicity", "vitest"],
  "business-logic": ["typecheck", "lint", "anti-mocking-audit", "vitest"],
  architecture: [
    "typecheck",
    "lint",
    "knip",
    "dependency-cruiser",
    "verify-layer-boundaries",
    "verify-architecture-patterns",
    "verify-error-contracts",
    "verify-typed-constants",
    "verify-ledger-atomicity",
    "suppression-gate",
    "production-stub-scan",
  ],
  security: [
    "typecheck",
    "lint",
    "anti-mocking-audit",
    "suppression-gate",
    "production-stub-scan",
    "controller-auth-guards",
    "vitest",
  ],
};

const GATE_ORDER = [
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
  "verify-typed-constants",
  "verify-ledger-atomicity",
  "supabase-config-validate",
  "migration-audit",
  "schema-contracts",
  "openapi-contract-audit",
  "controller-auth-guards",
  "anti-mocking-audit",
  "suppression-gate",
  "production-stub-scan",
  "vitest",
];

function buildGateRegistry(rootDir) {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const nodeCmd = process.execPath;
  const depcruiseBin = path.join(
    rootDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "depcruise.cmd" : "depcruise",
  );
  const hasLocalDepcruise = fs.existsSync(depcruiseBin);
  const knipBin = path.join(
    rootDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "knip.cmd" : "knip",
  );
  const hasLocalKnip = fs.existsSync(knipBin);
  const supabaseBin = path.join(
    rootDir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "supabase.cmd" : "supabase",
  );
  const hasLocalSupabase = fs.existsSync(supabaseBin);
  const a11yDomIdsScript = path.join(
    rootDir,
    "scripts",
    "audit-a11y-dom-ids.mjs",
  );
  const arbitraryClassesScript = path.join(
    rootDir,
    "scripts",
    "audit-arbitrary-classes.mjs",
  );

  return {
    typecheck: {
      name: "typecheck",
      type: "command",
      cmd: npmCmd,
      args: ["run", "typecheck"],
    },
    lint: {
      name: "lint",
      type: "command",
      cmd: npmCmd,
      args: ["run", "lint"],
    },
    knip: {
      name: "knip",
      type: "command",
      cmd: hasLocalKnip ? knipBin : npxCmd,
      args: hasLocalKnip ? [] : ["--no-install", "knip"],
    },
    "a11y-dom-ids": fs.existsSync(a11yDomIdsScript)
      ? {
          name: "a11y-dom-ids",
          type: "command",
          cmd: nodeCmd,
          args: ["scripts/audit-a11y-dom-ids.mjs", "--fail-on-violation"],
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
          args: ["scripts/audit-arbitrary-classes.mjs", "--fail-on-match"],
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
      args: ["verifications/tier1/arch/verify-layer-boundaries.mjs"],
    },
    "verify-architecture-patterns": {
      name: "verify-architecture-patterns",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/arch/verify-architecture-patterns.mjs"],
    },
    "verify-error-contracts": {
      name: "verify-error-contracts",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/arch/verify-error-contracts.mjs"],
    },
    "verify-typed-constants": {
      name: "verify-typed-constants",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/arch/verify-typed-constants.mjs"],
    },
    "verify-ledger-atomicity": {
      name: "verify-ledger-atomicity",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/arch/verify-ledger-atomicity.mjs"],
    },
    "dependency-cruiser": {
      name: "dependency-cruiser",
      type: "command",
      cmd: hasLocalDepcruise ? depcruiseBin : npxCmd,
      args: hasLocalDepcruise
        ? [
            "--config",
            "verifications/tier1/arch/.dependency-cruiser.mjs",
            "src",
          ]
        : [
            "--no-install",
            "depcruise",
            "--config",
            "verifications/tier1/arch/.dependency-cruiser.mjs",
            "src",
          ],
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
      args: ["verifications/tier1/db/check-migrations.mjs"],
    },
    "schema-contracts": {
      name: "schema-contracts",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/db/check-schema-contracts.mjs"],
    },
    "openapi-contract-audit": {
      name: "openapi-contract-audit",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/api/openapi-contract-check.mjs"],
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
      args: ["verifications/tier1/semgrep/check-anti-mocking.mjs"],
    },
    "suppression-gate": {
      name: "suppression-gate",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/semgrep/check-suppressions.mjs"],
    },
    "production-stub-scan": {
      name: "production-stub-scan",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/semgrep/check-production-stubs.mjs"],
    },
    "design-tokens": {
      name: "design-tokens",
      type: "command",
      cmd: nodeCmd,
      args: ["verifications/tier1/a11y/check-design-tokens.mjs"],
    },
    vitest: {
      name: "vitest",
      type: "command",
      cmd: npmCmd,
      args: ["test"],
    },
  };
}

function executeGate(gate, rootDir, dryRun) {
  const startedAt = Date.now();

  if (dryRun) {
    return {
      gate: gate.name,
      status: "skipped",
      exitCode: 0,
      durationMs: 0,
      command:
        gate.type === "command" ? `${gate.cmd} ${gate.args.join(" ")}` : "inline",
    };
  }

  if (gate.type === "inline") {
    const res = gate.run();
    return {
      gate: gate.name,
      status: res.ok ? "passed" : "failed",
      exitCode: res.ok ? 0 : 1,
      durationMs: Date.now() - startedAt,
      summary: res.summary,
      details: res.details,
    };
  }

  const needsShell =
    process.platform === "win32" && /\.(?:cmd|bat)$/i.test(gate.cmd);
  const proc = spawnSync(gate.cmd, gate.args, {
    cwd: rootDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 180_000,
    maxBuffer: 10 * 1024 * 1024,
    ...(needsShell ? { shell: true } : {}),
  });

  const exitCode = proc.error
    ? 1
    : typeof proc.status === "number"
      ? proc.status
      : 1;
  const errorMessage = proc.error?.message ?? null;
  const combinedOutput = [errorMessage, proc.stdout || "", proc.stderr || ""]
    .filter(Boolean)
    .join("\n")
    .trim();

  return {
    gate: gate.name,
    status: exitCode === 0 ? "passed" : "failed",
    exitCode,
    durationMs: Date.now() - startedAt,
    command: `${gate.cmd} ${gate.args.join(" ")}`,
    ...(errorMessage ? { error: errorMessage } : {}),
    output: combinedOutput,
  };
}

function parseCliArgs(argv) {
  const args = {
    aspect: null,
    gate: null,
    list: false,
    errorsOnly: false,
    json: false,
    dryRun: false,
    root: process.cwd(),
  };

  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--list") args.list = true;
    else if (arg === "--errors-only") args.errorsOnly = true;
    else if (arg.startsWith("--aspect=")) args.aspect = arg.slice("--aspect=".length);
    else if (arg.startsWith("--gate=")) args.gate = arg.slice("--gate=".length);
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
  }

  return args;
}

function main() {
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

  if (args.gate !== null && args.aspect !== null) {
    const errorMsg = "Cannot specify both --gate and --aspect.";
    if (args.json) {
      console.log(JSON.stringify({ ok: false, error: errorMsg }, null, 2));
    } else {
      console.error(`[tier1:local] ERROR: ${errorMsg}`);
    }
    process.exit(1);
  }

  let selectedAspects;
  let routingSource;
  let matchedByAspect = {};
  let orderedGates;

  if (args.gate !== null) {
    const requested = args.gate
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const unknown = requested.filter((g) => !GATE_ORDER.includes(g));
    if (requested.length === 0 || unknown.length > 0) {
      const errorMsg =
        unknown.length > 0
          ? `Unknown --gate value(s): ${unknown.join(", ")}. Valid gates: ${GATE_ORDER.join(", ")}.`
          : `Empty --gate value. Valid gates: ${GATE_ORDER.join(", ")}.`;
      if (args.json) {
        console.log(
          JSON.stringify(
            { ok: false, error: errorMsg, availableGates: [...GATE_ORDER] },
            null,
            2,
          ),
        );
      } else {
        console.error(`[tier1:local] ERROR: ${errorMsg}`);
      }
      process.exit(1);
    }
    const requestedSet = new Set(requested);
    orderedGates = GATE_ORDER.filter((g) => requestedSet.has(g));
    selectedAspects = ALL_ASPECTS.filter((a) =>
      (ASPECT_GATE_MAP[a] || []).some((g) => requestedSet.has(g)),
    );
    routingSource = `cli:--gate=${orderedGates.join(",")}`;
  } else {
    if (args.aspect === "all") {
      selectedAspects = [...ALL_ASPECTS];
      routingSource = "cli:--aspect=all";
    } else if (args.aspect !== null) {
      const requested = args.aspect
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const unknown = requested.filter((s) => !ALL_ASPECTS.includes(s));
      if (requested.length === 0 || unknown.length > 0) {
        const errorMsg =
          unknown.length > 0
            ? `Unknown --aspect value(s): ${unknown.join(", ")}. Valid aspects: all, ${ALL_ASPECTS.join(", ")}.`
            : `Empty --aspect value. Valid aspects: all, ${ALL_ASPECTS.join(", ")}.`;
        if (args.json) {
          console.log(
            JSON.stringify(
              { ok: false, error: errorMsg, availableAspects: ["all", ...ALL_ASPECTS] },
              null,
              2,
            ),
          );
        } else {
          console.error(`[tier1:local] ERROR: ${errorMsg}`);
        }
        process.exit(1);
      }
      selectedAspects = requested;
      routingSource = `cli:--aspect=${args.aspect}`;
    } else {
      const changed = detectGitChangedFiles(rootDir);
      if (changed.length === 0) {
        selectedAspects = [...ALL_ASPECTS];
        routingSource = "git-diff:empty-fallback-all";
      } else {
        const routed = routeChangedFilesToAspects(changed, checklistsDir);
        selectedAspects = routed.aspects;
        matchedByAspect = routed.matchedByAspect;
        routingSource = "git-diff:checklist-triggers";
      }
    }

    // Deduplicate gates in deterministic execution order
    const neededGateSet = new Set();
    for (const aspect of selectedAspects) {
      for (const gateName of ASPECT_GATE_MAP[aspect] || []) {
        neededGateSet.add(gateName);
      }
    }
    orderedGates = GATE_ORDER.filter((g) => neededGateSet.has(g));
  }

  const registry = buildGateRegistry(rootDir);

  const results = orderedGates.map((gateName) =>
    executeGate(registry[gateName], rootDir, args.dryRun),
  );
  const passed = results.filter((r) => r.status === "passed");
  const failed = results.filter((r) => r.status === "failed");
  const skipped = results.filter((r) => r.status === "skipped");
  const reportedResults = args.errorsOnly ? failed : results;

  const report = {
    ok: failed.length === 0,
    tier: 1,
    routingSource,
    aspects: selectedAspects,
    matchedByAspect,
    errorsOnly: args.errorsOnly,
    gatesExecuted: results.length,
    gatesPassed: passed.length,
    gatesFailed: failed.length,
    passedGates: passed.map((r) => r.gate),
    ...(skipped.length > 0 ? { skippedGates: skipped.map((r) => r.gate) } : {}),
    failedGates: failed.map((r) => r.gate),
    results: reportedResults,
  };

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[tier1:local] Aspects: ${selectedAspects.join(", ") || "none"} (${routingSource})`,
    );
    for (const r of results) {
      if (args.errorsOnly && r.status !== "failed") {
        continue;
      }
      const icon = r.status === "passed" ? "PASS" : r.status === "skipped" ? "SKIP" : "FAIL";
      console.log(`  [${icon}] ${r.gate} (${r.durationMs}ms)`);
      if (r.status === "failed" && r.output) {
        console.log(r.output);
      }
    }
    console.log(
      `[tier1:local] Result: ${report.ok ? "PASS" : "FAIL"} (${passed.length}/${results.length} gates passed).`,
    );
  }

  process.exit(report.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
