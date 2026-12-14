#!/usr/bin/env node
/**
 * verifications/tier1/db/check-migrations.mjs
 *
 * Zero-dependency deterministic offline PostgreSQL 17 migration auditor for
 * LedgerSplit (`supabase/migrations/*.sql`).
 *
 * Exports:
 *   - auditMigrationSql(filename, sql, options)
 *   - runMigrationAudit(dirPath, options)
 *
 * CLI usage:
 *   node verifications/tier1/db/check-migrations.mjs [--dir=supabase/migrations] [--file=path.sql] [--json] [--strict] [--changed-only] [--fail-on-violation]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SUPPRESSION_DIRECTIVE_RE = /\b(squawk-ignore|atlas:nolint)\b/gi;
const CREATE_TABLE_RE =
  /\bCREATE\s+(?:(?:UNLOGGED|TEMP|TEMPORARY)\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
const CREATE_INDEX_RE =
  /\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?\s+)?ON\s+(?:ONLY\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
const ALTER_ADD_NOT_NULL_RE =
  /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+ADD\s+(?!CONSTRAINT\b)(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([^;]+)/gi;
const DROP_TABLE_RE =
  /\bDROP\s+TABLE\s+(IF\s+EXISTS\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
const DROP_COLUMN_RE =
  /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+DROP\s+(?!CONSTRAINT\b|POLICY\b|DEFAULT\b|RULE\b|TRIGGER\b)(?:COLUMN\s+)?(IF\s+EXISTS\s+)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
const TRUNCATE_RE = /(?<!\b(?:BEFORE|AFTER|OR)\s+)\bTRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?(?!ON\b|EXECUTE\b)(?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
const ENABLE_RLS_RE =
  /(?:^|;)\s*ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/gi;
const CREATE_FUNCTION_RE =
  /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s*\(/gi;
const REVOKE_FUNCTION_RE =
  /\bREVOKE\s+(?:EXECUTE|ALL(?:\s+PRIVILEGES)?)\s+ON\s+FUNCTION\s+([^;]+?)\s+FROM\s+([^;]+)/gi;
const TRIGGER_DEPTH_GT_ZERO_RE = /\bpg_trigger_depth\s*\(\s*\)\s*>\s*0\b/gi;
const REQUIRED_REVOKE_GRANTEES = ["public", "anon", "authenticated"];

const DOLLAR_QUOTE_TAG_RE = /^\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/;

/**
 * Strips SQL comments (line `--` and nested `/* /* ... *\/ *\/` block comments)
 * and masks single-quoted (`'...'`) and PostgreSQL dollar-quoted (`$$...$$`,
 * `$tag$...$tag$`) string literal contents with spaces while preserving
 * newlines and exact character offsets.
 *
 * @param {string} sql
 * @returns {string}
 */
function stripSqlComments(sql) {
  let out = "";
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Single-quoted string literal (mask contents with spaces, preserve newlines)
    if (ch === "'") {
      out += "'";
      i += 1;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += "  ";
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          out += "'";
          i += 1;
          break;
        }
        out += sql[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }

    // PostgreSQL dollar-quoted string literal ($$...$$ or $tag$...$tag$)
    if (ch === "$") {
      const tagMatch = DOLLAR_QUOTE_TAG_RE.exec(sql.slice(i));
      if (tagMatch) {
        const tag = tagMatch[0];
        out += tag;
        i += tag.length;
        while (i < len) {
          if (sql.startsWith(tag, i)) {
            out += tag;
            i += tag.length;
            break;
          }
          out += sql[i] === "\n" ? "\n" : " ";
          i += 1;
        }
        continue;
      }
    }

    // Line comment -- ...
    if (ch === "-" && next === "-") {
      while (i < len && sql[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }

    // Nested block comment /* /* ... */ */
    if (ch === "/" && next === "*") {
      let depth = 1;
      out += "  ";
      i += 2;
      while (i < len && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth += 1;
          out += "  ";
          i += 2;
          continue;
        }
        if (sql[i] === "*" && sql[i + 1] === "/") {
          depth -= 1;
          out += "  ";
          i += 2;
          continue;
        }
        out += sql[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Computes 1-based line number for a character offset in text.
 * @param {string} text
 * @param {number} index
 * @returns {number}
 */
function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

/**
 * Normalizes schema + table identifier to lowercase "schema.table".
 * @param {string | undefined} schema
 * @param {string | undefined} table
 * @returns {string}
 */
function normalizeTableKey(schema, table) {
  if (!table) return "";
  const s = (schema || "public").toLowerCase();
  return `${s}.${table.toLowerCase()}`;
}

/**
 * Splits a SQL clause by top-level commas (ignoring commas inside parentheses).
 * @param {string} text
 * @returns {string[]}
 */
function splitTopLevelCommas(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")") depth = Math.max(0, depth - 1);
    else if (text[i] === "," && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (start < text.length) {
    parts.push(text.slice(start));
  }
  return parts;
}

/**
 * Collects revoked grantees per normalized "schema.function" key from comment-stripped SQL.
 * @param {string} strippedSql
 * @returns {Map<string, Set<string>>}
 */
function collectRevokedFunctionGrantees(strippedSql) {
  const revokedByFn = new Map();
  REVOKE_FUNCTION_RE.lastIndex = 0;
  let match;
  while ((match = REVOKE_FUNCTION_RE.exec(strippedSql)) !== null) {
    const targetsRaw = match[1];
    const granteesRaw = match[2].replace(/\s+(?:CASCADE|RESTRICT)\s*$/i, "");

    const grantees = granteesRaw
      .split(",")
      .map((g) =>
        g
          .trim()
          .replace(/^(?:GROUP|ROLE)\s+/i, "")
          .replace(/^"|"$/g, "")
          .toLowerCase(),
      )
      .filter(Boolean);

    if (grantees.length === 0) continue;

    for (const target of splitTopLevelCommas(targetsRaw)) {
      const fnMatch = target.match(
        /^\s*(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/,
      );
      if (!fnMatch) continue;
      const fnKey = normalizeTableKey(fnMatch[1], fnMatch[2]);
      if (!fnKey) continue;
      let set = revokedByFn.get(fnKey);
      if (!set) {
        set = new Set();
        revokedByFn.set(fnKey, set);
      }
      for (const grantee of grantees) {
        set.add(grantee);
      }
    }
  }
  return revokedByFn;
}

/**
 * Audits a single PostgreSQL 17 migration SQL file.
 *
 * @param {string} filename
 * @param {string} sql
 * @param {{ strict?: boolean }} [options]
 * @returns {{ file: string, findings: Array<{ file: string, line: number, rule: string, severity: "error" | "warn", message: string }>, errors: number, warnings: number }}
 */
export function auditMigrationSql(filename, sql, options = {}) {
  const strict = Boolean(options.strict);
  const advisorySeverity = strict ? "error" : "warn";
  const findings = [];
  const raw = typeof sql === "string" ? sql : "";

  // 1. Reject inline suppression directives (always error)
  SUPPRESSION_DIRECTIVE_RE.lastIndex = 0;
  let suppressionMatch;
  while ((suppressionMatch = SUPPRESSION_DIRECTIVE_RE.exec(raw)) !== null) {
    findings.push({
      file: filename,
      line: lineNumberAt(raw, suppressionMatch.index),
      rule: "no-inline-suppression",
      severity: "error",
      message: `Inline migration suppression directive "${suppressionMatch[1]}" is forbidden without explicit DBA review.`,
    });
  }

  const stripped = stripSqlComments(raw);
  if (!stripped.trim()) {
    findings.push({
      file: filename,
      line: 1,
      rule: "non-empty-migration",
      severity: "error",
      message: "Migration SQL file contains no executable SQL statements.",
    });
    return {
      file: filename,
      findings,
      errors: findings.filter((f) => f.severity === "error").length,
      warnings: findings.filter((f) => f.severity === "warn").length,
    };
  }

  // Collect tables created in this migration file
  const createdTables = new Map();
  CREATE_TABLE_RE.lastIndex = 0;
  let createTableMatch;
  while ((createTableMatch = CREATE_TABLE_RE.exec(stripped)) !== null) {
    const schema = (createTableMatch[1] || "public").toLowerCase();
    const table = createTableMatch[2].toLowerCase();
    const key = normalizeTableKey(schema, table);
    if (key && !createdTables.has(key)) {
      createdTables.set(key, {
        schema,
        table,
        line: lineNumberAt(stripped, createTableMatch.index),
      });
    }
  }

  // Collect tables with RLS enabled in this migration file
  const rlsEnabledTables = new Set();
  ENABLE_RLS_RE.lastIndex = 0;
  let rlsMatch;
  while ((rlsMatch = ENABLE_RLS_RE.exec(stripped)) !== null) {
    const key = normalizeTableKey(rlsMatch[1], rlsMatch[2]);
    if (key) {
      rlsEnabledTables.add(key);
    }
  }

  // 2. Non-concurrent CREATE INDEX on existing tables (tables not created in this same migration)
  CREATE_INDEX_RE.lastIndex = 0;
  let indexMatch;
  while ((indexMatch = CREATE_INDEX_RE.exec(stripped)) !== null) {
    const hasConcurrently = Boolean(indexMatch[1]);
    const targetKey = normalizeTableKey(indexMatch[2], indexMatch[3]);
    if (!hasConcurrently && !createdTables.has(targetKey)) {
      findings.push({
        file: filename,
        line: lineNumberAt(stripped, indexMatch.index),
        rule: "require-concurrent-index",
        severity: advisorySeverity,
        message: `CREATE INDEX on existing table "${targetKey}" without CONCURRENTLY acquires a write-blocking SHARE lock.`,
      });
    }
  }

  // 3. ALTER TABLE ... ADD COLUMN ... NOT NULL without DEFAULT (check each comma-separated ADD clause independently)
  ALTER_ADD_NOT_NULL_RE.lastIndex = 0;
  let addColMatch;
  while ((addColMatch = ALTER_ADD_NOT_NULL_RE.exec(stripped)) !== null) {
    const tableName = addColMatch[1];
    const fullClause = addColMatch[2];
    const subClauses = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < fullClause.length; i += 1) {
      if (fullClause[i] === "(") depth += 1;
      else if (fullClause[i] === ")") depth = Math.max(0, depth - 1);
      else if (fullClause[i] === "," && depth === 0) {
        subClauses.push(fullClause.slice(start, i));
        start = i + 1;
      }
    }
    if (start < fullClause.length) subClauses.push(fullClause.slice(start));

    for (const clause of subClauses) {
      if (/\bNOT\s+NULL\b/i.test(clause) && !/\bDEFAULT\b/i.test(clause)) {
        findings.push({
          file: filename,
          line: lineNumberAt(stripped, addColMatch.index),
          rule: "adding-not-null-without-default",
          severity: advisorySeverity,
          message: `ALTER TABLE "${tableName}" adds a NOT NULL column without a DEFAULT value, risking lock/data failures on existing rows.`,
        });
      }
    }
  }

  // 4. Destructive DROP TABLE / DROP COLUMN / TRUNCATE
  DROP_TABLE_RE.lastIndex = 0;
  let dropTableMatch;
  while ((dropTableMatch = DROP_TABLE_RE.exec(stripped)) !== null) {
    const hasIfExists = Boolean(dropTableMatch[1]);
    const tableName = dropTableMatch[3];
    if (!hasIfExists) {
      findings.push({
        file: filename,
        line: lineNumberAt(stripped, dropTableMatch.index),
        rule: "unguarded-drop-table",
        severity: "error",
        message: `Unguarded DROP TABLE "${tableName}" without IF EXISTS is forbidden.`,
      });
    } else if (!/^drop_/i.test(tableName)) {
      findings.push({
        file: filename,
        line: lineNumberAt(stripped, dropTableMatch.index),
        rule: "ban-drop-table-without-prefix",
        severity: advisorySeverity,
        message: `DROP TABLE "${tableName}" lacks the contract-phase "drop_" prefix required by Atlas destructive policy.`,
      });
    }
  }

  // Inspect full ALTER TABLE statements so multi-action statements like
  // `ALTER TABLE foo DROP COLUMN a, DROP COLUMN b;` catch every dropped column.
  const alterTableStmtRe =
    /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\b([^;]*)/gi;
  const perDropColRe =
    /\bDROP\s+(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
  let alterMatch;
  while ((alterMatch = alterTableStmtRe.exec(stripped)) !== null) {
    const tableName = alterMatch[1];
    const alterBody = alterMatch[2];
    const bodyOffset = alterMatch.index + alterMatch[0].length - alterBody.length;
    perDropColRe.lastIndex = 0;
    let colMatch;
    while ((colMatch = perDropColRe.exec(alterBody)) !== null) {
      const colName = colMatch[1];
      // Skip DROP CONSTRAINT / DROP DEFAULT / DROP NOT NULL / DROP IDENTITY / DROP EXPRESSION
      if (/^(?:CONSTRAINT|DEFAULT|NOT|IDENTITY|EXPRESSION|STORAGE)$/i.test(colName)) {
        continue;
      }
      if (!/^drop_/i.test(colName)) {
        findings.push({
          file: filename,
          line: lineNumberAt(stripped, bodyOffset + colMatch.index),
          rule: "ban-drop-column-without-prefix",
          severity: advisorySeverity,
          message: `ALTER TABLE "${tableName}" DROP COLUMN "${colName}" lacks the contract-phase "drop_" prefix.`,
        });
      }
    }
  }

  TRUNCATE_RE.lastIndex = 0;
  let truncMatch;
  while ((truncMatch = TRUNCATE_RE.exec(stripped)) !== null) {
    findings.push({
      file: filename,
      line: lineNumberAt(stripped, truncMatch.index),
      rule: "ban-truncate-in-migration",
      severity: "error",
      message: `Destructive TRUNCATE on "${truncMatch[1]}" is forbidden inside schema migrations.`,
    });
  }

  // 5. Missing RLS enablement on newly created public tables
  for (const [key, info] of createdTables.entries()) {
    if (info.schema === "public" && !rlsEnabledTables.has(key)) {
      findings.push({
        file: filename,
        line: info.line,
        rule: "require-rls-on-new-table",
        severity: advisorySeverity,
        message: `New table "${key}" does not enable Row Level Security (ALTER TABLE ... ENABLE ROW LEVEL SECURITY) in the same migration.`,
      });
    }
  }

  // 6. SECURITY DEFINER function hardening (SET search_path = '' + REVOKE EXECUTE FROM PUBLIC, anon, authenticated)
  const revokedByFn = collectRevokedFunctionGrantees(stripped);
  CREATE_FUNCTION_RE.lastIndex = 0;
  let fnMatch;
  while ((fnMatch = CREATE_FUNCTION_RE.exec(stripped)) !== null) {
    const fnKey = normalizeTableKey(fnMatch[1], fnMatch[2]);
    const fnLine = lineNumberAt(stripped, fnMatch.index);
    const semiIdx = stripped.indexOf(";", fnMatch.index);
    const fnStmt =
      semiIdx === -1
        ? stripped.slice(fnMatch.index)
        : stripped.slice(fnMatch.index, semiIdx);

    if (!/\bSECURITY\s+DEFINER\b/i.test(fnStmt)) {
      continue;
    }

    const hasEmptySearchPath = /\bSET\s+search_path\s*(?:=|TO)\s*(?:''|"")(?=\s|$|;|,|\$)/i.test(
      fnStmt,
    );
    if (!hasEmptySearchPath) {
      const hasAnySearchPath = /\bSET\s+search_path\b/i.test(fnStmt);
      findings.push({
        file: filename,
        line: fnLine,
        rule: "security-definer-search-path",
        severity: advisorySeverity,
        message: hasAnySearchPath
          ? `SECURITY DEFINER function "${fnKey}" must set "SET search_path = ''" (empty search_path) instead of a non-empty search_path.`
          : `SECURITY DEFINER function "${fnKey}" is missing "SET search_path = ''".`,
      });
    }

    const revoked = revokedByFn.get(fnKey) || new Set();
    const missingGrantees = REQUIRED_REVOKE_GRANTEES.filter(
      (grantee) => !revoked.has(grantee),
    );
    if (missingGrantees.length > 0) {
      findings.push({
        file: filename,
        line: fnLine,
        rule: "security-definer-revoke-execute",
        severity: advisorySeverity,
        message: `SECURITY DEFINER function "${fnKey}" is missing REVOKE EXECUTE ON FUNCTION ... FROM ${missingGrantees.join(", ")} (required grantees: PUBLIC, anon, authenticated).`,
      });
    }
  }

  // 7. pg_trigger_depth() > 0 inside triggers is always true (top-level trigger depth is 1; use > 1 for nested/cascade detection)
  // Note: strip only SQL comments (not $$...$$ function bodies) so trigger bodies are inspected.
  const commentFreeSql = sql
    .replace(/--[^\n]*/g, (m) => " ".repeat(m.length))
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  TRIGGER_DEPTH_GT_ZERO_RE.lastIndex = 0;
  let triggerDepthMatch;
  while ((triggerDepthMatch = TRIGGER_DEPTH_GT_ZERO_RE.exec(commentFreeSql)) !== null) {
    findings.push({
      file: filename,
      line: lineNumberAt(commentFreeSql, triggerDepthMatch.index),
      rule: "trigger-depth-always-true",
      severity: advisorySeverity,
      message: `pg_trigger_depth() > 0 is always true inside any trigger (top-level depth is 1); use pg_trigger_depth() > 1 to detect nested/cascading triggers.`,
    });
  }

  return {
    file: filename,
    findings,
    errors: findings.filter((f) => f.severity === "error").length,
    warnings: findings.filter((f) => f.severity === "warn").length,
  };
}

/**
 * Returns changed and untracked SQL migration basenames relative to git HEAD (and optional baseRef).
 * @param {string} dirPath
 * @param {string | null} [baseRef]
 * @returns {Set<string> | null}
 */
function getChangedMigrationFiles(dirPath, baseRef = null) {
  try {
    const relDir = path.relative(process.cwd(), dirPath).replace(/\\/g, "/");
    if (relDir.startsWith("..") || path.isAbsolute(relDir)) {
      return null;
    }
    const files = new Set();

    if (baseRef) {
      const baseDiffOutput = execFileSync(
        "git",
        ["diff", "--name-only", "--diff-filter=AM", `${baseRef}...HEAD`, "--", relDir],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      );
      for (const line of baseDiffOutput.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.endsWith(".sql")) {
          files.add(path.basename(trimmed));
        }
      }
    }

    const diffOutput = execFileSync(
      "git",
      ["diff", "--name-only", "--diff-filter=AM", "HEAD", "--", relDir],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    for (const line of diffOutput.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.endsWith(".sql")) {
        files.add(path.basename(trimmed));
      }
    }

    const untrackedOutput = execFileSync(
      "git",
      ["ls-files", "--others", "--exclude-standard", "--", relDir],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    for (const line of untrackedOutput.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.endsWith(".sql")) {
        files.add(path.basename(trimmed));
      }
    }

    return files;
  } catch {
    return null;
  }
}

/**
 * Audits all `.sql` migration files in a directory.
 *
 * @param {string} dirPath
 * @param {{ strict?: boolean, changedOnly?: boolean, baseRef?: string | null }} [options]
 */
export function runMigrationAudit(dirPath, options = {}) {
  const resolvedDir = path.resolve(dirPath);
  const findings = [];
  const auditedFiles = [];

  if (!fs.existsSync(resolvedDir)) {
    return {
      ok: true,
      directory: resolvedDir,
      filesChecked: 0,
      errors: 0,
      warnings: 0,
      findings: [],
    };
  }

  const sqlFiles = fs
    .readdirSync(resolvedDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name);

  // Check chronological ordering (numeric/timestamp prefix monotonicity)
  const sorted = [...sqlFiles].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const seenPrefixes = new Map();
  for (const name of sorted) {
    const prefixMatch = name.match(/^(\d+)[_-]/);
    if (!prefixMatch) {
      findings.push({
        file: name,
        line: 1,
        rule: "chronological-ordering",
        severity: options.strict ? "error" : "warn",
        message: `Migration filename "${name}" does not start with a sortable numeric/timestamp prefix.`,
      });
    } else {
      const prefix = prefixMatch[1];
      if (seenPrefixes.has(prefix)) {
        findings.push({
          file: name,
          line: 1,
          rule: "chronological-ordering",
          severity: "error",
          message: `Duplicate migration timestamp prefix "${prefix}" collides with "${seenPrefixes.get(prefix)}".`,
        });
      } else {
        seenPrefixes.set(prefix, name);
      }
    }
  }

  const changedSet = getChangedMigrationFiles(resolvedDir, options.baseRef || null);

  for (const name of sorted) {
    if (options.changedOnly && changedSet && !changedSet.has(name)) {
      continue;
    }
    const fullPath = path.join(resolvedDir, name);
    const sql = fs.readFileSync(fullPath, "utf8");
    const isStrictFile = Boolean(options.strict || (changedSet && changedSet.has(name)));
    const result = auditMigrationSql(name, sql, { strict: isStrictFile });
    auditedFiles.push(name);
    findings.push(...result.findings);
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warn").length;

  return {
    ok: errors === 0,
    directory: resolvedDir,
    filesChecked: auditedFiles.length,
    errors,
    warnings,
    findings,
  };
}

function parseCliArgs(argv) {
  const args = {
    dir: path.join(process.cwd(), "supabase", "migrations"),
    file: null,
    baseRef: null,
    json: false,
    strict: false,
    changedOnly: false,
    failOnViolation: false,
  };

  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--strict") args.strict = true;
    else if (arg === "--changed-only") args.changedOnly = true;
    else if (arg === "--fail-on-violation") args.failOnViolation = true;
    else if (arg.startsWith("--dir=")) args.dir = arg.slice("--dir=".length);
    else if (arg.startsWith("--file=")) args.file = arg.slice("--file=".length);
    else if (arg.startsWith("--base=")) args.baseRef = arg.slice("--base=".length);
  }

  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  let report;

  if (args.file) {
    const resolvedFile = path.resolve(args.file);
    const sql = fs.readFileSync(resolvedFile, "utf8");
    const single = auditMigrationSql(path.basename(resolvedFile), sql, {
      strict: args.strict,
    });
    report = {
      ok: single.errors === 0,
      file: resolvedFile,
      filesChecked: 1,
      errors: single.errors,
      warnings: single.warnings,
      findings: single.findings,
    };
  } else {
    report = runMigrationAudit(args.dir, {
      strict: args.strict,
      changedOnly: args.changedOnly,
      baseRef: args.baseRef,
    });
  }

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[tier1:db] Audited ${report.filesChecked} migration file(s): ${report.errors} error(s), ${report.warnings} warning(s).`,
    );
    for (const f of report.findings) {
      const level = f.severity.toUpperCase();
      console.log(`  [${level}] ${f.file}:${f.line} (${f.rule}) ${f.message}`);
    }
  }

  const shouldFail =
    report.errors > 0 || (args.failOnViolation && report.findings.length > 0);
  process.exit(shouldFail ? 1 : 0);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
