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
 *   node verifications/tier1/run-tier1-local.mjs [--aspect=all | changed | ui-ux,database,...] [--gate=lint | gate1,gate2] [--concurrency=4] [--progress] [--list] [--errors-only] [--json] [--dry-run] [--root=.]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const TIER1_DIR = path.dirname(fileURLToPath(import.meta.url));
const VERIFICATIONS_DIR = path.resolve(TIER1_DIR, "..");
const CANONICAL_REPO_DIR = path.resolve(VERIFICATIONS_DIR, "..");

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
    "e2e/**",
  ],
  database: ["supabase/migrations/**", "supabase/seed.sql"],
  "backend-api": [
    "src/app/api/**",
    "src/controllers/**",
    "src/lib/errors/**",
    "src/lib/supabase/**",
    "docs/architecture/openapi.json",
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
    "e2e/**",
  ],
  architecture: [
    "src/**",
    "tsconfig.json",
    "eslint.config.mjs",
    "verifications/tier1/arch/.dependency-cruiser.mjs",
    "verifications/tier1/arch/verify-layer-boundaries.mjs",
    "verifications/tier1/arch/verify-architecture-patterns.mjs",
    "verifications/tier1/arch/verify-error-contracts.mjs",
    "verifications/tier1/arch/verify-client-http-contracts.mjs",
    "verifications/tier1/arch/verify-typed-constants.mjs",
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
  "ui-ux": ["typecheck", "lint", "a11y-dom-ids", "arbitrary-classes", "design-tokens", "verify-client-http-contracts", "anti-mocking-audit", "vitest"],
  database: ["migration-audit", "schema-contracts"],
  "backend-api": ["typecheck", "lint", "openapi-contract-audit", "controller-auth-guards", "verify-error-contracts", "verify-typed-constants", "vitest", "stryker"],
  "business-logic": ["typecheck", "lint", "anti-mocking-audit", "vitest", "stryker"],
  architecture: [
    "typecheck",
    "lint",
    "dependency-cruiser",
    "verify-layer-boundaries",
    "verify-architecture-patterns",
    "verify-error-contracts",
    "verify-client-http-contracts",
    "verify-typed-constants",
  ],
  security: ["typecheck", "lint", "anti-mocking-audit", "controller-auth-guards", "vitest"],
};

const GATE_ORDER = [
  "typecheck",
  "lint",
  "a11y-dom-ids",
  "arbitrary-classes",
  "design-tokens",
  "dependency-cruiser",
  "verify-layer-boundaries",
  "verify-architecture-patterns",
  "verify-error-contracts",
  "verify-client-http-contracts",
  "verify-typed-constants",
  "migration-audit",
  "schema-contracts",
  "openapi-contract-audit",
  "controller-auth-guards",
  "anti-mocking-audit",
  "vitest",
  "stryker",
];

function buildGateRegistry(rootDir) {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  const nodeCmd = process.execPath;
  const binName = process.platform === "win32" ? "depcruise.cmd" : "depcruise";
  const worktreeDepcruiseBin = path.join(rootDir, "node_modules", ".bin", binName);
  const canonicalDepcruiseBin = path.join(CANONICAL_REPO_DIR, "node_modules", ".bin", binName);
  const depcruiseBin = fs.existsSync(worktreeDepcruiseBin)
    ? worktreeDepcruiseBin
    : fs.existsSync(canonicalDepcruiseBin)
      ? canonicalDepcruiseBin
      : null;
  const strykerBinName = process.platform === "win32" ? "stryker.cmd" : "stryker";
  const worktreeStrykerBin = path.join(rootDir, "node_modules", ".bin", strykerBinName);
  const canonicalStrykerBin = path.join(CANONICAL_REPO_DIR, "node_modules", ".bin", strykerBinName);
  const strykerBin = fs.existsSync(worktreeStrykerBin)
    ? worktreeStrykerBin
    : fs.existsSync(canonicalStrykerBin)
      ? canonicalStrykerBin
      : null;
  const tier1Script = (...segments) => path.join(TIER1_DIR, ...segments);
  const depcruiseConfig = tier1Script("arch", ".dependency-cruiser.mjs");
  const strykerConfig = tier1Script("business-logic", "stryker.config.mjs");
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
      args: [tier1Script("arch", "verify-layer-boundaries.mjs")],
    },
    "verify-architecture-patterns": {
      name: "verify-architecture-patterns",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("arch", "verify-architecture-patterns.mjs")],
    },
    "verify-error-contracts": {
      name: "verify-error-contracts",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("arch", "verify-error-contracts.mjs")],
    },
    "verify-client-http-contracts": {
      name: "verify-client-http-contracts",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("arch", "verify-client-http-contracts.mjs")],
    },
    "verify-typed-constants": {
      name: "verify-typed-constants",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("arch", "verify-typed-constants.mjs")],
    },
    "dependency-cruiser": {
      name: "dependency-cruiser",
      type: "command",
      cmd: depcruiseBin ?? npxCmd,
      args: depcruiseBin
        ? [
            "--config",
            depcruiseConfig,
            "src",
          ]
        : [
            "--no-install",
            "depcruise",
            "--config",
            depcruiseConfig,
            "src",
          ],
    },
    "migration-audit": {
      name: "migration-audit",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("db", "check-migrations.mjs")],
    },
    "schema-contracts": {
      name: "schema-contracts",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("db", "check-schema-contracts.mjs")],
    },
    "openapi-contract-audit": {
      name: "openapi-contract-audit",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("api", "openapi-contract-check.mjs")],
    },
    "controller-auth-guards": {
      name: "controller-auth-guards",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("api", "verify-controller-auth-guards.mjs")],
    },
    "anti-mocking-audit": {
      name: "anti-mocking-audit",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("semgrep", "check-anti-mocking.mjs")],
    },
    "design-tokens": {
      name: "design-tokens",
      type: "command",
      cmd: nodeCmd,
      args: [tier1Script("a11y", "check-design-tokens.mjs")],
    },
    vitest: {
      name: "vitest",
      type: "command",
      cmd: npmCmd,
      args: ["test"],
    },
    stryker: {
      name: "stryker",
      type: "command",
      cmd: strykerBin ?? npxCmd,
      args: strykerBin
        ? ["run", strykerConfig, "--incremental"]
        : ["--no-install", "stryker", "run", strykerConfig, "--incremental"],
      timeoutMs: 300_000,
    },
  };
}

const HEAVY_GATES = new Set([
  "typecheck",
  "lint",
  "dependency-cruiser",
  "vitest",
  "stryker",
]);

const DEFAULT_CONCURRENCY = 4;
const MAX_CONCURRENCY = 16;
const GATE_TIMEOUT_MS = 180_000;
const MAX_GATE_OUTPUT_BYTES = 10 * 1024 * 1024;
const PROGRESS_PREFIX = "__TIER1_PROGRESS__ ";

function emitProgress(enabled, event) {
  if (!enabled) return;
  process.stderr.write(`${PROGRESS_PREFIX}${JSON.stringify(event)}\n`);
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
        gate.type === "command" ? `${gate.cmd} ${gate.args.join(" ")}` : "inline",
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
    });
  }

  return new Promise((resolve) => {
    const needsShell =
      process.platform === "win32" && /\.(?:cmd|bat)$/i.test(gate.cmd);
    const spawnArgs = needsShell
      ? gate.args.map((a) => (/\s/.test(a) ? `"${a}"` : a))
      : gate.args;

    const child = spawn(gate.cmd, spawnArgs, {
      cwd: rootDir,
      stdio: ["ignore", "pipe", "pipe"],
      ...(needsShell ? { shell: true } : {}),
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;

    const gateTimeoutMs =
      typeof gate.timeoutMs === "number" && gate.timeoutMs > 0
        ? gate.timeoutMs
        : GATE_TIMEOUT_MS;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // Ignore
      }
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore
        }
      }, 5_000).unref();
    }, gateTimeoutMs);
    timer.unref();

    const finish = (exitCode, errorMessage = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      const note = timedOut
        ? `Gate timed out after ${gateTimeoutMs}ms`
        : truncated
          ? "[output truncated at 10MB limit]"
          : null;
      const combinedOutput = [errorMessage, note, stdout, stderr]
        .filter(Boolean)
        .join("\n")
        .trim();

      resolve({
        gate: gate.name,
        status: exitCode === 0 && !timedOut ? "passed" : "failed",
        exitCode: timedOut ? 124 : exitCode,
        durationMs: Date.now() - startedAt,
        command: `${gate.cmd} ${gate.args.join(" ")}`,
        ...(errorMessage ? { error: errorMessage } : timedOut ? { error: note } : {}),
        output: combinedOutput,
      });
    };

    child.stdout?.on("data", (chunk) => {
      if (stdoutBytes + chunk.length <= MAX_GATE_OUTPUT_BYTES) {
        stdoutChunks.push(chunk);
        stdoutBytes += chunk.length;
      } else {
        truncated = true;
      }
    });

    child.stderr?.on("data", (chunk) => {
      if (stderrBytes + chunk.length <= MAX_GATE_OUTPUT_BYTES) {
        stderrChunks.push(chunk);
        stderrBytes += chunk.length;
      } else {
        truncated = true;
      }
    });

    child.on("error", (err) => {
      finish(1, err?.message ?? String(err));
    });

    child.on("close", (code) => {
      finish(typeof code === "number" ? code : 1, null);
    });
  });
}

async function runWithConcurrency(items, concurrency, worker) {
  if (items.length === 0) return;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  let nextIdx = 0;

  async function runWorker() {
    while (nextIdx < items.length) {
      const idx = nextIdx;
      nextIdx += 1;
      await worker(items[idx], idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()));
}

function parseCliArgs(argv) {
  const envConcurrency = Number(process.env.TIER1_CONCURRENCY);
  const defaultConcurrency =
    Number.isInteger(envConcurrency) && envConcurrency >= 1 && envConcurrency <= MAX_CONCURRENCY
      ? envConcurrency
      : DEFAULT_CONCURRENCY;

  const args = {
    aspect: null,
    gate: null,
    list: false,
    errorsOnly: false,
    json: false,
    dryRun: false,
    progress: false,
    concurrency: defaultConcurrency,
    root: process.cwd(),
  };

  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--list") args.list = true;
    else if (arg === "--errors-only") args.errorsOnly = true;
    else if (arg === "--progress") args.progress = true;
    else if (arg.startsWith("--aspect=")) args.aspect = arg.slice("--aspect=".length);
    else if (arg.startsWith("--gate=")) args.gate = arg.slice("--gate=".length);
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
    else if (arg.startsWith("--concurrency=")) {
      const parsed = Number(arg.slice("--concurrency=".length));
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_CONCURRENCY) {
        args.concurrency = parsed;
      }
    }
  }

  return args;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const rootDir = path.resolve(args.root);
  const checklistsDir = path.join(VERIFICATIONS_DIR, "checklists");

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
    } else if (args.aspect !== null && args.aspect !== "changed") {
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

  const fastGates = orderedGates.filter((g) => !HEAVY_GATES.has(g));
  const heavyGates = orderedGates.filter((g) => HEAVY_GATES.has(g));
  const resultByGate = new Map();

  emitProgress(args.progress, {
    type: "plan",
    gates: orderedGates,
    total: orderedGates.length,
    concurrency: args.concurrency,
  });

  const runStage = async (gateList, stage) => {
    await runWithConcurrency(gateList, args.concurrency, async (gateName) => {
      emitProgress(args.progress, { type: "gate_start", gate: gateName, stage });
      const res = await executeGateAsync(registry[gateName], rootDir, args.dryRun);
      resultByGate.set(gateName, res);
      emitProgress(args.progress, {
        type: "gate_done",
        gate: gateName,
        stage,
        status: res.status,
        exitCode: res.exitCode,
        durationMs: res.durationMs,
      });
    });
  };

  // Stage 1: fast static checks first, then Stage 2: heavyweight gates in parallel
  await runStage(fastGates, "fast");
  await runStage(heavyGates, "heavy");

  const results = orderedGates.map((gateName) => resultByGate.get(gateName));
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
  main().catch((err) => {
    console.error(err instanceof Error ? err.stack || err.message : String(err));
    process.exit(1);
  });
}
