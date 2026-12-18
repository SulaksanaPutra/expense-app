#!/usr/bin/env node
/**
 * verifications/tier1/scripts/check-vitest-results.mjs
 *
 * Enforces zero-skip, non-empty execution on Vitest JSON reporter output in CI (C-33).
 * Prevents silent green builds caused by `test.skip`, `test.todo`, `test.only`,
 * or misconfigured globs running 0 tests.
 *
 * Exports:
 *   - evaluateVitestResults(report)
 *
 * CLI usage:
 *   node verifications/tier1/scripts/check-vitest-results.mjs --results=.vitest/results.json [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Evaluates a parsed Vitest JSON report object.
 *
 * @param {Record<string, unknown>} report
 * @returns {{ ok: boolean, errors: string[], summary: Record<string, number | boolean> }}
 */
export function evaluateVitestResults(report) {
  const errors = [];
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    return {
      ok: false,
      errors: ["Vitest JSON report must be a valid JSON object."],
      summary: {
        total: 0,
        passed: 0,
        failed: 0,
        pending: 0,
        todo: 0,
        success: false,
      },
    };
  }

  const total = Number(report.numTotalTests ?? 0);
  const passed = Number(report.numPassedTests ?? 0);
  const failed = Number(report.numFailedTests ?? 0);
  const pending = Number(report.numPendingTests ?? 0);
  const todo = Number(report.numTodoTests ?? 0);
  const success = Boolean(report.success);

  if (total <= 0) {
    errors.push("Zero tests were executed (numTotalTests === 0).");
  }
  if (!success || failed > 0) {
    errors.push(
      `Vitest reported ${failed} failed test(s) (success=${success}).`,
    );
  }
  if (pending > 0) {
    errors.push(
      `Skipped/pending tests are forbidden in CI (${pending} pending test(s) found).`,
    );
  }
  if (todo > 0) {
    errors.push(`Todo tests are forbidden in CI (${todo} todo test(s) found).`);
  }

  return {
    ok: errors.length === 0,
    errors,
    summary: { total, passed, failed, pending, todo, success },
  };
}

function parseCliArgs(argv) {
  const opts = { results: ".vitest/results.json", json: false };
  for (const arg of argv) {
    if (arg.startsWith("--results=")) {
      opts.results = arg.slice("--results=".length);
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
  if (!fs.existsSync(opts.results)) {
    console.error(
      `[check-vitest-results] Results file not found: ${opts.results}`,
    );
    process.exit(1);
  }
  const parsed = JSON.parse(fs.readFileSync(opts.results, "utf8"));
  const result = evaluateVitestResults(parsed);
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(
      `[check-vitest-results] total=${result.summary.total} passed=${result.summary.passed} failed=${result.summary.failed} pending=${result.summary.pending} todo=${result.summary.todo}`,
    );
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}
