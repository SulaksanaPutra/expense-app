#!/usr/bin/env node
/**
 * verifications/tier3/run-tier3-local.mjs
 *
 * Agentic-Pull Tier 3 orchestrator for LedgerSplit.
 * Instead of running an isolated Gemini container in GitHub Actions, this runner:
 *   1. `bundle-context`: Publishes checklists, calibration anchors, and MCP config paths
 *      so an external AI agent can pull them via server.mjs `read_file` / `fetch_batch`.
 *   2. `score-verdict`: Reads `reports/tier3/agent-input.json` (written by the external agent),
 *      runs deterministic DB parity & verdict scoring via `evaluator-harness.mjs`,
 *      and seals `reports/tier3/sha256sums.txt`.
 *   3. `verify-manifest`: Verifies `reports/tier3/sha256sums.txt` integrity.
 *   4. `graduate`: Generates `reports/tier3/graduation-plan.json` from `verdict.json`.
 *
 * CLI usage:
 *   node verifications/tier3/run-tier3-local.mjs [--aspect=all | exploratory-e2e,ratchet] [--gate=bundle-context | score-verdict | verify-manifest | graduate] [--errors-only] [--json] [--list] [--root=.]
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifySha256Manifest } from "./evaluator-harness.mjs";
import { buildGraduationPlan } from "./graduate-ratchet.mjs";

export const ALL_ASPECTS = ["exploratory-e2e", "ratchet"];

export const ASPECT_GATE_MAP = {
  "exploratory-e2e": ["bundle-context", "score-verdict", "verify-manifest"],
  ratchet: ["graduate"],
};

export const GATE_ORDER = [
  "bundle-context",
  "score-verdict",
  "verify-manifest",
  "graduate",
];

const TIER3_DIR = path.dirname(fileURLToPath(import.meta.url));
const CANONICAL_ROOT = path.resolve(TIER3_DIR, "..", "..");
const PROGRESS_PREFIX = "__TIER1_PROGRESS__ ";

function parseArgs(argv) {
  const opts = {
    list: false,
    json: false,
    errorsOnly: false,
    aspect: "all",
    gate: null,
    root: process.cwd(),
  };

  for (const arg of argv) {
    if (arg === "--list") opts.list = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--errors-only") opts.errorsOnly = true;
    else if (arg.startsWith("--aspect="))
      opts.aspect = arg.slice("--aspect=".length);
    else if (arg.startsWith("--gate=")) opts.gate = arg.slice("--gate=".length);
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

function resolveSelectedGates(opts) {
  if (opts.gate) {
    return GATE_ORDER.includes(opts.gate) ? [opts.gate] : [];
  }
  if (opts.aspect === "all" || opts.aspect === "changed") {
    return [...GATE_ORDER];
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

function runBundleContext(rootDir, reportsDir) {
  const contextPath = path.join(reportsDir, "tier3-pull-context.json");
  const payload = {
    schema_version: "1.0",
    mode: "agentic-pull",
    generated_at_utc: new Date().toISOString(),
    pull_files: {
      ui_ux_checklist: toRelPosix(
        rootDir,
        path.join(CANONICAL_ROOT, "verifications", "checklists", "ui-ux.yaml"),
      ),
      business_logic_checklist: toRelPosix(
        rootDir,
        path.join(
          CANONICAL_ROOT,
          "verifications",
          "checklists",
          "business-logic.yaml",
        ),
      ),
      calibration_examples: toRelPosix(
        rootDir,
        path.join(TIER3_DIR, "calibration-examples.json"),
      ),
      mcp_config: toRelPosix(rootDir, path.join(TIER3_DIR, "mcp-config.json")),
      preview_compose: toRelPosix(
        rootDir,
        path.join(TIER3_DIR, "docker-compose.preview.yaml"),
      ),
    },
    submit_input_path: toRelPosix(
      rootDir,
      path.join(reportsDir, "agent-input.json"),
    ),
    submit_input_schema_hint: {
      turns_used: "number",
      expenses: "array (optional DB snapshot rows)",
      settlements: "array (optional DB snapshot rows)",
      raw: {
        scenario_id: "string",
        criteria_results: [
          {
            id: "UI-08",
            constraint: "must_have | advisory",
            pre_verdict_reasoning: "string",
            answer: "YES | NO | UNKNOWN",
            repro_steps: ["string"],
            observed_evidence: "string",
            ambiguity_reason: "string | null",
          },
        ],
        unexpected_defects: [],
      },
    },
  };

  fs.writeFileSync(contextPath, JSON.stringify(payload, null, 2), "utf8");
  return {
    gate: "bundle-context",
    status: "passed",
    artifacts: [
      toRelPosix(rootDir, contextPath),
      ...Object.values(payload.pull_files),
    ],
  };
}

function runScoreVerdict(rootDir, reportsDir) {
  const inputPath = path.join(reportsDir, "agent-input.json");
  if (!fs.existsSync(inputPath)) {
    return {
      gate: "score-verdict",
      status: "skipped",
      reason: `No ${toRelPosix(rootDir, inputPath)} found. External agent should write evaluation results there before scoring.`,
      artifacts: [],
    };
  }

  const harnessPath = path.join(TIER3_DIR, "evaluator-harness.mjs");
  const proc = spawnSync(
    process.execPath,
    [harnessPath, "--artifact-dir", reportsDir, "--input-json", inputPath],
    { cwd: rootDir, encoding: "utf8", timeout: 30_000 },
  );

  // evaluator-harness exits 0=PASS, 1=FAIL, 2=UNKNOWN_FLAG_HUMAN (>2 = infra error)
  const exitCode = proc.status ?? 3;
  const artifacts = ["verdict.json", "db-outcome-diff.json", "sha256sums.txt"]
    .map((f) => path.join(reportsDir, f))
    .filter((p) => fs.existsSync(p))
    .map((p) => toRelPosix(rootDir, p));

  return {
    gate: "score-verdict",
    status: exitCode === 0 ? "passed" : "failed",
    exit_code: exitCode,
    verdict:
      exitCode === 0
        ? "PASS"
        : exitCode === 1
          ? "FAIL"
          : exitCode === 2
            ? "UNKNOWN_FLAG_HUMAN"
            : "INFRA_ERROR",
    artifacts,
    stderr:
      exitCode > 2
        ? (proc.stderr || proc.stdout || "").slice(-1500)
        : undefined,
  };
}

function runVerifyManifest(rootDir, reportsDir) {
  const manifestPath = path.join(reportsDir, "sha256sums.txt");
  if (!fs.existsSync(manifestPath)) {
    return {
      gate: "verify-manifest",
      status: "skipped",
      reason: `No ${toRelPosix(rootDir, manifestPath)} found yet.`,
      artifacts: [],
    };
  }

  const check = verifySha256Manifest(reportsDir);
  return {
    gate: "verify-manifest",
    status: check.ok ? "passed" : "failed",
    checked_files: check.checked,
    mismatches: check.mismatches,
    missing: check.missing,
    unexpected: check.unexpected,
    artifacts: [toRelPosix(rootDir, manifestPath)],
  };
}

function runGraduate(rootDir, reportsDir) {
  const verdictPath = path.join(reportsDir, "verdict.json");
  if (!fs.existsSync(verdictPath)) {
    return {
      gate: "graduate",
      status: "skipped",
      reason: `No ${toRelPosix(rootDir, verdictPath)} found yet.`,
      artifacts: [],
    };
  }

  const bundle = JSON.parse(fs.readFileSync(verdictPath, "utf8"));
  const plan = buildGraduationPlan(bundle);
  const planPath = path.join(reportsDir, "graduation-plan.json");
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), "utf8");

  return {
    gate: "graduate",
    status: "passed",
    graduation_count: Array.isArray(plan?.graduations)
      ? plan.graduations.length
      : 0,
    artifacts: [toRelPosix(rootDir, planPath)],
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(opts.root);

  if (opts.list) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          tier: 3,
          mode: "agentic-pull",
          aspects: ALL_ASPECTS,
          gates: GATE_ORDER,
          aspectGates: ASPECT_GATE_MAP,
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  const gates = resolveSelectedGates(opts);
  const reportsDir = path.join(rootDir, "reports", "tier3");
  fs.mkdirSync(reportsDir, { recursive: true });

  const results = [];
  for (let i = 0; i < gates.length; i += 1) {
    const gate = gates[i];
    emitProgress({
      tier: 3,
      phase: "running",
      gate,
      completed: i,
      total: gates.length,
    });

    if (gate === "bundle-context")
      results.push(runBundleContext(rootDir, reportsDir));
    else if (gate === "score-verdict")
      results.push(runScoreVerdict(rootDir, reportsDir));
    else if (gate === "verify-manifest")
      results.push(runVerifyManifest(rootDir, reportsDir));
    else if (gate === "graduate")
      results.push(runGraduate(rootDir, reportsDir));
  }

  const failed = results.filter((r) => r.status === "failed");
  const allArtifacts = [...new Set(results.flatMap((r) => r.artifacts ?? []))];
  const manifestPath = path.join(reportsDir, "tier3-pull-manifest.json");
  const summary = {
    ok: failed.length === 0,
    tier: 3,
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
    tier: 3,
    phase: "done",
    completed: gates.length,
    total: gates.length,
    ok: summary.ok,
  });

  if (opts.json) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(`Tier 3 Agentic-Pull Runner: ${summary.ok ? "OK" : "FAILED"}`);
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
