/**
 * Tier 3 Explore -> Confirm -> Graduate Ratchet Helper CLI for LedgerSplit.
 *
 * Verifies the cryptographic integrity (`sha256sums.txt`) of a Tier 3 evidence
 * bundle, extracts confirmed FAIL, DB parity failure, and UNKNOWN_FLAG_HUMAN
 * findings from `verdict.json`, and generates a structured graduation plan
 * (suggested Tier 1 checklist YAML entry + Playwright or Vitest regression test stub).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { verifySha256Manifest } from "./evaluator-harness.mjs";

/**
 * Collapses CR/LF newlines to spaces so interpolated strings cannot break
 * generated YAML fields or single-line JS comments/literals.
 *
 * @param {unknown} value
 * @param {string} [fallback]
 * @returns {string}
 */
function sanitizeSingleLine(value, fallback = "") {
  const raw = value == null || value === "" ? fallback : String(value);
  return raw.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Sanitizes text for safe interpolation inside double-quoted YAML or JS strings.
 *
 * @param {unknown} value
 * @param {string} [fallback]
 * @returns {string}
 */
function sanitizeQuoted(value, fallback = "") {
  return sanitizeSingleLine(value, fallback)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, "'");
}

/**
 * Builds a structured Tier 1 graduation plan from a verified Tier 3 verdict bundle.
 *
 * @param {{
 *   scenario_id?: string,
 *   git_sha?: string,
 *   verdict?: string,
 *   rationale?: string,
 *   db_parity_ok?: boolean,
 *   criteria_results?: Array<{
 *     id: string,
 *     constraint: string,
 *     answer: string,
 *     pre_verdict_reasoning?: string,
 *     repro_steps?: string[],
 *     observed_evidence?: string,
 *     ambiguity_reason?: string | null,
 *   }>,
 *   unexpected_defects?: Array<{
 *     title: string,
 *     severity: string,
 *     repro_steps?: string[],
 *     artifact_ref?: string,
 *   }>,
 * }} verdictBundle
 */
export function buildGraduationPlan(verdictBundle) {
  const scenarioId = sanitizeQuoted(
    verdictBundle?.scenario_id,
    "tier3-unknown-scenario",
  );
  const gitSha = sanitizeQuoted(verdictBundle?.git_sha, "unknown");
  const criteria = Array.isArray(verdictBundle?.criteria_results)
    ? verdictBundle.criteria_results
    : [];
  const defects = Array.isArray(verdictBundle?.unexpected_defects)
    ? verdictBundle.unexpected_defects
    : [];

  const actionableCriteria = criteria.filter(
    (c) => c && (c.answer === "NO" || c.answer === "UNKNOWN"),
  );

  const graduations = [];

  if (verdictBundle?.db_parity_ok === false) {
    const suggestedId = "DB-PARITY-GRAD";
    const safeRationale = sanitizeSingleLine(
      verdictBundle?.rationale,
      "Deterministic post-session DB conservation parity check failed.",
    );
    const yamlEntry = [
      `  - id: ${suggestedId}`,
      `    constraint: must_have`,
      `    tier: 1`,
      `    verifier: vitest-property`,
      `    question: "Graduated from ${scenarioId} (db_parity_ok=false): ${sanitizeQuoted(safeRationale)}"`,
      `    evidence_required: "vitest deterministic counterexample + db-outcome-diff.json"`,
      `    graduated_from: "${scenarioId}@${gitSha.slice(0, 8)}"`,
    ].join("\n");

    const regressionStub = [
      `// Suggested Tier 1 Vitest regression stub (${suggestedId})`,
      `import { describe, it, expect } from "vitest";`,
      ``,
      `describe("${suggestedId}: graduated from ${scenarioId}", () => {`,
      `  it("pins post-session DB conservation parity failure", () => {`,
      `    // Rationale: ${safeRationale}`,
      `    expect.fail("TODO: implement regression assertion");`,
      `  });`,
      `});`,
    ].join("\n");

    graduations.push({
      source_id: "db_parity_ok",
      status: "DB_PARITY_FAILURE_CANDIDATE",
      target_checklist: "verifications/checklists/business-logic.yaml",
      suggested_yaml_entry: yamlEntry,
      suggested_regression_stub: regressionStub,
      ambiguity_reason: null,
    });
  }

  for (const item of actionableCriteria) {
    const safeItemId = sanitizeQuoted(item.id, "UNKNOWN-ID");
    const isUi = /^UI-/i.test(safeItemId);
    const targetChecklist = isUi
      ? "verifications/checklists/ui-ux.yaml"
      : "verifications/checklists/business-logic.yaml";
    const suggestedId = `${safeItemId}-GRAD`;

    const safeEvidence = sanitizeQuoted(
      item.observed_evidence || item.pre_verdict_reasoning,
      "Verify confirmed defect never regresses",
    );
    const safeReproSteps = (
      Array.isArray(item.repro_steps) ? item.repro_steps : []
    ).map((s) => sanitizeSingleLine(s));
    const safeAmbiguityOrEvidence = sanitizeSingleLine(
      item.ambiguity_reason ?? item.observed_evidence,
      "n/a",
    );

    const yamlEntry = [
      `  - id: ${suggestedId}`,
      `    constraint: must_have`,
      `    tier: 1`,
      `    verifier: ${isUi ? "playwright-geometry" : "vitest-property"}`,
      `    question: "Graduated from ${scenarioId} (${safeItemId}): ${safeEvidence}"`,
      `    evidence_required: "${isUi ? "playwright bounding-box trace" : "vitest deterministic counterexample"}"`,
      `    graduated_from: "${scenarioId}@${gitSha.slice(0, 8)}"`,
    ].join("\n");

    const regressionStub = isUi
      ? [
          `// Suggested Tier 1 Playwright regression stub (${suggestedId})`,
          `import { test, expect } from "./helpers/error-guard";`,
          ``,
          `test("${suggestedId}: graduated from ${scenarioId}", async ({ page }) => {`,
          `  await page.setViewportSize({ width: 390, height: 844 });`,
          `  // Repro steps from Tier 3 evidence:`,
          ...safeReproSteps.map((s) => `  // - ${s}`),
          `  await page.goto("/dashboard");`,
          `  // Fail closed until replaced with exact locator & bounding-box assertion from aria-snapshots`,
          `  test.fail(true, "TODO: replace with exact locator & bounding-box assertion from aria-snapshots");`,
          `});`,
        ].join("\n")
      : [
          `// Suggested Tier 1 Vitest regression stub (${suggestedId})`,
          `import { describe, it, expect } from "vitest";`,
          ``,
          `describe("${suggestedId}: graduated from ${scenarioId}", () => {`,
          `  it("pins the confirmed counterexample or resolved spec invariant", () => {`,
          ...safeReproSteps.map((s) => `    // - ${s}`),
          `    // Ambiguity / evidence: ${safeAmbiguityOrEvidence}`,
          `    expect.fail("TODO: implement regression assertion");`,
          `  });`,
          `});`,
        ].join("\n");

    graduations.push({
      source_id: safeItemId,
      status:
        item.answer === "NO"
          ? "CONFIRMED_DEFECT_CANDIDATE"
          : "SPEC_AMBIGUITY_TO_RESOLVE",
      target_checklist: targetChecklist,
      suggested_yaml_entry: yamlEntry,
      suggested_regression_stub: regressionStub,
      ambiguity_reason: item.ambiguity_reason ?? null,
    });
  }

  for (let idx = 0; idx < defects.length; idx += 1) {
    const defect = defects[idx];
    const suggestedId = `GRAD-DEFECT-${idx + 1}`;
    const safeTitle = sanitizeQuoted(defect?.title, "unexpected defect");
    const safeArtifactRef = sanitizeQuoted(defect?.artifact_ref, "evidence");
    const safeReproSteps = (
      Array.isArray(defect?.repro_steps) ? defect.repro_steps : []
    ).map((s) => sanitizeSingleLine(s));

    const yamlEntry = [
      `  - id: ${suggestedId}`,
      `    constraint: must_have`,
      `    tier: 1`,
      `    verifier: vitest-property`,
      `    question: "Does LedgerSplit prevent regression of: ${safeTitle}?"`,
      `    evidence_required: "vitest pinned counterexample"`,
      `    graduated_from: "${scenarioId}@${gitSha.slice(0, 8)}"`,
    ].join("\n");

    const regressionStub = [
      `// Suggested Tier 1 Vitest regression stub (${suggestedId})`,
      `import { describe, it, expect } from "vitest";`,
      ``,
      `describe("${suggestedId}: ${safeTitle}", () => {`,
      `  it("reproduces and guards against confirmed Tier 3 defect (${safeArtifactRef})", () => {`,
      ...safeReproSteps.map((s) => `    // - ${s}`),
      `    expect.fail("TODO: implement regression assertion");`,
      `  });`,
      `});`,
    ].join("\n");

    graduations.push({
      source_id: suggestedId,
      status: "UNEXPECTED_DEFECT_CANDIDATE",
      severity: defect?.severity ?? "medium",
      target_checklist: "verifications/checklists/business-logic.yaml",
      suggested_yaml_entry: yamlEntry,
      suggested_regression_stub: regressionStub,
      artifact_ref: defect?.artifact_ref ?? null,
    });
  }

  return {
    schema_version: "1.0",
    scenario_id: scenarioId,
    git_sha: gitSha,
    source_verdict: verdictBundle?.verdict ?? "UNKNOWN_FLAG_HUMAN",
    rationale: verdictBundle?.rationale ?? "",
    graduation_count: graduations.length,
    graduations,
  };
}

/**
 * Verifies a Tier 3 bundle directory and generates its graduation plan.
 *
 * @param {string} bundleDir
 */
export function runGraduateRatchet(bundleDir) {
  const integrity = verifySha256Manifest(bundleDir);
  if (!integrity.ok) {
    return {
      ok: false,
      error:
        "SHA-256 manifest verification failed; refusing to graduate potentially tampered evidence.",
      integrity,
    };
  }

  const verdictPath = path.join(bundleDir, "verdict.json");
  if (!fs.existsSync(verdictPath)) {
    return {
      ok: false,
      error: `verdict.json not found in ${bundleDir}`,
      integrity,
    };
  }

  let verdictBundle;
  try {
    verdictBundle = JSON.parse(fs.readFileSync(verdictPath, "utf8"));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `Invalid JSON in verdict.json: ${message}`,
      integrity,
    };
  }

  const plan = buildGraduationPlan(verdictBundle);
  return {
    ok: true,
    integrity,
    plan,
  };
}

function isDirectCliRun() {
  if (!process.argv[1]) return false;
  return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

if (isDirectCliRun()) {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback) => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
  };

  const bundleDir = path.resolve(getArg("--bundle-dir", "artifacts/tier3"));
  const outputPath = getArg("--output", "");
  const result = runGraduateRatchet(bundleDir);

  const json = JSON.stringify(result, null, 2);
  if (outputPath) {
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    fs.writeFileSync(path.resolve(outputPath), `${json}\n`, "utf8");
  }
  console.log(json);
  process.exit(result.ok ? 0 : 1);
}
