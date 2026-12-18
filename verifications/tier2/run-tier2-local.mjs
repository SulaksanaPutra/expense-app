#!/usr/bin/env node
/**
 * verifications/tier2/run-tier2-local.mjs
 *
 * Agentic-Pull Tier 2 evidence collector for LedgerSplit.
 * Runs deterministic Tier 2 collectors on the host (Playwright visual capture,
 * Semgrep + git-diff + call-site security bundle, and optional PG17 EXPLAIN/HypoPG)
 * WITHOUT calling Gemini from the host. External AI agents pull the resulting
 * artifacts via server.mjs `read_file` / `fetch_batch` and perform the reasoning.
 *
 * CLI usage:
 *   node verifications/tier2/run-tier2-local.mjs [--aspect=all | changed | ui-ux,security,database] [--gate=visual-capture | security-bundle | db-explain] [--base=HEAD~1] [--errors-only] [--json] [--list] [--root=.]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildTriageBundle } from "./security-triage.mjs";

export const ALL_ASPECTS = ["ui-ux", "security", "database"];

export const ASPECT_GATE_MAP = {
  "ui-ux": ["visual-capture"],
  security: ["security-bundle"],
  database: ["db-explain"],
};

export const GATE_ORDER = ["visual-capture", "security-bundle", "db-explain"];

const TIER2_DIR = path.dirname(fileURLToPath(import.meta.url));
const CANONICAL_ROOT = path.resolve(TIER2_DIR, "..", "..");
const PROGRESS_PREFIX = "__TIER1_PROGRESS__ ";

function parseArgs(argv) {
  const opts = {
    list: false,
    json: false,
    errorsOnly: false,
    aspect: "all",
    gate: null,
    base: "HEAD~1",
    root: process.cwd(),
  };

  for (const arg of argv) {
    if (arg === "--list") opts.list = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--errors-only") opts.errorsOnly = true;
    else if (arg.startsWith("--aspect="))
      opts.aspect = arg.slice("--aspect=".length);
    else if (arg.startsWith("--gate=")) opts.gate = arg.slice("--gate=".length);
    else if (arg.startsWith("--base=")) opts.base = arg.slice("--base=".length);
    else if (arg.startsWith("--root=")) opts.root = arg.slice("--root=".length);
  }
  return opts;
}

function emitProgress(payload) {
  process.stderr.write(`${PROGRESS_PREFIX}${JSON.stringify(payload)}\n`);
}

function toRelPosix(rootDir, targetPath) {
  return path.relative(rootDir, targetPath).split(path.sep).join("/");
}

function resolveSelectedGates(opts, rootDir) {
  if (opts.gate) {
    return GATE_ORDER.includes(opts.gate) ? [opts.gate] : [];
  }
  if (opts.aspect === "all") {
    return [...GATE_ORDER];
  }
  if (opts.aspect === "changed") {
    try {
      const diffOut = execFileSync("git", ["diff", "--name-only", opts.base], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      const files = diffOut.split(/\r?\n/).filter(Boolean);
      const selected = new Set();
      for (const f of files) {
        if (f.startsWith("src/components/") || f.startsWith("src/app/")) {
          selected.add("visual-capture");
        }
        if (
          f.startsWith("src/controllers/") ||
          f.startsWith("src/lib/auth/") ||
          f.startsWith("src/lib/security/") ||
          f.startsWith("src/app/api/")
        ) {
          selected.add("security-bundle");
        }
        if (f.startsWith("supabase/migrations/")) {
          selected.add("db-explain");
        }
      }
      return GATE_ORDER.filter((g) => selected.has(g));
    } catch {
      return [...GATE_ORDER];
    }
  }

  const requested = opts.aspect
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const gateSet = new Set();
  for (const asp of requested) {
    for (const g of ASPECT_GATE_MAP[asp] ?? []) {
      gateSet.add(g);
    }
  }
  return GATE_ORDER.filter((g) => gateSet.has(g));
}

async function isUrlReachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

async function runVisualCapture(rootDir, reportsDir) {
  const outDir = path.join(reportsDir, "visual");
  fs.mkdirSync(outDir, { recursive: true });
  const checklistPath = path.join(
    CANONICAL_ROOT,
    "verifications",
    "checklists",
    "ui-ux.yaml",
  );
  const previewUrl = process.env.PREVIEW_URL || "http://127.0.0.1:3000";

  if (!(await isUrlReachable(previewUrl))) {
    return {
      gate: "visual-capture",
      status: "skipped",
      reason: `Preview server not reachable at ${previewUrl}. Start dev:demo or set PREVIEW_URL to capture mobile screenshots.`,
      artifacts: [toRelPosix(rootDir, checklistPath)],
    };
  }

  const scriptPath = path.join(TIER2_DIR, "visual-audit.mjs");
  const proc = spawnSync(
    process.execPath,
    [
      scriptPath,
      "--capture-only",
      "--checklist",
      checklistPath,
      "--report-dir",
      outDir,
    ],
    {
      cwd: rootDir,
      env: { ...process.env, PREVIEW_URL: previewUrl },
      encoding: "utf8",
      timeout: 120_000,
    },
  );

  const artifacts = fs.existsSync(outDir)
    ? fs
        .readdirSync(outDir)
        .filter((f) => !f.startsWith("."))
        .map((f) => toRelPosix(rootDir, path.join(outDir, f)))
    : [];

  return {
    gate: "visual-capture",
    status: proc.status === 0 ? "passed" : "failed",
    exit_code: proc.status ?? 1,
    artifacts,
    checklist: toRelPosix(rootDir, checklistPath),
    stderr:
      proc.status === 0
        ? undefined
        : (proc.stderr || proc.stdout || "").slice(-1500),
  };
}

function runSecurityBundle(rootDir, reportsDir, baseRef) {
  const outDir = path.join(reportsDir, "security");
  fs.mkdirSync(outDir, { recursive: true });
  const bundlePath = path.join(outDir, "security-triage-bundle.json");
  const sarifPath = path.join(outDir, "semgrep.sarif");
  const rulesPath = path.join(
    CANONICAL_ROOT,
    "verifications",
    "tier1",
    "semgrep",
    "tenant-taint-rules.yaml",
  );
  const checklistPath = path.join(
    CANONICAL_ROOT,
    "verifications",
    "checklists",
    "security.yaml",
  );

  let semgrepStatus = "skipped";
  const semgrepCheck = spawnSync("semgrep", ["--version"], {
    cwd: rootDir,
    encoding: "utf8",
    timeout: 5000,
  });
  if (semgrepCheck.status === 0 && fs.existsSync(rulesPath)) {
    const scan = spawnSync(
      "semgrep",
      ["scan", "--config", rulesPath, "--sarif", "--output", sarifPath, "."],
      { cwd: rootDir, encoding: "utf8", timeout: 90_000 },
    );
    semgrepStatus =
      scan.status === 0 || fs.existsSync(sarifPath) ? "ran" : "failed";
  }

  const prevCwd = process.cwd();
  let bundle;
  try {
    process.chdir(rootDir);
    bundle = buildTriageBundle({
      baseRef,
      sarifPath: fs.existsSync(sarifPath) ? sarifPath : undefined,
      srcRoot: path.join(rootDir, "src"),
    });
  } finally {
    process.chdir(prevCwd);
  }

  fs.writeFileSync(bundlePath, JSON.stringify(bundle, null, 2), "utf8");

  const artifacts = [toRelPosix(rootDir, bundlePath)];
  if (fs.existsSync(sarifPath)) {
    artifacts.push(toRelPosix(rootDir, sarifPath));
  }

  return {
    gate: "security-bundle",
    status: "passed",
    semgrep_status: semgrepStatus,
    sarif_findings_count: bundle.sarif_findings.length,
    affected_symbols_count: bundle.affected_call_sites.length,
    artifacts,
    checklist: toRelPosix(rootDir, checklistPath),
  };
}

function runDbExplain(rootDir, reportsDir) {
  const dbUri =
    process.env.STAGING_DB_RO_URI ||
    process.env.SUPABASE_DB_URL ||
    process.env.PREVIEW_DB_RO_URI ||
    "";

  const outDir = path.join(reportsDir, "db");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "explain-hypopg-report.json");
  const checklistPath = path.join(
    CANONICAL_ROOT,
    "verifications",
    "checklists",
    "database.yaml",
  );

  if (!dbUri) {
    return {
      gate: "db-explain",
      status: "skipped",
      reason:
        "No STAGING_DB_RO_URI, SUPABASE_DB_URL, or PREVIEW_DB_RO_URI configured.",
      artifacts: [],
      checklist: toRelPosix(rootDir, checklistPath),
    };
  }

  const pyCmd = process.platform === "win32" ? "python" : "python3";
  const scriptPath = path.join(TIER2_DIR, "db-explain-hypopg.py");
  const proc = spawnSync(
    pyCmd,
    [scriptPath, "--db-uri", dbUri, "--output", outPath],
    {
      cwd: rootDir,
      encoding: "utf8",
      timeout: 60_000,
    },
  );

  const artifacts = fs.existsSync(outPath)
    ? [toRelPosix(rootDir, outPath)]
    : [];
  return {
    gate: "db-explain",
    status: proc.status === 0 ? "passed" : "failed",
    exit_code: proc.status ?? 1,
    artifacts,
    checklist: toRelPosix(rootDir, checklistPath),
    stderr:
      proc.status === 0
        ? undefined
        : (proc.stderr || proc.stdout || "").slice(-1500),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(opts.root);

  if (opts.list) {
    const listPayload = {
      ok: true,
      tier: 2,
      mode: "agentic-pull",
      aspects: ALL_ASPECTS,
      gates: GATE_ORDER,
      aspectGates: ASPECT_GATE_MAP,
    };
    console.log(JSON.stringify(listPayload, null, 2));
    process.exit(0);
  }

  const gates = resolveSelectedGates(opts, rootDir);
  const reportsDir = path.join(rootDir, "reports", "tier2");
  fs.mkdirSync(reportsDir, { recursive: true });

  const results = [];
  for (let i = 0; i < gates.length; i += 1) {
    const gate = gates[i];
    emitProgress({
      tier: 2,
      phase: "running",
      gate,
      completed: i,
      total: gates.length,
    });

    let res;
    if (gate === "visual-capture") {
      res = await runVisualCapture(rootDir, reportsDir);
    } else if (gate === "security-bundle") {
      res = runSecurityBundle(rootDir, reportsDir, opts.base);
    } else if (gate === "db-explain") {
      res = runDbExplain(rootDir, reportsDir);
    }
    if (res) results.push(res);
  }

  const failed = results.filter((r) => r.status === "failed");
  const allArtifacts = [...new Set(results.flatMap((r) => r.artifacts ?? []))];
  const manifestPath = path.join(reportsDir, "tier2-pull-manifest.json");
  const summary = {
    ok: failed.length === 0,
    tier: 2,
    mode: "agentic-pull",
    timestamp_utc: new Date().toISOString(),
    root: rootDir,
    gates_requested: gates,
    passed_count: results.filter((r) => r.status === "passed").length,
    skipped_count: results.filter((r) => r.status === "skipped").length,
    failed_count: failed.length,
    artifacts: allArtifacts,
    pull_manifest: toRelPosix(rootDir, manifestPath),
    results: opts.errorsOnly
      ? results.filter((r) => r.status !== "passed")
      : results,
  };

  fs.writeFileSync(manifestPath, JSON.stringify(summary, null, 2), "utf8");
  emitProgress({
    tier: 2,
    phase: "done",
    completed: gates.length,
    total: gates.length,
    ok: summary.ok,
  });

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(
      `Tier 2 Agentic-Pull Collector: ${summary.ok ? "OK" : "FAILED"}`,
    );
    console.log(`Manifest: ${summary.pull_manifest}`);
    for (const r of results) {
      console.log(
        `  - ${r.gate}: ${r.status}${r.reason ? ` (${r.reason})` : ""}`,
      );
    }
  }

  process.exit(summary.ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
