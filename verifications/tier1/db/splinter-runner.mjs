#!/usr/bin/env node
/**
 * verifications/tier1/db/splinter-runner.mjs
 *
 * Deterministic severity-gated upstream Supabase splinter.sql CI runner (ADR-0015 / Issue #265).
 * Executes pinned upstream splinter.sql via `psql` with `SET pgrst.db_schemas = 'public';`
 * and gates findings against a CODEOWNERS-protected exact cache_key allowlist.
 *
 * Exports:
 *   - BLOCKING_WARN_CODES
 *   - extractLintId(finding)
 *   - extractLintCode(finding)
 *   - isBlockingFinding(finding)
 *   - validateAllowlist(allowlist)
 *   - evaluateSplinterFindings(findings, allowlist)
 *   - parseCsvRows(csvText)
 *   - buildSplinterSqlInput(splinterSql, dbSchemas)
 *
 * CLI usage:
 *   node verifications/tier1/db/splinter-runner.mjs [--db-url=<url>] [--sql=<path>] [--allowlist=<path>] [--db-schemas=public] [--json]
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SQL_PATH = path.join(__dirname, "splinter.sql");
const DEFAULT_ALLOWLIST_PATH = path.join(__dirname, "splinter-allowlist.json");

export const BLOCKING_WARN_CODES = new Set([
  "0003",
  "0006",
  "0010",
  "0011",
  "0013",
  "0016",
  "0024",
  "0028",
  "0029",
  "0031",
  "0032",
]);

const BLOCKING_INFO_CODES = new Set(["0001"]);
const IGNORED_INFO_CODES = new Set(["0005"]);
const FORBIDDEN_ALLOWLIST_CODES = new Set(["0028"]);

const NAME_TO_LINT_ID = new Map([
  ["unindexed_foreign_keys", "0001_unindexed_foreign_keys"],
  ["auth_users_exposed", "0002_auth_users_exposed"],
  ["auth_rls_initplan", "0003_auth_rls_initplan"],
  ["no_primary_key", "0004_no_primary_key"],
  ["unused_index", "0005_unused_index"],
  ["multiple_permissive_policies", "0006_multiple_permissive_policies"],
  ["policy_exists_rls_disabled", "0007_policy_exists_rls_disabled"],
  ["rls_enabled_no_policy", "0008_rls_enabled_no_policy"],
  ["duplicate_index", "0009_duplicate_index"],
  ["security_definer_view", "0010_security_definer_view"],
  ["function_search_path_mutable", "0011_function_search_path_mutable"],
  ["rls_disabled_in_public", "0013_rls_disabled_in_public"],
  ["extension_in_public", "0014_extension_in_public"],
  ["rls_references_user_metadata", "0015_rls_references_user_metadata"],
  ["materialized_view_in_api", "0016_materialized_view_in_api"],
  ["foreign_table_in_api", "0017_foreign_table_in_api"],
  ["insecure_queue_exposed_in_api", "0019_insecure_queue_exposed_in_api"],
  ["table_bloat", "0020_table_bloat"],
  ["fkey_to_auth_unique", "0021_fkey_to_auth_unique"],
  ["extension_versions_outdated", "0022_extension_versions_outdated"],
  ["sensitive_columns_exposed", "0023_sensitive_columns_exposed"],
  ["rls_policy_always_true", "0024_permissive_rls_policy"],
  ["public_bucket_allows_listing", "0025_public_bucket_allows_listing"],
  ["pg_graphql_anon_table_exposed", "0026_pg_graphql_anon_table_exposed"],
  [
    "pg_graphql_authenticated_table_exposed",
    "0027_pg_graphql_authenticated_table_exposed",
  ],
  [
    "anon_security_definer_function_executable",
    "0028_anon_security_definer_function_executable",
  ],
  [
    "authenticated_security_definer_function_executable",
    "0029_authenticated_security_definer_function_executable",
  ],
  ["autovacuum_disabled", "0030_autovacuum_disabled"],
  [
    "anon_dynamic_sql_function_executable",
    "0031_anon_dynamic_sql_function_executable",
  ],
  [
    "authenticated_dynamic_sql_function_executable",
    "0032_authenticated_dynamic_sql_function_executable",
  ],
]);

const WILDCARD_RE = /[*?%[\]{}]/;
const DB_SCHEMAS_SAFE_RE = /^[a-zA-Z0-9_,\s]+$/;

/**
 * Extracts canonical lint ID (e.g. `0029_authenticated_security_definer_function_executable`)
 * from a splinter finding's `remediation` URL or `name` field.
 *
 * @param {{ name?: string; remediation?: string }} finding
 * @returns {string}
 */
export function extractLintId(finding) {
  if (typeof finding?.remediation === "string") {
    const match = finding.remediation.match(/[?&]lint=(\d{4}_[a-z0-9_]+)/i);
    if (match) {
      return match[1];
    }
  }
  const name = typeof finding?.name === "string" ? finding.name.trim() : "";
  if (NAME_TO_LINT_ID.has(name)) {
    return NAME_TO_LINT_ID.get(name);
  }
  return name;
}

/**
 * Extracts the 4-digit lint code (e.g. `0029`, `0001`) from a splinter finding.
 *
 * @param {{ name?: string; remediation?: string }} finding
 * @returns {string}
 */
export function extractLintCode(finding) {
  const lintId = extractLintId(finding);
  const match = lintId.match(/^(\d{4})_/);
  return match ? match[1] : "";
}

/**
 * Determines whether a splinter finding is blocking under ADR-0015 severity rules.
 *
 * @param {{ name?: string; level?: string; remediation?: string }} finding
 * @returns {boolean}
 */
export function isBlockingFinding(finding) {
  const level = typeof finding?.level === "string" ? finding.level.trim().toUpperCase() : "";
  const code = extractLintCode(finding);

  if (level === "ERROR") {
    return true;
  }
  if (level === "WARN") {
    return BLOCKING_WARN_CODES.has(code);
  }
  if (level === "INFO") {
    if (IGNORED_INFO_CODES.has(code)) {
      return false;
    }
    return BLOCKING_INFO_CODES.has(code);
  }
  return false;
}

function isForbidden0028Entry(entry) {
  const cacheKey = typeof entry?.cache_key === "string" ? entry.cache_key : "";
  const lint = typeof entry?.lint === "string" ? entry.lint : "";
  return (
    cacheKey.startsWith("anon_security_definer_function_executable_") ||
    lint.startsWith("0028") ||
    lint === "anon_security_definer_function_executable"
  );
}

/**
 * Validates allowlist structure, wildcard prohibition, 0028 prohibition,
 * permanent 0029 scope, and duplicate cache_keys.
 *
 * @param {unknown} allowlist
 * @returns {string[]} List of validation errors (empty when valid)
 */
export function validateAllowlist(allowlist) {
  const errors = [];
  if (!allowlist || typeof allowlist !== "object" || Array.isArray(allowlist)) {
    return ["Allowlist must be a JSON object."];
  }

  const record = /** @type {Record<string, unknown>} */ (allowlist);
  if (!Array.isArray(record.temporary_wave2_baseline)) {
    errors.push("Allowlist must include array 'temporary_wave2_baseline'.");
  }
  if (!Array.isArray(record.permanent_authenticated_0029_exceptions)) {
    errors.push(
      "Allowlist must include array 'permanent_authenticated_0029_exceptions'.",
    );
  }
  if (errors.length > 0) {
    return errors;
  }

  const seenKeys = new Set();
  const sections = [
    {
      name: "temporary_wave2_baseline",
      entries: /** @type {unknown[]} */ (record.temporary_wave2_baseline),
      require0029: false,
    },
    {
      name: "permanent_authenticated_0029_exceptions",
      entries: /** @type {unknown[]} */ (
        record.permanent_authenticated_0029_exceptions
      ),
      require0029: true,
    },
  ];

  for (const section of sections) {
    for (let i = 0; i < section.entries.length; i += 1) {
      const entry = section.entries[i];
      const prefix = `${section.name}[${i}]`;
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        errors.push(`${prefix} must be an object with cache_key and reason.`);
        continue;
      }

      const item = /** @type {Record<string, unknown>} */ (entry);
      const cacheKey = item.cache_key;
      const reason = item.reason;

      if (typeof cacheKey !== "string" || cacheKey.trim().length === 0) {
        errors.push(`${prefix}.cache_key must be a non-empty string.`);
        continue;
      }
      if (WILDCARD_RE.test(cacheKey)) {
        errors.push(
          `${prefix}.cache_key contains forbidden wildcard/pattern characters: '${cacheKey}'. Exact cache_key strings only.`,
        );
      }
      if (isForbidden0028Entry(item)) {
        errors.push(
          `${prefix} attempts to allowlist 0028 (anon_security_definer_function_executable), which is unconditionally forbidden: '${cacheKey}'.`,
        );
      }
      if (
        section.require0029 &&
        !cacheKey.startsWith(
          "authenticated_security_definer_function_executable_",
        )
      ) {
        errors.push(
          `${prefix} in permanent_authenticated_0029_exceptions must be a 0029 authenticated_security_definer_function_executable cache_key: '${cacheKey}'.`,
        );
      }
      if (typeof reason !== "string" || reason.trim().length === 0) {
        errors.push(`${prefix}.reason must be a non-empty string.`);
      }
      if (seenKeys.has(cacheKey)) {
        errors.push(`${prefix}.cache_key is duplicated: '${cacheKey}'.`);
      }
      seenKeys.add(cacheKey);
    }
  }

  return errors;
}

/**
 * Evaluates splinter findings against severity rules and the exact-match allowlist,
 * also failing on any stale entries in `temporary_wave2_baseline`.
 *
 * @param {Array<{ name?: string; level?: string; remediation?: string; cache_key?: string; detail?: string }>} findings
 * @param {{ temporary_wave2_baseline: Array<{ cache_key: string; reason: string }>; permanent_authenticated_0029_exceptions: Array<{ cache_key: string; reason: string }> }} allowlist
 */
export function evaluateSplinterFindings(findings, allowlist) {
  const allowlistErrors = validateAllowlist(allowlist);
  if (allowlistErrors.length > 0) {
    return {
      ok: false,
      allowlistErrors,
      blocking: [],
      allowlisted: [],
      ignored: [],
      staleTemporary: [],
    };
  }

  const temporaryKeys = new Set(
    allowlist.temporary_wave2_baseline.map((entry) => entry.cache_key),
  );
  const permanentKeys = new Set(
    allowlist.permanent_authenticated_0029_exceptions.map(
      (entry) => entry.cache_key,
    ),
  );

  const triggeredCacheKeys = new Set();
  const blocking = [];
  const allowlisted = [];
  const ignored = [];

  for (const finding of findings) {
    const cacheKey =
      typeof finding?.cache_key === "string" ? finding.cache_key : "";
    if (cacheKey.length > 0) {
      triggeredCacheKeys.add(cacheKey);
    }

    if (!isBlockingFinding(finding)) {
      ignored.push(finding);
      continue;
    }

    const code = extractLintCode(finding);
    if (FORBIDDEN_ALLOWLIST_CODES.has(code)) {
      blocking.push(finding);
      continue;
    }

    if (temporaryKeys.has(cacheKey) || permanentKeys.has(cacheKey)) {
      allowlisted.push(finding);
      continue;
    }

    blocking.push(finding);
  }

  const staleTemporary = allowlist.temporary_wave2_baseline.filter(
    (entry) => !triggeredCacheKeys.has(entry.cache_key),
  );

  const ok = blocking.length === 0 && staleTemporary.length === 0;
  return {
    ok,
    allowlistErrors: [],
    blocking,
    allowlisted,
    ignored,
    staleTemporary,
  };
}

/**
 * Parses RFC-4180 CSV output from `psql --csv` into an array of row objects.
 *
 * @param {string} csvText
 * @returns {Array<Record<string, string>>}
 */
export function parseCsvRows(csvText) {
  const trimmed = csvText.replace(/^\uFEFF/, "").trim();
  if (trimmed.length === 0) {
    return [];
  }

  const rows = [];
  let currentRow = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField);
      currentField = "";
    } else if (ch === "\r" && next === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
      i += 1;
    } else if (ch === "\n") {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField);
  rows.push(currentRow);

  if (rows.length <= 1) {
    return [];
  }

  const headers = rows[0];
  const objects = [];
  for (let r = 1; r < rows.length; r += 1) {
    const values = rows[r];
    if (values.length === 1 && values[0] === "") {
      continue;
    }
    /** @type {Record<string, string>} */
    const obj = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = values[c] ?? "";
    }
    objects.push(obj);
  }
  return objects;
}

/**
 * Builds the transactional SQL input setting `pgrst.db_schemas` before executing splinter.sql.
 *
 * @param {string} splinterSql
 * @param {string} [dbSchemas="public"]
 * @returns {string}
 */
export function buildSplinterSqlInput(splinterSql, dbSchemas = "public") {
  if (!DB_SCHEMAS_SAFE_RE.test(dbSchemas)) {
    throw new Error(`Invalid dbSchemas value: '${dbSchemas}'.`);
  }
  const trimmedSql = splinterSql.trimEnd();
  const terminatedSql = trimmedSql.endsWith(";")
    ? trimmedSql
    : `${trimmedSql};`;
  return `BEGIN;\nSET pgrst.db_schemas = '${dbSchemas}';\n${terminatedSql}\nCOMMIT;\n`;
}

/**
 * Executes upstream splinter.sql via `psql` and evaluates findings against the allowlist.
 *
 * @param {{ dbUrl?: string; sqlPath?: string; allowlistPath?: string; dbSchemas?: string }} [options]
 */
function runSplinterCheck(options = {}) {
  const dbUrl = options.dbUrl ?? process.env.SUPABASE_DB_URL ?? "";
  const sqlPath = options.sqlPath ?? DEFAULT_SQL_PATH;
  const allowlistPath = options.allowlistPath ?? DEFAULT_ALLOWLIST_PATH;
  const dbSchemas = options.dbSchemas ?? "public";

  if (!dbUrl) {
    throw new Error(
      "Database URL is required via --db-url=<url> or SUPABASE_DB_URL.",
    );
  }

  const splinterSql = fs.readFileSync(sqlPath, "utf8");
  const allowlist = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));

  if (typeof allowlist.splinterSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(allowlist.splinterSha256)) {
    throw new Error(
      "splinter-allowlist.json must specify a valid 64-char hex splinterSha256 pin.",
    );
  }
  const normalizedSql = splinterSql.replace(/\r\n/g, "\n");
  const actualHash = crypto
    .createHash("sha256")
    .update(normalizedSql, "utf8")
    .digest("hex");
  if (actualHash !== allowlist.splinterSha256.toLowerCase()) {
    throw new Error(
      `splinter.sql SHA-256 mismatch: expected ${allowlist.splinterSha256}, got ${actualHash}.`,
    );
  }

  const sqlInput = buildSplinterSqlInput(splinterSql, dbSchemas);
  const csvOutput = execFileSync(
    "psql",
    [dbUrl, "-X", "-q", "-v", "ON_ERROR_STOP=1", "--csv"],
    {
      input: sqlInput,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  const findings = parseCsvRows(csvOutput);
  return {
    findings,
    ...evaluateSplinterFindings(findings, allowlist),
  };
}

function parseCliArgs(argv) {
  const opts = {
    dbUrl: undefined,
    sqlPath: undefined,
    allowlistPath: undefined,
    dbSchemas: "public",
    json: false,
  };
  for (const arg of argv) {
    if (arg.startsWith("--db-url=")) {
      opts.dbUrl = arg.slice("--db-url=".length);
    } else if (arg.startsWith("--sql=")) {
      opts.sqlPath = arg.slice("--sql=".length);
    } else if (arg.startsWith("--allowlist=")) {
      opts.allowlistPath = arg.slice("--allowlist=".length);
    } else if (arg.startsWith("--db-schemas=")) {
      opts.dbSchemas = arg.slice("--db-schemas=".length);
    } else if (arg === "--json") {
      opts.json = true;
    }
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cliOpts = parseCliArgs(process.argv.slice(2));
  try {
    const result = runSplinterCheck(cliOpts);
    if (cliOpts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(
        `Splinter check summary: ${result.findings.length} total, ${result.blocking.length} blocking, ${result.allowlisted.length} allowlisted, ${result.ignored.length} ignored, ${result.staleTemporary.length} stale temporary.`,
      );
      if (result.allowlistErrors.length > 0) {
        console.error("Allowlist validation errors:");
        for (const err of result.allowlistErrors) {
          console.error(`  - ${err}`);
        }
      }
      if (result.blocking.length > 0) {
        console.error("Blocking Splinter findings:");
        for (const item of result.blocking) {
          console.error(
            `  - [${item.level}] ${extractLintId(item)} | cache_key=${item.cache_key} | ${item.detail}`,
          );
        }
      }
      if (result.staleTemporary.length > 0) {
        console.error(
          "Stale temporary_wave2_baseline entries (no longer triggered; remove from splinter-allowlist.json):",
        );
        for (const entry of result.staleTemporary) {
          console.error(`  - ${entry.cache_key}`);
        }
      }
    }
    process.exit(result.ok ? 0 : 1);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
