#!/usr/bin/env node
/**
 * verifications/tier1/business-logic/check-stryker-per-file.mjs
 *
 * Enforces a minimum per-file mutation score (default 70%) on StrykerJS `mutation.json`
 * so a high repository-wide average cannot mask 0% mutation coverage on newly changed files (C-34).
 *
 * Exports:
 *   - computeFileMutationScore(mutants)
 *   - evaluatePerFileMutationReport(report, options)
 *
 * CLI usage:
 *   node verifications/tier1/business-logic/check-stryker-per-file.mjs \
 *     --report=reports/mutation/mutation.json [--min-score=70] [--changed-files=a.ts,b.ts] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KILLED_STATUSES = new Set(["Killed", "Timeout"]);
const SURVIVED_STATUSES = new Set(["Survived", "NoCoverage"]);

/**
 * Computes mutation score for a single file's mutant array following Stryker's formula:
 *   score = (Killed + Timeout) / (Killed + Timeout + Survived + NoCoverage) * 100
 * Ignored/CompileError/RuntimeError/Pending mutants are excluded from the denominator.
 *
 * @param {Array<{ status?: string }>} mutants
 * @returns {{ score: number | null, detected: number, undetected: number, totalScored: number }}
 */
export function computeFileMutationScore(mutants) {
  let detected = 0;
  let undetected = 0;
  for (const mutant of mutants || []) {
    const status = String(mutant?.status || "");
    if (KILLED_STATUSES.has(status)) {
      detected += 1;
    } else if (SURVIVED_STATUSES.has(status)) {
      undetected += 1;
    }
  }
  const totalScored = detected + undetected;
  if (totalScored === 0) {
    return { score: null, detected: 0, undetected: 0, totalScored: 0 };
  }
  return {
    score: Number(((detected / totalScored) * 100).toFixed(2)),
    detected,
    undetected,
    totalScored,
  };
}

/**
 * Evaluates a parsed Stryker `mutation.json` object against a per-file minimum score.
 *
 * @param {{ files?: Record<string, { mutants?: Array<{ status?: string }> }> }} report
 * @param {{ minScore?: number, changedFiles?: string[] }} [options]
 */
export function evaluatePerFileMutationReport(report, options = {}) {
  const minScore = typeof options.minScore === "number" ? options.minScore : 70;
  const filesObj = report?.files;
  if (!filesObj || typeof filesObj !== "object") {
    return {
      ok: false,
      minScore,
      error: "Invalid Stryker mutation report: missing 'files' map.",
      checkedFiles: [],
      failingFiles: [],
    };
  }

  const filterSet =
    Array.isArray(options.changedFiles) && options.changedFiles.length > 0
      ? new Set(
          options.changedFiles.map((f) =>
            String(f).replace(/\\/g, "/").replace(/^\.\//, ""),
          ),
        )
      : null;

  const checkedFiles = [];
  const failingFiles = [];

  for (const [rawPath, fileEntry] of Object.entries(filesObj)) {
    const normPath = rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
    if (filterSet && !filterSet.has(normPath)) {
      continue;
    }
    const stats = computeFileMutationScore(fileEntry?.mutants || []);
    const row = { file: normPath, ...stats };
    checkedFiles.push(row);
    if (stats.score !== null && stats.score < minScore) {
      failingFiles.push(row);
    }
  }

  return {
    ok: failingFiles.length === 0,
    minScore,
    checkedFiles,
    failingFiles,
  };
}

function parseCliArgs(argv) {
  const opts = {
    report: "reports/mutation/mutation.json",
    minScore: 70,
    changedFiles: [],
    json: false,
  };
  for (const arg of argv) {
    if (arg.startsWith("--report=")) {
      opts.report = arg.slice("--report=".length);
    } else if (arg.startsWith("--min-score=")) {
      const val = Number(arg.slice("--min-score=".length));
      if (!Number.isNaN(val)) opts.minScore = val;
    } else if (arg.startsWith("--changed-files=")) {
      opts.changedFiles = arg
        .slice("--changed-files=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--json") {
      opts.json = true;
    }
  }
  return opts;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const opts = parseCliArgs(process.argv.slice(2));
  if (!fs.existsSync(opts.report)) {
    console.error(
      `[stryker-per-file] Mutation report not found: ${opts.report}`,
    );
    process.exit(1);
  }
  const report = JSON.parse(fs.readFileSync(opts.report, "utf8"));
  const result = evaluatePerFileMutationReport(report, {
    minScore: opts.minScore,
    changedFiles: opts.changedFiles,
  });

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `[stryker-per-file] Checked ${result.checkedFiles.length} file(s) against >=${result.minScore}% threshold: ${result.failingFiles.length} below threshold.`,
    );
    for (const f of result.failingFiles) {
      console.error(
        `  - ${f.file}: ${f.score}% (${f.detected}/${f.totalScored} mutants killed)`,
      );
    }
  }
  process.exit(result.ok ? 0 : 1);
}
