/**
 * Tier 3 Isolated Read-Only Playwright MCP Exploratory Evaluator Harness
 * for LedgerSplit.
 *
 * Exports:
 * - computeDeterministicVerdict(raw, dbParityOk, turnsUsed, maxTurns)
 * - verifyLedgerConservationSnapshot(expenses, settlements)
 * - writeSha256Manifest(dir)
 * - verifySha256Manifest(dir)
 *
 * CLI flags:
 *   --artifact-dir <dir>
 *   --scenario <scenario-id>
 *   --input-json <path>        (optional raw evaluator JSON to score)
 *   --verify-manifest          (verify sha256sums.txt inside --artifact-dir)
 *
 * Exit codes:
 *   0 = PASS
 *   1 = FAIL
 *   2 = UNKNOWN_FLAG_HUMAN
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const VALID_CONSTRAINTS = new Set(["must_have", "advisory"]);

/**
 * Deterministic Three-State Aggregator (PASS | FAIL | UNKNOWN_FLAG_HUMAN).
 *
 * Prevents RubricBench Soft-Constraint Fallacy and Implicit Reweighting by
 * computing the final verdict strictly in deterministic code:
 * - Fails on `dbParityOk !== true`, any `must_have` criterion answered `"NO"`,
 *   or any `high`-severity entry in `raw.unexpected_defects`.
 * - Escalates `UNKNOWN_FLAG_HUMAN` on any criterion with a `constraint` outside
 *   `{"must_have", "advisory"}`, any `must_have` answered `"UNKNOWN"`,
 *   missing/empty `pre_verdict_reasoning`, zero evaluated `must_have` criteria,
 *   or invalid/exhausted turn budget.
 * - Advisory criteria never fail the hard verdict.
 * - Passes ONLY when `dbParityOk === true`, valid `turnsUsed < maxTurns`, zero
 *   high-severity unexpected defects, and every `must_have` criterion has
 *   non-empty `pre_verdict_reasoning` and `answer === "YES"`.
 *
 * @param {{
 *   scenario_id?: string,
 *   criteria_results?: Array<{
 *     id: string,
 *     constraint: "must_have" | "advisory",
 *     pre_verdict_reasoning?: string | null,
 *     answer: "YES" | "NO" | "UNKNOWN",
 *     repro_steps?: string[],
 *     observed_evidence?: string,
 *     ambiguity_reason?: string | null,
 *   }>,
 *   unexpected_defects?: Array<{
 *     title: string,
 *     severity: "high" | "medium" | "low",
 *     repro_steps?: string[],
 *     artifact_ref?: string,
 *   }>,
 * }} raw
 * @param {boolean} dbParityOk
 * @param {number} turnsUsed
 * @param {number} maxTurns
 * @returns {{ verdict: "PASS" | "FAIL" | "UNKNOWN_FLAG_HUMAN", rationale: string }}
 */
export function computeDeterministicVerdict(
  raw,
  dbParityOk,
  turnsUsed,
  maxTurns,
) {
  if (dbParityOk !== true) {
    return {
      verdict: "FAIL",
      rationale:
        "Deterministic post-session DB conservation parity check failed.",
    };
  }

  const criteria = Array.isArray(raw?.criteria_results)
    ? raw.criteria_results
    : [];
  const unexpectedDefects = Array.isArray(raw?.unexpected_defects)
    ? raw.unexpected_defects
    : [];

  const mustHaves = criteria.filter((c) => c && c.constraint === "must_have");

  const failedMustHaves = mustHaves.filter((c) => c.answer === "NO");
  if (failedMustHaves.length > 0) {
    return {
      verdict: "FAIL",
      rationale: `Hard must_have criteria failed: ${failedMustHaves.map((c) => c.id).join(", ")}`,
    };
  }

  const highSeverityDefects = unexpectedDefects.filter(
    (d) =>
      d &&
      typeof d.severity === "string" &&
      ["critical", "high", "severe", "blocker"].includes(
        d.severity.toLowerCase(),
      ),
  );
  if (highSeverityDefects.length > 0) {
    return {
      verdict: "FAIL",
      rationale: `High-severity unexpected defect(s) detected: ${highSeverityDefects.map((d) => d.title || "untitled").join(", ")}`,
    };
  }

  const invalidConstraints = criteria.filter(
    (c) =>
      !c ||
      typeof c.constraint !== "string" ||
      !VALID_CONSTRAINTS.has(c.constraint),
  );
  if (invalidConstraints.length > 0) {
    return {
      verdict: "UNKNOWN_FLAG_HUMAN",
      rationale: `Invalid criterion constraint(s) encountered: ${invalidConstraints.map((c) => c?.id ?? "unknown").join(", ")}`,
    };
  }

  if (mustHaves.length === 0) {
    return {
      verdict: "UNKNOWN_FLAG_HUMAN",
      rationale:
        "No must_have criteria were evaluated; escalating for human review.",
    };
  }

  const seenCriteriaIds = new Set();
  const duplicateCriteriaIds = [];
  for (const c of criteria) {
    if (c && typeof c.id === "string" && c.id) {
      if (seenCriteriaIds.has(c.id)) duplicateCriteriaIds.push(c.id);
      seenCriteriaIds.add(c.id);
    }
  }
  if (duplicateCriteriaIds.length > 0) {
    return {
      verdict: "UNKNOWN_FLAG_HUMAN",
      rationale: `Duplicate criterion IDs detected (${duplicateCriteriaIds.join(", ")}); escalating for human review.`,
    };
  }

  const missingReasoning = mustHaves.filter(
    (c) =>
      typeof c.pre_verdict_reasoning !== "string" ||
      c.pre_verdict_reasoning.trim().length === 0,
  );
  if (missingReasoning.length > 0) {
    return {
      verdict: "UNKNOWN_FLAG_HUMAN",
      rationale: `Missing pre_verdict_reasoning on must_have criteria: ${missingReasoning.map((c) => c.id).join(", ")}`,
    };
  }

  const unknownMustHaves = mustHaves.filter((c) => c.answer !== "YES");
  if (unknownMustHaves.length > 0) {
    return {
      verdict: "UNKNOWN_FLAG_HUMAN",
      rationale: `Insufficient evidence or spec ambiguity on: ${unknownMustHaves.map((c) => c.id).join(", ")}`,
    };
  }

  if (
    !Number.isFinite(turnsUsed) ||
    !Number.isFinite(maxTurns) ||
    turnsUsed < 0 ||
    maxTurns <= 0
  ) {
    return {
      verdict: "UNKNOWN_FLAG_HUMAN",
      rationale: `Invalid turn budget metrics (turnsUsed=${turnsUsed}, maxTurns=${maxTurns}); escalating for human review.`,
    };
  }

  if (turnsUsed >= maxTurns) {
    return {
      verdict: "UNKNOWN_FLAG_HUMAN",
      rationale: `Turn budget (${maxTurns}) exhausted before completing exploratory verification.`,
    };
  }

  return {
    verdict: "PASS",
    rationale:
      "All must_have criteria answered YES with verified DB state parity.",
  };
}

/**
 * Pure deterministic LedgerSplit conservation checker over expenses and settlements.
 *
 * Verifies:
 * 1. `expenses` and `settlements` are arrays.
 * 2. Every active (non-deleted) expense has a strictly positive safe integer
 *    `amount_cents`, non-empty `split_breakdown`, non-negative safe integer
 *    `share_cents` for every entry, non-empty unique `user_id` per expense,
 *    and `SUM(share_cents) === amount_cents` (Zero Penny-Bleed Conservation Law).
 * 3. Every confirmed settlement (`status !== "PENDING_CONFIRMATION"`) has a
 *    strictly positive safe integer `amount_cents` and distinct `payer_id !== recipient_id`.
 *
 * @param {readonly Array<{
 *   id: string,
 *   amount_cents: number,
 *   deleted_at?: string | null,
 *   split_breakdown?: readonly Array<{ user_id: string, share_cents: number }> | null,
 * }>} expenses
 * @param {readonly Array<{
 *   id: string,
 *   payer_id: string,
 *   recipient_id: string,
 *   amount_cents: number,
 *   status?: string,
 * }>} settlements
 * @returns {{
 *   parity_ok: boolean,
 *   expenses_checked: number,
 *   settlements_checked: number,
 *   violations: string[],
 * }}
 */
export function verifyLedgerConservationSnapshot(
  expenses = [],
  settlements = [],
) {
  /** @type {string[]} */
  const violations = [];
  let expensesChecked = 0;
  let settlementsChecked = 0;

  if (!Array.isArray(expenses)) {
    violations.push("Snapshot expenses payload is not an array.");
  }
  if (!Array.isArray(settlements)) {
    violations.push("Snapshot settlements payload is not an array.");
  }
  if (violations.length > 0) {
    return {
      parity_ok: false,
      expenses_checked: 0,
      settlements_checked: 0,
      violations,
    };
  }

  for (const exp of expenses) {
    if (!exp || exp.deleted_at) continue;
    expensesChecked += 1;

    if (
      typeof exp.amount_cents !== "number" ||
      !Number.isSafeInteger(exp.amount_cents) ||
      exp.amount_cents <= 0
    ) {
      violations.push(
        `Expense ${exp.id}: amount_cents must be a positive safe integer (${exp.amount_cents}).`,
      );
      continue;
    }

    if (
      !Array.isArray(exp.split_breakdown) ||
      exp.split_breakdown.length === 0
    ) {
      violations.push(
        `Expense ${exp.id}: split_breakdown is empty or missing.`,
      );
      continue;
    }

    let sumShares = 0;
    let sharesValid = true;
    /** @type {Set<string>} */
    const seenUserIds = new Set();

    for (const part of exp.split_breakdown) {
      if (
        !part ||
        typeof part.user_id !== "string" ||
        part.user_id.trim().length === 0
      ) {
        violations.push(
          `Expense ${exp.id}: participant is missing a non-empty user_id.`,
        );
        sharesValid = false;
        break;
      }
      if (seenUserIds.has(part.user_id)) {
        violations.push(
          `Expense ${exp.id}: duplicate participant user_id (${part.user_id}) in split_breakdown.`,
        );
        sharesValid = false;
        break;
      }
      seenUserIds.add(part.user_id);

      if (
        typeof part.share_cents !== "number" ||
        !Number.isSafeInteger(part.share_cents) ||
        part.share_cents < 0
      ) {
        violations.push(
          `Expense ${exp.id}: participant ${part.user_id} has invalid share_cents (${part?.share_cents}).`,
        );
        sharesValid = false;
        break;
      }
      sumShares += part.share_cents;
    }

    if (sharesValid && sumShares !== exp.amount_cents) {
      violations.push(
        `Expense ${exp.id}: split_breakdown sum (${sumShares}) !== amount_cents (${exp.amount_cents}).`,
      );
    }
  }

  for (const settlement of settlements) {
    if (!settlement || settlement.status === "PENDING_CONFIRMATION") continue;
    settlementsChecked += 1;

    if (
      typeof settlement.amount_cents !== "number" ||
      !Number.isSafeInteger(settlement.amount_cents) ||
      settlement.amount_cents <= 0
    ) {
      violations.push(
        `Settlement ${settlement.id}: confirmed amount_cents must be a positive safe integer (${settlement.amount_cents}).`,
      );
    }

    if (
      !settlement.payer_id ||
      !settlement.recipient_id ||
      settlement.payer_id === settlement.recipient_id
    ) {
      violations.push(
        `Settlement ${settlement.id}: payer_id (${settlement.payer_id}) must differ from recipient_id (${settlement.recipient_id}).`,
      );
    }
  }

  return {
    parity_ok: violations.length === 0,
    expenses_checked: expensesChecked,
    settlements_checked: settlementsChecked,
    violations,
  };
}

/**
 * Recursively scans `dir` for regular artifact files (excluding `sha256sums.txt`)
 * and flags any symbolic links encountered.
 *
 * @param {string} rootDir
 * @param {string} [currentDir]
 * @returns {{ files: string[], symlinks: string[] }}
 */
function scanArtifactDir(rootDir, currentDir = rootDir) {
  /** @type {string[]} */
  const files = [];
  /** @type {string[]} */
  const symlinks = [];

  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, fullPath).split(path.sep).join("/");
    if (entry.isSymbolicLink()) {
      symlinks.push(rel);
      continue;
    }
    if (entry.isDirectory()) {
      const nested = scanArtifactDir(rootDir, fullPath);
      files.push(...nested.files);
      symlinks.push(...nested.symlinks);
    } else if (entry.isFile()) {
      if (rel !== "sha256sums.txt") {
        files.push(rel);
      }
    }
  }

  return { files: files.sort(), symlinks: symlinks.sort() };
}

/**
 * Generates a tamper-evident `sha256sums.txt` manifest covering every artifact
 * inside `dir`.
 *
 * @param {string} dir
 * @returns {string} Path to the written manifest file.
 */
export function writeSha256Manifest(dir) {
  const { files } = scanArtifactDir(dir);
  const lines = files.map((rel) => {
    const fullPath = path.join(dir, rel);
    const hash = crypto
      .createHash("sha256")
      .update(fs.readFileSync(fullPath))
      .digest("hex");
    return `${hash}  ${rel}`;
  });
  const manifestPath = path.join(dir, "sha256sums.txt");
  fs.writeFileSync(manifestPath, `${lines.join("\n")}\n`, "utf8");
  return manifestPath;
}

/**
 * Validates that a manifest entry path stays strictly inside `resolvedDir`
 * with no absolute paths or `..` traversal segments.
 *
 * @param {string} resolvedDir
 * @param {string} relPath
 * @returns {string | null} Resolved target path if safe, otherwise `null`.
 */
function resolveSafeManifestPath(resolvedDir, relPath) {
  if (!relPath || relPath.includes("\0")) return null;
  if (
    path.isAbsolute(relPath) ||
    relPath.startsWith("/") ||
    relPath.startsWith("\\") ||
    /^[a-zA-Z]:[\\/]/.test(relPath)
  ) {
    return null;
  }
  const segments = relPath.split(/[\\/]/);
  if (segments.some((seg) => seg === ".." || seg === "")) {
    return null;
  }
  const resolvedTarget = path.resolve(resolvedDir, relPath);
  if (!resolvedTarget.startsWith(`${resolvedDir}${path.sep}`)) {
    return null;
  }
  return resolvedTarget;
}

/**
 * Verifies every digest in `sha256sums.txt` inside `dir` and detects single-byte
 * tampering, missing files, unexpected extra files, malformed lines, duplicate
 * paths, path traversal attempts, and symlinks.
 *
 * @param {string} dir
 * @returns {{
 *   ok: boolean,
 *   checked: number,
 *   mismatches: string[],
 *   missing: string[],
 *   unexpected: string[],
 *   malformed: string[],
 *   invalid: string[],
 *   symlinks: string[],
 * }}
 */
/**
 * Reads a regular file safely without following symlinks by opening with
 * `O_RDONLY | O_NOFOLLOW` and validating via `fstatSync(fd)` before reading,
 * eliminating TOCTOU race conditions between check and use.
 *
 * @param {string} filePath
 * @param {BufferEncoding} [encoding]
 * @returns {string | Buffer}
 */
function readRegularFileNoFollow(filePath, encoding) {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
  const fd = fs.openSync(filePath, flags);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) {
      const err = new Error(`Expected regular file: ${filePath}`);
      /** @type {NodeJS.ErrnoException} */ (err).code = "EISDIR";
      throw err;
    }
    return encoding ? fs.readFileSync(fd, encoding) : fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export function verifySha256Manifest(dir) {
  const resolvedDir = path.resolve(dir);
  const manifestPath = path.join(resolvedDir, "sha256sums.txt");

  /** @type {string[]} */
  const symlinks = [];
  let manifestText;
  try {
    manifestText = String(readRegularFileNoFollow(manifestPath, "utf8"));
  } catch (err) {
    const code = /** @type {NodeJS.ErrnoException | null} */ (err)?.code;
    if (code === "ELOOP") {
      return {
        ok: false,
        checked: 0,
        mismatches: [],
        missing: [],
        unexpected: [],
        malformed: [],
        invalid: [],
        symlinks: ["sha256sums.txt"],
      };
    }
    if (code === "EISDIR") {
      return {
        ok: false,
        checked: 0,
        mismatches: [],
        missing: [],
        unexpected: [],
        malformed: [],
        invalid: ["sha256sums.txt"],
        symlinks: [],
      };
    }
    return {
      ok: false,
      checked: 0,
      mismatches: [],
      missing: ["sha256sums.txt"],
      unexpected: [],
      malformed: [],
      invalid: [],
      symlinks: [],
    };
  }

  const rawLines = manifestText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  /** @type {Map<string, string>} */
  const expected = new Map();
  /** @type {string[]} */
  const malformed = [];
  /** @type {string[]} */
  const invalid = [];

  for (const line of rawLines) {
    const match = /^([a-f0-9]{64})\s+(.+)$/i.exec(line);
    if (!match) {
      malformed.push(line);
      continue;
    }
    const rel = match[2].trim();
    const safeTarget = resolveSafeManifestPath(resolvedDir, rel);
    if (!safeTarget) {
      invalid.push(rel);
      continue;
    }
    const normalizedRel = path
      .relative(resolvedDir, safeTarget)
      .split(path.sep)
      .join("/");
    if (expected.has(normalizedRel)) {
      invalid.push(normalizedRel);
      continue;
    }
    expected.set(normalizedRel, match[1].toLowerCase());
  }

  /** @type {string[]} */
  const mismatches = [];
  /** @type {string[]} */
  const missing = [];
  let checked = 0;

  for (const [rel, expectedHash] of expected.entries()) {
    const fullPath = path.resolve(resolvedDir, rel);
    let content;
    try {
      content = /** @type {Buffer} */ (readRegularFileNoFollow(fullPath));
    } catch (err) {
      const code = /** @type {NodeJS.ErrnoException | null} */ (err)?.code;
      if (code === "ELOOP") {
        symlinks.push(rel);
      } else if (code === "EISDIR") {
        invalid.push(rel);
      } else {
        missing.push(rel);
      }
      continue;
    }
    const actualHash = crypto
      .createHash("sha256")
      .update(content)
      .digest("hex");
    checked += 1;
    const actualBuf = Buffer.from(actualHash, "hex");
    const expectedBuf = Buffer.from(expectedHash, "hex");
    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      mismatches.push(rel);
    }
  }

  const scan = scanArtifactDir(resolvedDir);
  for (const sym of scan.symlinks) {
    if (!symlinks.includes(sym)) {
      symlinks.push(sym);
    }
  }
  const unexpected = scan.files.filter((rel) => !expected.has(rel));

  return {
    ok:
      expected.size > 0 &&
      mismatches.length === 0 &&
      missing.length === 0 &&
      unexpected.length === 0 &&
      malformed.length === 0 &&
      invalid.length === 0 &&
      symlinks.length === 0,
    checked,
    mismatches,
    missing,
    unexpected,
    malformed,
    invalid,
    symlinks,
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

  const artifactDir = path.resolve(getArg("--artifact-dir", "artifacts/tier3"));
  const verifyOnly = args.includes("--verify-manifest");

  if (verifyOnly) {
    const verification = verifySha256Manifest(artifactDir);
    console.log(JSON.stringify(verification, null, 2));
    process.exit(verification.ok ? 0 : 1);
  }

  const scenarioId = getArg("--scenario", "ledgersplit-exploratory-e2e");
  const inputJsonPath = getArg("--input-json", "");
  const maxTurns = Number(getArg("--max-turns", "45"));

  fs.mkdirSync(artifactDir, { recursive: true });

  let rawOutput = {
    scenario_id: scenarioId,
    criteria_results: [
      {
        id: "UI-08",
        constraint: "must_have",
        pre_verdict_reasoning:
          "No live MCP session input provided (--input-json omitted); escalating for human or live-runner execution.",
        answer: "UNKNOWN",
        repro_steps: [],
        observed_evidence:
          "Dry-run CLI invocation without live MCP transcript.",
        ambiguity_reason:
          "Live Playwright MCP session not attached in local dry-run.",
      },
    ],
    unexpected_defects: [],
  };
  let turnsUsed = 0;
  let expenses = [];
  let settlements = [];

  if (inputJsonPath && fs.existsSync(inputJsonPath)) {
    const loaded = JSON.parse(fs.readFileSync(inputJsonPath, "utf8"));
    rawOutput = loaded.raw ?? loaded;
    turnsUsed = typeof loaded.turns_used === "number" ? loaded.turns_used : 0;
    expenses = Array.isArray(loaded.expenses) ? loaded.expenses : [];
    settlements = Array.isArray(loaded.settlements) ? loaded.settlements : [];
  }

  const dbOutcome = verifyLedgerConservationSnapshot(expenses, settlements);
  fs.writeFileSync(
    path.join(artifactDir, "db-outcome-diff.json"),
    JSON.stringify(dbOutcome, null, 2),
    "utf8",
  );

  const { verdict, rationale } = computeDeterministicVerdict(
    rawOutput,
    dbOutcome.parity_ok,
    turnsUsed,
    maxTurns,
  );

  const verdictBundle = {
    schema_version: "1.0",
    scenario_id: scenarioId,
    timestamp_utc: new Date().toISOString(),
    git_sha: process.env.TARGET_SHA ?? "local",
    verdict,
    rationale,
    turns_used: turnsUsed,
    max_turns: maxTurns,
    db_parity_ok: dbOutcome.parity_ok,
    criteria_results: rawOutput.criteria_results ?? [],
    unexpected_defects: rawOutput.unexpected_defects ?? [],
  };

  fs.writeFileSync(
    path.join(artifactDir, "verdict.json"),
    JSON.stringify(verdictBundle, null, 2),
    "utf8",
  );
  writeSha256Manifest(artifactDir);

  console.log(JSON.stringify(verdictBundle, null, 2));
  process.exit(verdict === "PASS" ? 0 : verdict === "FAIL" ? 1 : 2);
}
