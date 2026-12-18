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
const DROP_SCHEMA_CASCADE_RE =
  /\bDROP\s+SCHEMA\s+(?:IF\s+EXISTS\s+)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+CASCADE\b/gi;
const TRUNCATE_RE =
  /(?<!\b(?:BEFORE|AFTER|OR)\s+)\bTRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?(?!ON\b|EXECUTE\b)(?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
const ENABLE_RLS_RE =
  /(?:^|;)\s*ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/gi;
const DISABLE_RLS_RE =
  /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"?([a-zA-Z_%][a-zA-Z0-9_%]*)"?)\s*\.\s*)?"?([a-zA-Z_%][a-zA-Z0-9_%]*)"?\s+DISABLE\s+ROW\s+LEVEL\s+SECURITY\b/gi;
const GRANT_ANON_RE = /\bGRANT\s+[^;]*?\bTO\s+[^;]*?\b(?:anon|public)\b/gi;
const DEFAULT_PRIV_ANON_RE =
  /\bALTER\s+DEFAULT\s+PRIVILEGES\b[^;]*?\bGRANT\b[^;]*?\bTO\s+[^;]*?\b(?:anon|public)\b/gi;
const CREATE_MATVIEW_RE =
  /\bCREATE\s+MATERIALIZED\s+VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
const CREATE_VIEW_RE =
  /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP\s+|TEMPORARY\s+)?VIEW\s+(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?([^;]*)/gi;
const CREATE_FUNCTION_RE =
  /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s*\(/gi;
const ALTER_FUNCTION_RE =
  /\bALTER\s+FUNCTION\s+(?:(?:"?([a-zA-Z_][a-zA-Z0-9_]*)"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s*\([^;]*;/gi;
const REVOKE_FUNCTION_RE =
  /\bREVOKE\s+(?:EXECUTE|ALL(?:\s+PRIVILEGES)?)\s+ON\s+FUNCTION\s+([^;]+?)\s+FROM\s+([^;]+)/gi;
const TRIGGER_DEPTH_BAD_RE =
  /\bpg_trigger_depth\s*\(\s*\)\s*(?:>\s*0|<\s*(?:[2-9]|\d{2,})|<=\s*(?:[1-9]\d*))\b/gi;
const REQUIRED_REVOKE_GRANTEES = ["public", "anon", "authenticated"];

const DOLLAR_QUOTE_TAG_RE = /^\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$/;

function isEscapeStringPrefix(sql, quoteIdx) {
  if (quoteIdx <= 0) return false;
  const prev = sql[quoteIdx - 1];
  if (prev !== "E" && prev !== "e") return false;
  if (quoteIdx === 1) return true;
  return !/[a-zA-Z0-9_$]/.test(sql[quoteIdx - 2]);
}

function isDynamicExecuteContext(outSoFar, fullSql) {
  if (/(?:\bEXECUTE\s+|\bEXECUTE\s+format\s*\(\s*)$/i.test(outSoFar))
    return true;
  // If the migration contains dynamic EXECUTE, preserve PL/pgSQL variable-assigned SQL strings too
  if (/\bEXECUTE\b/i.test(fullSql) && /:=\s*$/.test(outSoFar)) return true;
  return false;
}

function stripSqlComments(sql) {
  let out = "";
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (ch === "'") {
      const isEscapeStr = isEscapeStringPrefix(sql, i);
      out += "'";
      i += 1;
      while (i < len) {
        if (isEscapeStr && sql[i] === "\\" && i + 1 < len) {
          out += sql[i + 1] === "\n" ? " \n" : "  ";
          i += 2;
          continue;
        }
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

    if (ch === "-" && next === "-") {
      while (i < len && sql[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }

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
 * Strips SQL comments (-- and nested /* ... * /) AND single-quoted string literals
 * while preserving dollar-quoted bodies (DO $$ ... $$, function bodies) and
 * dynamic SQL passed directly to PL/pgSQL `EXECUTE '...'` / `EXECUTE format('...')`.
 * Line breaks are preserved 1:1 so lineNumberAt() remains exact.
 */
function stripCommentsAndSingleQuotedStrings(sql) {
  let out = "";
  let i = 0;
  const len = sql.length;
  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "'") {
      const isEscapeStr = isEscapeStringPrefix(sql, i);
      const keepDynamicSql = isDynamicExecuteContext(out, sql);
      out += keepDynamicSql ? " " : "'";
      i += 1;
      while (i < len) {
        if (isEscapeStr && sql[i] === "\\" && i + 1 < len) {
          out += keepDynamicSql
            ? sql[i] + sql[i + 1]
            : sql[i + 1] === "\n"
              ? " \n"
              : "  ";
          i += 2;
          continue;
        }
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += keepDynamicSql ? "''" : "  ";
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          out += keepDynamicSql ? " " : "'";
          i += 1;
          break;
        }
        out += keepDynamicSql ? sql[i] : sql[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }
    if (ch === "-" && next === "-") {
      while (i < len && sql[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      let depth = 1;
      out += "  ";
      i += 2;
      while (i < len && depth > 0) {
        if (sql[i] === "/" && sql[i + 1] === "*") {
          depth += 1;
          out += "  ";
          i += 2;
        } else if (sql[i] === "*" && sql[i + 1] === "/") {
          depth -= 1;
          out += "  ";
          i += 2;
        } else {
          out += sql[i] === "\n" ? "\n" : " ";
          i += 1;
        }
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function extractDoBlockBodies(commentAndStringFreeSql) {
  const bodies = [];
  const doStartRe =
    /\bDO\s+(?:LANGUAGE\s+[a-zA-Z_][a-zA-Z0-9_]*\s+)?(\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$)/gi;
  let m;
  while ((m = doStartRe.exec(commentAndStringFreeSql)) !== null) {
    const tag = m[1];
    const bodyStart = m.index + m[0].length;
    const bodyEnd = commentAndStringFreeSql.indexOf(tag, bodyStart);
    if (bodyEnd !== -1) {
      bodies.push({
        body: commentAndStringFreeSql.slice(bodyStart, bodyEnd),
        offset: bodyStart,
      });
      doStartRe.lastIndex = bodyEnd + tag.length;
    }
  }
  return bodies;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

function normalizeTableKey(schema, table) {
  if (!table) return "";
  const s = (schema || "public").toLowerCase();
  return `${s}.${table.toLowerCase()}`;
}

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
  const commentFreeSql = stripCommentsAndSingleQuotedStrings(raw);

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

  // 1b. Ban DISABLE ROW LEVEL SECURITY (scan both top-level and dollar-quoted bodies)
  DISABLE_RLS_RE.lastIndex = 0;
  let disableRlsMatch;
  while ((disableRlsMatch = DISABLE_RLS_RE.exec(commentFreeSql)) !== null) {
    const key = normalizeTableKey(disableRlsMatch[1], disableRlsMatch[2]);
    findings.push({
      file: filename,
      line: lineNumberAt(commentFreeSql, disableRlsMatch.index),
      rule: "ban-disable-rls",
      severity: "error",
      message: `Disabling Row Level Security on "${key}" is unconditionally forbidden.`,
    });
  }

  // 1c. Ban GRANT ... TO anon and ALTER DEFAULT PRIVILEGES ... TO anon
  GRANT_ANON_RE.lastIndex = 0;
  let grantMatch;
  while ((grantMatch = GRANT_ANON_RE.exec(commentFreeSql)) !== null) {
    findings.push({
      file: filename,
      line: lineNumberAt(commentFreeSql, grantMatch.index),
      rule: "ban-grant-to-anon",
      severity: "error",
      message: `Granting database privileges to the "anon" role is forbidden.`,
    });
  }

  DEFAULT_PRIV_ANON_RE.lastIndex = 0;
  let defPrivMatch;
  while ((defPrivMatch = DEFAULT_PRIV_ANON_RE.exec(commentFreeSql)) !== null) {
    findings.push({
      file: filename,
      line: lineNumberAt(commentFreeSql, defPrivMatch.index),
      rule: "ban-grant-to-anon",
      severity: "error",
      message: `ALTER DEFAULT PRIVILEGES granting access to "anon" is forbidden.`,
    });
  }

  // 1d. Ban CREATE MATERIALIZED VIEW in public & CREATE VIEW without security_invoker = true
  CREATE_MATVIEW_RE.lastIndex = 0;
  let matViewMatch;
  while ((matViewMatch = CREATE_MATVIEW_RE.exec(commentFreeSql)) !== null) {
    const schema = (matViewMatch[1] || "public").toLowerCase();
    if (schema === "public") {
      findings.push({
        file: filename,
        line: lineNumberAt(commentFreeSql, matViewMatch.index),
        rule: "ban-materialized-view-in-public",
        severity: "error",
        message: `CREATE MATERIALIZED VIEW "public.${matViewMatch[2]}" bypasses RLS and is exposed to PostgREST.`,
      });
    }
  }

  CREATE_VIEW_RE.lastIndex = 0;
  let viewMatch;
  while ((viewMatch = CREATE_VIEW_RE.exec(commentFreeSql)) !== null) {
    const viewName = normalizeTableKey(viewMatch[1], viewMatch[2]);
    const rest = viewMatch[3] || "";
    if (!/\bsecurity_invoker\s*=\s*(?:true|on|1)\b/i.test(rest)) {
      findings.push({
        file: filename,
        line: lineNumberAt(commentFreeSql, viewMatch.index),
        rule: "require-security-invoker-view",
        severity: "error",
        message: `CREATE VIEW "${viewName}" must specify WITH (security_invoker = true) or be replaced with a normalized table.`,
      });
    }
  }

  // 2. Non-concurrent CREATE INDEX on existing tables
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

  // 3. ALTER TABLE ... ADD COLUMN ... NOT NULL without DEFAULT
  ALTER_ADD_NOT_NULL_RE.lastIndex = 0;
  let addColMatch;
  while ((addColMatch = ALTER_ADD_NOT_NULL_RE.exec(stripped)) !== null) {
    const tableName = addColMatch[1];
    const fullClause = addColMatch[2];
    const subClauses = splitTopLevelCommas(fullClause);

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

  // 4. Destructive DROP TABLE / DROP SCHEMA CASCADE / DROP COLUMN / TRUNCATE / RENAME-TO-DROP-IN-SAME-MIGRATION
  const renamedToDropTargets = new Set();
  const renameToDropRe =
    /\bRENAME\s+(?:(?:TABLE|COLUMN)\s+)?"?[a-zA-Z_][a-zA-Z0-9_]*"?\s+TO\s+"?(drop_[a-zA-Z0-9_]*)"?/gi;
  let rMatch;
  while ((rMatch = renameToDropRe.exec(stripped)) !== null) {
    renamedToDropTargets.add(rMatch[1].toLowerCase());
  }

  DROP_SCHEMA_CASCADE_RE.lastIndex = 0;
  let dropSchemaMatch;
  while (
    (dropSchemaMatch = DROP_SCHEMA_CASCADE_RE.exec(commentFreeSql)) !== null
  ) {
    findings.push({
      file: filename,
      line: lineNumberAt(commentFreeSql, dropSchemaMatch.index),
      rule: "ban-drop-schema-cascade",
      severity: "error",
      message: `DROP SCHEMA "${dropSchemaMatch[1]}" CASCADE is forbidden in migrations.`,
    });
  }

  DROP_TABLE_RE.lastIndex = 0;
  let dropTableMatch;
  while ((dropTableMatch = DROP_TABLE_RE.exec(commentFreeSql)) !== null) {
    const hasIfExists = Boolean(dropTableMatch[1]);
    const tableName = dropTableMatch[3];
    if (!hasIfExists) {
      findings.push({
        file: filename,
        line: lineNumberAt(commentFreeSql, dropTableMatch.index),
        rule: "unguarded-drop-table",
        severity: "error",
        message: `Unguarded DROP TABLE "${tableName}" without IF EXISTS is forbidden.`,
      });
    } else if (!/^drop_/i.test(tableName)) {
      findings.push({
        file: filename,
        line: lineNumberAt(commentFreeSql, dropTableMatch.index),
        rule: "ban-drop-table-without-prefix",
        severity: advisorySeverity,
        message: `DROP TABLE "${tableName}" lacks the contract-phase "drop_" prefix required by Atlas destructive policy.`,
      });
    } else if (renamedToDropTargets.has(tableName.toLowerCase())) {
      findings.push({
        file: filename,
        line: lineNumberAt(commentFreeSql, dropTableMatch.index),
        rule: "ban-same-migration-rename-drop",
        severity: "error",
        message: `Table "${tableName}" was renamed to "drop_*" and dropped in the same migration, bypassing the two-phase expand/contract rollout.`,
      });
    }
  }

  // Inspect full ALTER TABLE statements for DROP COLUMN, SET NOT NULL, and ALTER COLUMN TYPE
  const alterTableStmtRe =
    /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:(?:"?[a-zA-Z_][a-zA-Z0-9_]*"?)\s*\.\s*)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\b([^;]*)/gi;
  const perDropColRe =
    /\bDROP\s+(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
  const setNotNullRe =
    /\bALTER\s+(?:COLUMN\s+)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+SET\s+NOT\s+NULL\b/gi;
  const alterTypeRe =
    /\bALTER\s+(?:COLUMN\s+)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?\s+(?:SET\s+DATA\s+)?TYPE\b/gi;

  let alterMatch;
  while ((alterMatch = alterTableStmtRe.exec(stripped)) !== null) {
    const tableName = alterMatch[1];
    const alterBody = alterMatch[2];
    const bodyOffset =
      alterMatch.index + alterMatch[0].length - alterBody.length;

    perDropColRe.lastIndex = 0;
    let colMatch;
    while ((colMatch = perDropColRe.exec(alterBody)) !== null) {
      const colName = colMatch[1];
      if (
        /^(?:CONSTRAINT|DEFAULT|NOT|IDENTITY|EXPRESSION|STORAGE)$/i.test(
          colName,
        )
      ) {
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
      } else if (renamedToDropTargets.has(colName.toLowerCase())) {
        findings.push({
          file: filename,
          line: lineNumberAt(stripped, bodyOffset + colMatch.index),
          rule: "ban-same-migration-rename-drop",
          severity: "error",
          message: `Column "${colName}" on "${tableName}" was renamed to "drop_*" and dropped in the same migration.`,
        });
      }
    }

    setNotNullRe.lastIndex = 0;
    let snnMatch;
    while ((snnMatch = setNotNullRe.exec(alterBody)) !== null) {
      findings.push({
        file: filename,
        line: lineNumberAt(stripped, bodyOffset + snnMatch.index),
        rule: "alter-column-set-not-null",
        severity: advisorySeverity,
        message: `ALTER TABLE "${tableName}" ALTER COLUMN "${snnMatch[1]}" SET NOT NULL acquires an ACCESS EXCLUSIVE table scan lock; use a NOT VALID CHECK constraint first.`,
      });
    }

    alterTypeRe.lastIndex = 0;
    let atMatch;
    while ((atMatch = alterTypeRe.exec(alterBody)) !== null) {
      findings.push({
        file: filename,
        line: lineNumberAt(stripped, bodyOffset + atMatch.index),
        rule: "alter-column-type-rewrite",
        severity: advisorySeverity,
        message: `ALTER TABLE "${tableName}" ALTER COLUMN "${atMatch[1]}" TYPE may trigger a full table rewrite under ACCESS EXCLUSIVE lock.`,
      });
    }
  }

  // Scan TRUNCATE in both top-level and dollar-quoted DO/function bodies
  TRUNCATE_RE.lastIndex = 0;
  let truncMatch;
  while ((truncMatch = TRUNCATE_RE.exec(commentFreeSql)) !== null) {
    findings.push({
      file: filename,
      line: lineNumberAt(commentFreeSql, truncMatch.index),
      rule: "ban-truncate-in-migration",
      severity: "error",
      message: `Destructive TRUNCATE on "${truncMatch[1]}" is forbidden inside schema migrations.`,
    });
  }

  // 4b. Unbounded UPDATE / DELETE without WHERE at top-level AND inside DO $$ ... $$ blocks
  const UNBOUNDED_DML_START_RE =
    /^(?:WITH\b[\s\S]+\)\s*)?(?:UPDATE\s+[\s\S]+\bSET\b|DELETE\s+FROM\s+)/i;
  const topLevelStmts = stripped.split(";");
  let offsetAcc = 0;
  for (const stmt of topLevelStmts) {
    const trimmedStmt = stmt.trim();
    if (
      UNBOUNDED_DML_START_RE.test(trimmedStmt) &&
      !/\bWHERE\b/i.test(trimmedStmt)
    ) {
      findings.push({
        file: filename,
        line: lineNumberAt(stripped, offsetAcc),
        rule: "unbounded-dml-without-where",
        severity: "error",
        message: `Unbounded UPDATE/DELETE statement without a WHERE clause is forbidden in migrations.`,
      });
    }
    offsetAcc += stmt.length + 1;
  }

  for (const { body, offset } of extractDoBlockBodies(commentFreeSql)) {
    const innerStmts = body.split(";");
    let innerOffset = offset;
    for (const rawInner of innerStmts) {
      const normalizedInner = rawInner
        .replace(
          /^\s*(?:DECLARE\b[\s\S]*?\bBEGIN\b|BEGIN\b|LOOP\b|THEN\b|ELSE\b|EXECUTE\b)\s*/i,
          "",
        )
        .trim();
      if (
        UNBOUNDED_DML_START_RE.test(normalizedInner) &&
        !/\bWHERE\b/i.test(normalizedInner)
      ) {
        findings.push({
          file: filename,
          line: lineNumberAt(commentFreeSql, innerOffset),
          rule: "unbounded-dml-without-where",
          severity: "error",
          message: `Unbounded UPDATE/DELETE statement without a WHERE clause inside DO block is forbidden in migrations.`,
        });
      }
      innerOffset += rawInner.length + 1;
    }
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

  // 6. SECURITY DEFINER function hardening (CREATE FUNCTION and ALTER FUNCTION)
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

    const hasEmptySearchPath =
      /\bSET\s+search_path\s*(?:=|TO)\s*(?:''|"")(?=\s|$|;|,|\$)/i.test(fnStmt);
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

  ALTER_FUNCTION_RE.lastIndex = 0;
  let altFnMatch;
  while ((altFnMatch = ALTER_FUNCTION_RE.exec(stripped)) !== null) {
    const fnKey = normalizeTableKey(altFnMatch[1], altFnMatch[2]);
    const fnStmt = altFnMatch[0];
    if (!/\bSECURITY\s+DEFINER\b/i.test(fnStmt)) continue;
    const fnLine = lineNumberAt(stripped, altFnMatch.index);
    const hasEmptySearchPath =
      /\bSET\s+search_path\s*(?:=|TO)\s*(?:''|"")(?=\s|$|;|,|\$)/i.test(fnStmt);
    if (!hasEmptySearchPath) {
      findings.push({
        file: filename,
        line: fnLine,
        rule: "security-definer-search-path",
        severity: "error",
        message: `ALTER FUNCTION "${fnKey}" elevates to SECURITY DEFINER without "SET search_path = ''".`,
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
        severity: "error",
        message: `ALTER FUNCTION "${fnKey}" elevates to SECURITY DEFINER without revoking EXECUTE from ${missingGrantees.join(", ")}.`,
      });
    }
  }

  // 7. pg_trigger_depth() > 0 or < N (N > 1) / <= N (N >= 1) checks
  TRIGGER_DEPTH_BAD_RE.lastIndex = 0;
  let triggerDepthMatch;
  while (
    (triggerDepthMatch = TRIGGER_DEPTH_BAD_RE.exec(commentFreeSql)) !== null
  ) {
    findings.push({
      file: filename,
      line: lineNumberAt(commentFreeSql, triggerDepthMatch.index),
      rule: "trigger-depth-always-true",
      severity: advisorySeverity,
      message: `Suspicious pg_trigger_depth() guard ("${triggerDepthMatch[0]}"); top-level trigger depth is 1—use pg_trigger_depth() > 1 for nested/cascading trigger detection.`,
    });
  }

  return {
    file: filename,
    findings,
    errors: findings.filter((f) => f.severity === "error").length,
    warnings: findings.filter((f) => f.severity === "warn").length,
  };
}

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
        [
          "diff",
          "--name-only",
          "--diff-filter=AM",
          `${baseRef}...HEAD`,
          "--",
          relDir,
        ],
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

  const changedSet = getChangedMigrationFiles(
    resolvedDir,
    options.baseRef || null,
  );

  for (const name of sorted) {
    if (options.changedOnly && changedSet && !changedSet.has(name)) {
      continue;
    }
    const fullPath = path.join(resolvedDir, name);
    const sql = fs.readFileSync(fullPath, "utf8");
    const isStrictFile = Boolean(
      options.strict || (changedSet && changedSet.has(name)),
    );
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
    strict: process.env.CI === "true",
    changedOnly: false,
    failOnViolation: false,
  };

  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--strict") args.strict = true;
    else if (arg === "--no-strict") args.strict = false;
    else if (arg === "--changed-only") args.changedOnly = true;
    else if (arg === "--fail-on-violation") args.failOnViolation = true;
    else if (arg.startsWith("--dir=")) args.dir = arg.slice("--dir=".length);
    else if (arg.startsWith("--file=")) args.file = arg.slice("--file=".length);
    else if (arg.startsWith("--base="))
      args.baseRef = arg.slice("--base=".length);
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
