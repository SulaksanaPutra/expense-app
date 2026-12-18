#!/usr/bin/env node
/**
 * verifications/tier1/db/check-schema-contracts.mjs
 *
 * Deterministic Tier 1 pattern-based database schema & security invariant verifier
 * across all `supabase/migrations/*.sql` files (zero hardcoded table lists or migration filenames).
 *
 * Enforces:
 * - No migration suppression directives
 * - No floating-point / MONEY / SERIAL PK columns; BIGINT required for all *_cents columns (incl. ALTER TYPE)
 * - Active public tables (incl. UNLOGGED) must have RLS enabled and non-permissive policies
 * - No permissive RLS policies (USING true / 1=1 / TO anon / bare auth.uid() IS NOT NULL)
 * - No DROP POLICY leaving a previously policied table with 0 policies
 * - No SQL views or TRUNCATE (including inside DO $$ blocks)
 * - SECURITY DEFINER functions (CREATE and ALTER) must SET search_path = ''
 * - auth.users / public.users foreign keys (inline & ADD CONSTRAINT) checked for ON DELETE CASCADE / SET NULL
 * - Active SQL RPC ledger read-model sync & user-delete FK coverage
 * - SQL table columns cross-checked against src/types/database.ts & src/types/*.ts
 *
 * CLI usage:
 *   node verifications/tier1/db/check-schema-contracts.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

function stripCommentsAndStrings(sql) {
  let out = "";
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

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

    if (ch === "'") {
      out += " ";
      i += 1;
      while (i < len) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += "  ";
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          out += " ";
          i += 1;
          break;
        }
        out += sql[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }

    if (ch === "$") {
      const rest = sql.slice(i);
      const tagMatch = rest.match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (tagMatch) {
        const tag = tagMatch[0];
        const closeIdx = sql.indexOf(tag, i + tag.length);
        if (closeIdx !== -1) {
          out += sql.slice(i, closeIdx + tag.length);
          i = closeIdx + tag.length;
          continue;
        }
      }
    }

    out += ch;
    i += 1;
  }

  return out;
}

function stripOnlyComments(sql) {
  let out = "";
  let i = 0;
  const len = sql.length;
  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];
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

function maskDollarQuotedBodies(sql) {
  let out = "";
  let i = 0;
  const len = sql.length;
  while (i < len) {
    if (sql[i] === "$") {
      const tagMatch = sql.slice(i).match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      if (tagMatch) {
        const tag = tagMatch[0];
        const closeIdx = sql.indexOf(tag, i + tag.length);
        if (closeIdx !== -1) {
          const slice = sql.slice(i, closeIdx + tag.length);
          out += slice.replace(/[^\n]/g, " ");
          i = closeIdx + tag.length;
          continue;
        }
      }
    }
    out += sql[i];
    i += 1;
  }
  return out;
}

function extractBalancedParenBody(sql, openParenIdx) {
  let depth = 0;
  for (let i = openParenIdx; i < sql.length; i += 1) {
    if (sql[i] === "(") depth += 1;
    else if (sql[i] === ")") {
      depth -= 1;
      if (depth === 0) return sql.slice(openParenIdx + 1, i);
    }
  }
  return "";
}

function splitTopLevelCommas(body) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === "(") depth += 1;
    else if (body[i] === ")") depth = Math.max(0, depth - 1);
    else if (body[i] === "," && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  if (start < body.length) parts.push(body.slice(start));
  return parts;
}

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

export function auditSchemaContracts(rootDir = process.cwd()) {
  const migrationsDir = path.join(
    path.resolve(rootDir),
    "supabase",
    "migrations",
  );
  const violations = [];
  const add = (rule, file, line, detail) =>
    violations.push({ rule, file, line, detail });

  if (!fs.existsSync(migrationsDir)) {
    return { ok: true, filesChecked: 0, totalViolations: 0, violations };
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const activeTables = new Map(); // tableName -> { file, line }
  const activeTableColumns = new Map(); // tableName -> Map<colName, { file, line }>
  const nonCascadingUserFkTables = new Set();
  const activeFunctions = new Map(); // fnName -> { file, line, header, body }
  const rlsEnabledTables = new Set();
  const activePoliciesByTable = new Map(); // tableName -> Set<policyName>
  const tablesEverHadPolicy = new Map(); // tableName -> { file, line }
  const doBlocks = []; // { file, line, body }

  for (const file of files) {
    const rel = `supabase/migrations/${file}`;
    const rawSql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const cleanSql = stripCommentsAndStrings(rawSql);
    const commentFreeSql = stripOnlyComments(rawSql);
    const ddlSql = maskDollarQuotedBodies(cleanSql);

    // 1. No suppression directives
    const suppressRe = /\b(squawk-ignore|atlas:nolint)\b/gi;
    let m;
    while ((m = suppressRe.exec(rawSql)) !== null) {
      add(
        "no-migration-suppression",
        rel,
        lineAt(rawSql, m.index),
        `Lint suppression directive "${m[0]}" is forbidden in migrations.`,
      );
    }

    // 2. No floating-point or MONEY column types
    const floatRe = /\b(FLOAT|FLOAT4|FLOAT8|DOUBLE|REAL|MONEY)\b/gi;
    while ((m = floatRe.exec(ddlSql)) !== null) {
      add(
        "no-float-columns",
        rel,
        lineAt(ddlSql, m.index),
        `Forbidden SQL type "${m[0]}"; use BIGINT minor units for monetary amounts or NUMERIC for non-monetary decimals.`,
      );
    }

    // 2b. No SERIAL / BIGSERIAL / SMALLSERIAL primary keys
    const serialRe = /\b(SMALLSERIAL|BIGSERIAL|SERIAL)\b/gi;
    while ((m = serialRe.exec(ddlSql)) !== null) {
      add(
        "no-serial-primary-keys",
        rel,
        lineAt(ddlSql, m.index),
        `Auto-incrementing "${m[0]}" is forbidden; use UUID primary keys (gen_random_uuid()).`,
      );
    }

    // 3. CREATE [UNLOGGED] TABLE column & FK inspection
    const createTableHeadRe =
      /\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(public)\.)?"?([a-z0-9_]+)"?\s*\(/gi;
    while ((m = createTableHeadRe.exec(cleanSql)) !== null) {
      const tblName = m[2].toLowerCase();
      const openIdx = m.index + m[0].length - 1;
      const body = extractBalancedParenBody(cleanSql, openIdx);
      let colMap = activeTableColumns.get(tblName);
      if (!colMap) {
        colMap = new Map();
        activeTableColumns.set(tblName, colMap);
      }
      for (const clause of splitTopLevelCommas(body)) {
        const trimmed = clause.trim();
        if (!trimmed) continue;

        // Check table-level FOREIGN KEY constraints referencing auth.users or public.users
        if (/^(?:CONSTRAINT|FOREIGN)\b/i.test(trimmed)) {
          if (
            /\bREFERENCES\s+auth\.users\s*\(\s*id\s*\)/i.test(trimmed) &&
            !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
          ) {
            add(
              "fk-auth-users-cascade",
              rel,
              lineAt(cleanSql, m.index),
              `Foreign key on "${tblName}" referencing auth.users(id) must specify ON DELETE CASCADE or ON DELETE SET NULL.`,
            );
          }
          if (
            /\bREFERENCES\s+(?:public\.)?users\s*\(\s*id\s*\)/i.test(trimmed) &&
            !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
          ) {
            nonCascadingUserFkTables.add(tblName);
          }
          continue;
        }

        if (/^(?:PRIMARY|UNIQUE|CHECK|EXCLUDE|LIKE)\b/i.test(trimmed)) {
          continue;
        }
        const anyColMatch = trimmed.match(/^"?([a-z][a-z0-9_]*)"?\s+[A-Za-z]/i);
        if (anyColMatch) {
          colMap.set(anyColMatch[1].toLowerCase(), {
            file: rel,
            line: lineAt(cleanSql, m.index),
          });
        }
        if (
          /\bREFERENCES\s+auth\.users\s*\(\s*id\s*\)/i.test(trimmed) &&
          !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
        ) {
          add(
            "fk-auth-users-cascade",
            rel,
            lineAt(cleanSql, m.index),
            `Column on "${tblName}" referencing auth.users(id) must specify ON DELETE CASCADE or ON DELETE SET NULL.`,
          );
        }
        if (
          /\bREFERENCES\s+(?:public\.)?users\s*\(\s*id\s*\)/i.test(trimmed) &&
          !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
        ) {
          nonCascadingUserFkTables.add(tblName);
        }
        const colMatch = trimmed.match(
          /^"?([a-z0-9_]+_cents)"?\s+([A-Za-z][A-Za-z0-9_]*)\b/i,
        );
        if (!colMatch) continue;
        const colName = colMatch[1];
        const colType = colMatch[2].toUpperCase();
        if (colType !== "BIGINT" && colType !== "INT8") {
          add(
            "bigint-monetary-columns",
            rel,
            lineAt(cleanSql, m.index),
            `Monetary column "${colName}" uses "${colType}" instead of BIGINT.`,
          );
        }
      }
    }

    // 3b. ALTER TABLE column tracking, FK checks, and *_cents TYPE downgrade checks
    const alterTableStmtRe =
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s+([^;]+);/gi;
    while ((m = alterTableStmtRe.exec(cleanSql)) !== null) {
      const tblName = m[1].toLowerCase();
      const alterBody = m[2];
      const stmtLine = lineAt(cleanSql, m.index);
      const colMap = activeTableColumns.get(tblName);

      for (const action of splitTopLevelCommas(alterBody)) {
        const trimmed = action.trim();

        // ADD CONSTRAINT ... FOREIGN KEY ... REFERENCES auth.users / public.users
        if (/^ADD\s+(?:CONSTRAINT\b|FOREIGN\b)/i.test(trimmed)) {
          if (
            /\bREFERENCES\s+auth\.users\s*\(\s*id\s*\)/i.test(trimmed) &&
            !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
          ) {
            add(
              "fk-auth-users-cascade",
              rel,
              stmtLine,
              `ALTER TABLE "${tblName}" ADD CONSTRAINT referencing auth.users(id) must specify ON DELETE CASCADE or ON DELETE SET NULL.`,
            );
          }
          if (
            /\bREFERENCES\s+(?:public\.)?users\s*\(\s*id\s*\)/i.test(trimmed) &&
            !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
          ) {
            nonCascadingUserFkTables.add(tblName);
          }
          continue;
        }

        // ALTER COLUMN *_cents [SET DATA] TYPE <non-BIGINT>
        const alterCentsType = trimmed.match(
          /^ALTER\s+(?:COLUMN\s+)?"?([a-z0-9_]+_cents)"?\s+(?:SET\s+DATA\s+)?TYPE\s+([A-Za-z][A-Za-z0-9_]*)\b/i,
        );
        if (alterCentsType) {
          const newType = alterCentsType[2].toUpperCase();
          if (newType !== "BIGINT" && newType !== "INT8") {
            add(
              "bigint-monetary-columns",
              rel,
              stmtLine,
              `ALTER TABLE "${tblName}" downgrades monetary column "${alterCentsType[1]}" to "${newType}" instead of BIGINT.`,
            );
          }
          continue;
        }

        if (!colMap) continue;

        const addCol = trimmed.match(
          /^ADD\s+(?!CONSTRAINT\b|PRIMARY\b|FOREIGN\b|UNIQUE\b|CHECK\b|EXCLUDE\b)(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z][a-z0-9_]*)"?\s+[A-Za-z]/i,
        );
        if (addCol) {
          colMap.set(addCol[1].toLowerCase(), { file: rel, line: stmtLine });
          if (
            /\bREFERENCES\s+auth\.users\s*\(\s*id\s*\)/i.test(trimmed) &&
            !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
          ) {
            add(
              "fk-auth-users-cascade",
              rel,
              stmtLine,
              `ALTER TABLE "${tblName}" ADD COLUMN referencing auth.users(id) must specify ON DELETE CASCADE or ON DELETE SET NULL.`,
            );
          }
          if (
            /\bREFERENCES\s+(?:public\.)?users\s*\(\s*id\s*\)/i.test(trimmed) &&
            !/\bON\s+DELETE\s+(?:CASCADE|SET\s+NULL)\b/i.test(trimmed)
          ) {
            nonCascadingUserFkTables.add(tblName);
          }
          continue;
        }
        const dropCol = trimmed.match(
          /^DROP\s+(?!CONSTRAINT\b|POLICY\b|DEFAULT\b|RULE\b|TRIGGER\b)(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?"?([a-z][a-z0-9_]*)"?/i,
        );
        if (dropCol) {
          colMap.delete(dropCol[1].toLowerCase());
          continue;
        }
        const renameCol = trimmed.match(
          /^RENAME\s+(?:COLUMN\s+)?"?([a-z][a-z0-9_]*)"?\s+TO\s+"?([a-z][a-z0-9_]*)"?/i,
        );
        if (renameCol) {
          const prev = colMap.get(renameCol[1].toLowerCase()) ?? {
            file: rel,
            line: stmtLine,
          };
          colMap.delete(renameCol[1].toLowerCase());
          colMap.set(renameCol[2].toLowerCase(), prev);
        }
      }
    }

    const addColumnCentsRe =
      /\bADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z0-9_]+_cents)"?\s+([A-Za-z][A-Za-z0-9_]*)\b/gi;
    while ((m = addColumnCentsRe.exec(cleanSql)) !== null) {
      const colName = m[1];
      const colType = m[2].toUpperCase();
      if (colType !== "BIGINT" && colType !== "INT8") {
        add(
          "bigint-monetary-columns",
          rel,
          lineAt(cleanSql, m.index),
          `Monetary column "${colName}" added via ALTER TABLE uses "${colType}" instead of BIGINT.`,
        );
      }
    }

    // 4. Track created, renamed, & dropped tables in execution order (including CREATE UNLOGGED TABLE and DO $$ renames/drops)
    const tableEvents = [];
    const createTableRe =
      /\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-z0-9_]+)"?\b/gi;
    while ((m = createTableRe.exec(ddlSql)) !== null) {
      tableEvents.push({
        type: "create",
        index: m.index,
        table: m[1].toLowerCase(),
        line: lineAt(ddlSql, m.index),
      });
    }

    const renameTableRe =
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s+RENAME\s+TO\s+"?([a-z0-9_]+)"?\b/gi;
    while ((m = renameTableRe.exec(cleanSql)) !== null) {
      tableEvents.push({
        type: "rename",
        index: m.index,
        from: m[1].toLowerCase(),
        to: m[2].toLowerCase(),
      });
    }

    const dropTableRe =
      /\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?"?([a-z0-9_]+)"?\b/gi;
    while ((m = dropTableRe.exec(cleanSql)) !== null) {
      tableEvents.push({
        type: "drop",
        index: m.index,
        table: m[1].toLowerCase(),
      });
    }

    tableEvents.sort((a, b) => a.index - b.index);
    for (const ev of tableEvents) {
      if (ev.type === "create") {
        activeTables.set(ev.table, { file: rel, line: ev.line });
      } else if (ev.type === "rename") {
        const { from, to } = ev;
        if (activeTables.has(from)) {
          activeTables.set(to, activeTables.get(from));
          activeTables.delete(from);
        }
        if (activeTableColumns.has(from)) {
          activeTableColumns.set(to, activeTableColumns.get(from));
          activeTableColumns.delete(from);
        }
        if (nonCascadingUserFkTables.has(from)) {
          nonCascadingUserFkTables.add(to);
          nonCascadingUserFkTables.delete(from);
        }
        if (rlsEnabledTables.has(from)) {
          rlsEnabledTables.add(to);
          rlsEnabledTables.delete(from);
        }
        if (activePoliciesByTable.has(from)) {
          activePoliciesByTable.set(to, activePoliciesByTable.get(from));
          activePoliciesByTable.delete(from);
        }
        if (tablesEverHadPolicy.has(from)) {
          tablesEverHadPolicy.set(to, tablesEverHadPolicy.get(from));
          tablesEverHadPolicy.delete(from);
        }
      } else if (ev.type === "drop") {
        const tbl = ev.table;
        activeTables.delete(tbl);
        activeTableColumns.delete(tbl);
        nonCascadingUserFkTables.delete(tbl);
        rlsEnabledTables.delete(tbl);
        activePoliciesByTable.delete(tbl);
        tablesEverHadPolicy.delete(tbl);
      }
    }

    const dropFnRe =
      /\bDROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-z0-9_]+)\b/gi;
    while ((m = dropFnRe.exec(ddlSql)) !== null) {
      activeFunctions.delete(m[1].toLowerCase());
    }

    const enableRlsRe =
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY\b/gi;
    while ((m = enableRlsRe.exec(ddlSql)) !== null) {
      rlsEnabledTables.add(m[1].toLowerCase());
    }

    const disableRlsRe =
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s+DISABLE\s+ROW\s+LEVEL\s+SECURITY\b/gi;
    while ((m = disableRlsRe.exec(ddlSql)) !== null) {
      rlsEnabledTables.delete(m[1].toLowerCase());
    }

    // 4b. Track RLS policies & block permissive/tautological policies (supports space-quoted names & ALTER POLICY)
    const extractBalancedClause = (body, keywordRe) => {
      const km = keywordRe.exec(body);
      if (!km) return null;
      let idx = km.index + km[0].length;
      while (idx < body.length && /\s/.test(body[idx])) idx += 1;
      if (body[idx] !== "(") return null;
      let depth = 0;
      const start = idx + 1;
      for (let i = idx; i < body.length; i += 1) {
        if (body[i] === "(") depth += 1;
        else if (body[i] === ")") {
          depth -= 1;
          if (depth === 0) return body.slice(start, i).trim();
        }
      }
      return body.slice(start).trim();
    };
    const hasTenantScopeRef = (expr) =>
      /\bauth\.uid\s*\(\s*\)/i.test(expr) ||
      /\b(?:is_group_member|is_active_group_member|is_group_admin|has_group_access|user_in_group|check_group_membership)\s*\(/i.test(
        expr,
      );
    const hasTautologyDisjunction = (expr) =>
      /(?:\bOR\s+\(*\s*(?:true|1\s*=\s*1|'[^']*'\s*=\s*'[^']*')\s*\)*|\(*\s*(?:true|1\s*=\s*1|'[^']*'\s*=\s*'[^']*')\s*\)*\s+OR\b)/i.test(
        expr,
      );
    const isBareAuthUidNotNull = (expr) =>
      /^\s*\(*\s*(?:\(\s*SELECT\s+)?auth\.uid\s*\(\s*\)\s*\)*\s+IS\s+NOT\s+NULL\s*\)*\s*$/i.test(
        expr,
      );
    const validatePolicyBody = (
      rawPolicyName,
      tblName,
      policyBody,
      pLine,
      stmtKind,
    ) => {
      if (stmtKind === "RLS policy" && !/\bTO\s+/i.test(policyBody)) {
        add(
          "no-permissive-rls-policy",
          rel,
          pLine,
          `${stmtKind} "${rawPolicyName}" on "public.${tblName}" omits an explicit TO role clause (defaults to PUBLIC/anon in Postgres); restrict policies TO authenticated.`,
        );
      }
      const toRoleClauseMatch = policyBody.match(
        /\bTO\s+((?:(?!\b(?:USING|WITH\s+CHECK)\b)[^;])*)/i,
      );
      if (
        toRoleClauseMatch &&
        /\b(?:anon|public)\b/i.test(toRoleClauseMatch[1])
      ) {
        add(
          "no-permissive-rls-policy",
          rel,
          pLine,
          `${stmtKind} "${rawPolicyName}" on "public.${tblName}" grants access TO anon or public; restrict policies TO authenticated.`,
        );
      }
      if (
        /\b(?:USING|WITH\s+CHECK)\s*\(\s*(?:true|1\s*=\s*1)\s*\)/i.test(
          policyBody,
        )
      ) {
        add(
          "no-permissive-rls-policy",
          rel,
          pLine,
          `${stmtKind} "${rawPolicyName}" on "public.${tblName}" uses an unconditional always-true predicate (USING true / 1 = 1).`,
        );
      }
      if (
        /\b(?:USING|WITH\s+CHECK)\s*\(\s*(?:\(\s*SELECT\s+)?auth\.uid\s*\(\s*\)\s*\)?\s+IS\s+NOT\s+NULL\s*\)/i.test(
          policyBody,
        )
      ) {
        add(
          "no-permissive-rls-policy",
          rel,
          pLine,
          `${stmtKind} "${rawPolicyName}" on "public.${tblName}" uses overly broad "(auth.uid() IS NOT NULL)" without tenant/owner scoping.`,
        );
      }
      const usingExpr = extractBalancedClause(policyBody, /\bUSING\b/i);
      if (usingExpr !== null) {
        if (hasTautologyDisjunction(usingExpr)) {
          add(
            "no-permissive-rls-policy",
            rel,
            pLine,
            `${stmtKind} "${rawPolicyName}" on "public.${tblName}" USING (${usingExpr}) contains a tautological OR predicate.`,
          );
        } else if (
          isBareAuthUidNotNull(usingExpr) ||
          !hasTenantScopeRef(usingExpr)
        ) {
          add(
            "no-permissive-rls-policy",
            rel,
            pLine,
            `${stmtKind} "${rawPolicyName}" on "public.${tblName}" USING (${usingExpr}) lacks auth.uid() or verified membership helper tenant scoping.`,
          );
        }
      }
      const withCheckExpr = extractBalancedClause(
        policyBody,
        /\bWITH\s+CHECK\b/i,
      );
      if (withCheckExpr !== null) {
        if (hasTautologyDisjunction(withCheckExpr)) {
          add(
            "no-permissive-rls-policy",
            rel,
            pLine,
            `${stmtKind} "${rawPolicyName}" on "public.${tblName}" WITH CHECK (${withCheckExpr}) contains a tautological OR predicate.`,
          );
        } else if (
          isBareAuthUidNotNull(withCheckExpr) ||
          !hasTenantScopeRef(withCheckExpr)
        ) {
          add(
            "no-permissive-rls-policy",
            rel,
            pLine,
            `${stmtKind} "${rawPolicyName}" on "public.${tblName}" WITH CHECK (${withCheckExpr}) lacks auth.uid() or verified membership helper tenant scoping.`,
          );
        }
      }
    };

    const policyEvents = [];
    const createPolicyRe =
      /\bCREATE\s+POLICY\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:(?:"?public"?)\s*\.\s*)?"?([a-z0-9_]+)"?([^;]*);/gi;
    while ((m = createPolicyRe.exec(ddlSql)) !== null) {
      policyEvents.push({
        type: "create",
        index: m.index,
        rawName: m[1] || m[2],
        policyName: (m[1] || m[2]).toLowerCase(),
        tblName: m[3].toLowerCase(),
        policyBody: m[4] || "",
        pLine: lineAt(ddlSql, m.index),
      });
    }

    const alterPolicyRe =
      /\bALTER\s+POLICY\s+(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:(?:"?public"?)\s*\.\s*)?"?([a-z0-9_]+)"?([^;]*);/gi;
    while ((m = alterPolicyRe.exec(ddlSql)) !== null) {
      policyEvents.push({
        type: "alter",
        index: m.index,
        rawName: m[1] || m[2],
        tblName: m[3].toLowerCase(),
        policyBody: m[4] || "",
        pLine: lineAt(ddlSql, m.index),
      });
    }

    const dropPolicyRe =
      /\bDROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?(?:"([^"]+)"|([a-zA-Z0-9_]+))\s+ON\s+(?:(?:"?public"?)\s*\.\s*)?"?([a-z0-9_]+)"?/gi;
    while ((m = dropPolicyRe.exec(ddlSql)) !== null) {
      policyEvents.push({
        type: "drop",
        index: m.index,
        policyName: (m[1] || m[2]).toLowerCase(),
        tblName: m[3].toLowerCase(),
      });
    }

    policyEvents.sort((a, b) => a.index - b.index);
    for (const ev of policyEvents) {
      if (ev.type === "create") {
        if (!activePoliciesByTable.has(ev.tblName)) {
          activePoliciesByTable.set(ev.tblName, new Set());
        }
        activePoliciesByTable.get(ev.tblName).add(ev.policyName);
        if (!tablesEverHadPolicy.has(ev.tblName)) {
          tablesEverHadPolicy.set(ev.tblName, { file: rel, line: ev.pLine });
        }
        validatePolicyBody(
          ev.rawName,
          ev.tblName,
          ev.policyBody,
          ev.pLine,
          "RLS policy",
        );
      } else if (ev.type === "alter") {
        validatePolicyBody(
          ev.rawName,
          ev.tblName,
          ev.policyBody,
          ev.pLine,
          "ALTER POLICY",
        );
      } else if (ev.type === "drop") {
        activePoliciesByTable.get(ev.tblName)?.delete(ev.policyName);
      }
    }

    // 5. Zero CREATE VIEW statements (including inside DO $$ blocks)
    const createViewRe =
      /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\b/gi;
    while ((m = createViewRe.exec(commentFreeSql)) !== null) {
      add(
        "no-sql-views",
        rel,
        lineAt(commentFreeSql, m.index),
        "CREATE VIEW is forbidden; use explicit normalized tables or write-time read models.",
      );
    }

    // 6. Zero TRUNCATE statements (including inside DO $$ blocks)
    const truncateRe =
      /(?<!\b(?:BEFORE|AFTER|OR)\s+)\bTRUNCATE\s+(?:TABLE\s+)?(?!ON\b|EXECUTE\b)/gi;
    while ((m = truncateRe.exec(commentFreeSql)) !== null) {
      add(
        "no-truncate-in-migrations",
        rel,
        lineAt(commentFreeSql, m.index),
        "TRUNCATE is forbidden in migrations.",
      );
    }

    // Collect DO $$ ... $$ blocks for ledger sync inspection
    const doBlockRe =
      /\bDO\s+(?:LANGUAGE\s+[a-z0-9_]+\s+)?(\$(?:[a-zA-Z_][a-zA-Z0-9_]*)?\$)([\s\S]*?)\1/gi;
    while ((m = doBlockRe.exec(commentFreeSql)) !== null) {
      doBlocks.push({
        file: rel,
        line: lineAt(commentFreeSql, m.index),
        body: m[2],
      });
    }

    // 7. Every SECURITY DEFINER function (CREATE & ALTER) must set search_path = ''
    const createFnRe =
      /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z0-9_]+)\s*\(/gi;
    while ((m = createFnRe.exec(cleanSql)) !== null) {
      const fnName = m[1];
      const startIdx = m.index;
      const rest = cleanSql.slice(startIdx);
      const dollarMatch = rest.match(/\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      let stmtEndOffset = rest.indexOf(";");
      if (dollarMatch && dollarMatch.index !== undefined) {
        const tag = dollarMatch[0];
        const closeBodyIdx = rest.indexOf(tag, dollarMatch.index + tag.length);
        if (closeBodyIdx !== -1) {
          const semiAfterBody = rest.indexOf(";", closeBodyIdx + tag.length);
          stmtEndOffset =
            semiAfterBody !== -1 ? semiAfterBody + 1 : rest.length;
        }
      }
      const fnStmt = stmtEndOffset > 0 ? rest.slice(0, stmtEndOffset) : rest;
      const rawFnStmt = commentFreeSql.slice(
        startIdx,
        startIdx + fnStmt.length,
      );
      let fnSignature = fnStmt;
      let rawFnSignature = rawFnStmt;
      let fnBody = "";
      if (dollarMatch && dollarMatch.index !== undefined) {
        const tag = dollarMatch[0];
        const closeBodyIdx = fnStmt.indexOf(
          tag,
          dollarMatch.index + tag.length,
        );
        if (closeBodyIdx !== -1) {
          fnBody = fnStmt.slice(dollarMatch.index + tag.length, closeBodyIdx);
          fnSignature =
            fnStmt.slice(0, dollarMatch.index) +
            " " +
            fnStmt.slice(closeBodyIdx + tag.length);
          rawFnSignature =
            rawFnStmt.slice(0, dollarMatch.index) +
            " " +
            rawFnStmt.slice(closeBodyIdx + tag.length);
        }
      }
      activeFunctions.set(fnName.toLowerCase(), {
        file: rel,
        line: lineAt(cleanSql, startIdx),
        header: fnSignature,
        body: fnBody,
      });
      if (
        /\bSECURITY\s+DEFINER\b/i.test(rawFnSignature) &&
        !/\bSET\s+search_path\s*(?:=|TO)\s*(?:''|"")(?=\s|$|;|,|\$)/i.test(
          rawFnSignature,
        )
      ) {
        add(
          "security-definer-search-path",
          rel,
          lineAt(cleanSql, startIdx),
          `SECURITY DEFINER function "${fnName}()" must explicitly set "SET search_path = ''" (empty search_path).`,
        );
      }
    }

    const alterFnRe =
      /\bALTER\s+FUNCTION\s+(?:public\.)?([a-z0-9_]+)\s*\([^;]*;/gi;
    while ((m = alterFnRe.exec(ddlSql)) !== null) {
      const fnName = m[1];
      const stmt = m[0];
      const rawAlterStmt = commentFreeSql.slice(m.index, m.index + stmt.length);
      if (
        /\bSECURITY\s+DEFINER\b/i.test(rawAlterStmt) &&
        !/\bSET\s+search_path\s*(?:=|TO)\s*(?:''|"")(?=\s|$|;|,|\$)/i.test(
          rawAlterStmt,
        )
      ) {
        add(
          "security-definer-search-path",
          rel,
          lineAt(ddlSql, m.index),
          `ALTER FUNCTION "${fnName}()" sets SECURITY DEFINER without explicitly setting "SET search_path = ''".`,
        );
      }
    }
  }

  // 8. Every active public table must have ENABLE ROW LEVEL SECURITY, and never drop all policies to 0
  for (const [tableName, loc] of activeTables.entries()) {
    if (!rlsEnabledTables.has(tableName)) {
      add(
        "require-rls-on-all-tables",
        loc.file,
        loc.line,
        `Active table "public.${tableName}" never enables Row-Level Security (ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY).`,
      );
    }
    if (
      tablesEverHadPolicy.has(tableName) &&
      (activePoliciesByTable.get(tableName)?.size ?? 0) === 0
    ) {
      const pLoc = tablesEverHadPolicy.get(tableName);
      add(
        "rls-policy-dropped-to-zero",
        pLoc.file,
        pLoc.line,
        `Active table "public.${tableName}" had RLS policies dropped leaving 0 active policies.`,
      );
    }
  }

  // 8b. Active non-trigger SQL RPC & DO $$ block invariants
  const hasReadModelRecomputeFn = activeFunctions.has(
    "recompute_group_read_models",
  );
  const recomputeFnBody =
    activeFunctions.get("recompute_group_read_models")?.body ?? "";
  const ledgerSourceTables = new Set();
  if (hasReadModelRecomputeFn && recomputeFnBody) {
    const mutatedInRecompute = new Set();
    const mutRe =
      /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:public\.)?"?([a-z0-9_]+)"?\b/gi;
    let rm;
    while ((rm = mutRe.exec(recomputeFnBody)) !== null) {
      mutatedInRecompute.add(rm[1].toLowerCase());
    }
    const readRe = /\b(?:FROM|JOIN)\s+(?:public\.)?"?([a-z0-9_]+)"?\b/gi;
    while ((rm = readRe.exec(recomputeFnBody)) !== null) {
      const tbl = rm[1].toLowerCase();
      if (mutatedInRecompute.has(tbl) || !activeTables.has(tbl)) continue;
      const cols = activeTableColumns.get(tbl);
      if (!cols) continue;
      const hasGroupId = cols.has("group_id");
      const hasCentsCol = Array.from(cols.keys()).some((c) =>
        c.endsWith("_cents"),
      );
      if (hasGroupId && hasCentsCol) {
        ledgerSourceTables.add(tbl);
      }
    }
  }
  const sortedLedgerTables = Array.from(ledgerSourceTables).sort();
  const mutateLedgerSourceRe =
    sortedLedgerTables.length > 0
      ? new RegExp(
          `\\b(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(?:public\\.)?"?(?:${sortedLedgerTables.join("|")})"?\\b`,
          "i",
        )
      : null;

  for (const [fnName, info] of activeFunctions.entries()) {
    if (/\bRETURNS\s+TRIGGER\b/i.test(info.header)) continue;
    const callsRecompute = /\brecompute_group_read_models\s*\(/i.test(
      info.body,
    );

    if (
      hasReadModelRecomputeFn &&
      fnName !== "recompute_group_read_models" &&
      mutateLedgerSourceRe &&
      mutateLedgerSourceRe.test(info.body) &&
      !callsRecompute
    ) {
      add(
        "rpc-ledger-read-model-sync",
        info.file,
        info.line,
        `Active SQL RPC "public.${fnName}()" mutates ledger source table(s) (${sortedLedgerTables.join("/")}) without calling public.recompute_group_read_models(...).`,
      );
    }

    if (/\bDELETE\s+FROM\s+(?:public\.)?users\b/i.test(info.body)) {
      const recomputeBody =
        activeFunctions.get("recompute_group_read_models")?.body ?? "";
      const missingFkTables = Array.from(nonCascadingUserFkTables)
        .filter((tbl) => activeTables.has(tbl))
        .filter((tbl) => {
          const mutateTblRe = new RegExp(
            `\\b(?:UPDATE|DELETE\\s+FROM|INSERT\\s+INTO)\\s+(?:public\\.)?"?${tbl}"?\\b`,
            "i",
          );
          if (mutateTblRe.test(info.body)) return false;
          if (callsRecompute && mutateTblRe.test(recomputeBody)) return false;
          return true;
        })
        .sort();
      if (missingFkTables.length > 0) {
        add(
          "rpc-user-delete-fk-coverage",
          info.file,
          info.line,
          `Active SQL RPC "public.${fnName}()" executes DELETE FROM public.users without handling non-cascading FK table(s): ${missingFkTables.join(", ")}.`,
        );
      }
    }
  }

  for (const blk of doBlocks) {
    if (
      hasReadModelRecomputeFn &&
      mutateLedgerSourceRe &&
      mutateLedgerSourceRe.test(blk.body) &&
      !/\brecompute_group_read_models\s*\(/i.test(blk.body)
    ) {
      add(
        "rpc-ledger-read-model-sync",
        blk.file,
        blk.line,
        `DO block mutates ledger source table(s) (${sortedLedgerTables.join("/")}) without calling public.recompute_group_read_models(...).`,
      );
    }
  }

  // 9. Cross-check SQL table columns against src/types/database.ts & src/types/*.ts Row interfaces
  const typesDir = path.join(path.resolve(rootDir), "src", "types");
  const dbTypesPath = path.join(typesDir, "database.ts");
  if (fs.existsSync(dbTypesPath) && activeTables.size > 0) {
    const dbSrc = fs.readFileSync(dbTypesPath, "utf8");
    const dbSf = ts.createSourceFile(
      dbTypesPath,
      dbSrc,
      ts.ScriptTarget.Latest,
      true,
    );

    const entityInterfaces = new Map();
    for (const entry of fs.readdirSync(typesDir)) {
      if (
        !entry.endsWith(".ts") ||
        entry === "database.ts" ||
        entry === "index.ts"
      ) {
        continue;
      }
      const fPath = path.join(typesDir, entry);
      const relType = `src/types/${entry}`;
      const sf = ts.createSourceFile(
        fPath,
        fs.readFileSync(fPath, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
      for (const stmt of sf.statements) {
        const members =
          ts.isInterfaceDeclaration(stmt) && stmt.name
            ? stmt.members
            : ts.isTypeAliasDeclaration(stmt) &&
                stmt.name &&
                ts.isTypeLiteralNode(stmt.type)
              ? stmt.type.members
              : null;
        if (members) {
          const props = new Map();
          for (const member of members) {
            if (ts.isPropertySignature(member) && member.name) {
              const propName =
                ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
                  ? member.name.text
                  : member.name.getText(sf);
              const propLine =
                sf.getLineAndCharacterOfPosition(member.getStart(sf)).line + 1;
              props.set(propName, {
                optional: Boolean(member.questionToken),
                line: propLine,
              });
            }
          }
          entityInterfaces.set(stmt.name.text, {
            rel: relType,
            line: sf.getLineAndCharacterOfPosition(stmt.getStart(sf)).line + 1,
            props,
          });
        }
      }
    }

    const dbTableToRowEntity = new Map();
    function visitDbTables(node) {
      if (
        ts.isPropertySignature(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "Tables" &&
        node.type &&
        ts.isTypeLiteralNode(node.type)
      ) {
        for (const tblMember of node.type.members) {
          if (
            ts.isPropertySignature(tblMember) &&
            ts.isIdentifier(tblMember.name) &&
            tblMember.type &&
            ts.isTypeLiteralNode(tblMember.type)
          ) {
            const tableName = tblMember.name.text.toLowerCase();
            for (const sub of tblMember.type.members) {
              if (
                ts.isPropertySignature(sub) &&
                ts.isIdentifier(sub.name) &&
                sub.name.text === "Row" &&
                sub.type
              ) {
                const rowText = sub.type.getText(dbSf).trim();
                const asRowMatch = rowText.match(
                  /\bAsRow<\s*([A-Za-z0-9_]+)\s*>/,
                );
                const directMatch = rowText.match(/^([A-Z][A-Za-z0-9_]+)$/);
                const entityName = asRowMatch?.[1] ?? directMatch?.[1];
                if (entityName) {
                  dbTableToRowEntity.set(tableName, entityName);
                }
              }
            }
          }
        }
      }
      ts.forEachChild(node, visitDbTables);
    }
    visitDbTables(dbSf);

    for (const [tableName, sqlCols] of activeTableColumns.entries()) {
      if (!activeTables.has(tableName)) continue;
      const entityName = dbTableToRowEntity.get(tableName);
      if (!entityName) {
        const loc = activeTables.get(tableName);
        add(
          "sql-ts-missing-table",
          "src/types/database.ts",
          1,
          `Active SQL table "public.${tableName}" (defined at ${loc.file}:${loc.line}) is missing from Database["public"]["Tables"].`,
        );
        continue;
      }
      const entityInfo = entityInterfaces.get(entityName);
      if (!entityInfo) {
        add(
          "sql-ts-missing-entity-interface",
          "src/types/database.ts",
          1,
          `Database["public"]["Tables"]["${tableName}"]["Row"] references interface "${entityName}", which was not found in src/types/*.ts.`,
        );
        continue;
      }

      for (const [colName, colLoc] of sqlCols.entries()) {
        const tsProp = entityInfo.props.get(colName);
        if (!tsProp) {
          add(
            "sql-ts-missing-column",
            entityInfo.rel,
            entityInfo.line,
            `SQL column "public.${tableName}.${colName}" (${colLoc.file}:${colLoc.line}) is missing from Row interface "${entityName}".`,
          );
        } else if (tsProp.optional) {
          add(
            "sql-ts-optional-row-column",
            entityInfo.rel,
            tsProp.line,
            `Concrete SQL column "public.${tableName}.${colName}" must not be typed optional ("?:") on Row interface "${entityName}"; use "| null" for nullable columns.`,
          );
        }
      }

      for (const [propName, tsProp] of entityInfo.props.entries()) {
        if (!sqlCols.has(propName)) {
          add(
            "sql-ts-phantom-column",
            entityInfo.rel,
            tsProp.line,
            `Row interface "${entityName}" declares "${propName}" which does not exist on active SQL table "public.${tableName}".`,
          );
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    filesChecked: files.length,
    activeTablesChecked: activeTables.size,
    totalViolations: violations.length,
    violations,
  };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  let json = false;
  for (const arg of args) {
    if (arg === "--json") json = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }
  const result = auditSchemaContracts(rootDir);
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.ok) {
    process.stdout.write(
      `[tier1:schema-contracts] PASS — verified ${result.filesChecked} migration(s) and ${result.activeTablesChecked} active table(s) with 0 violations.\n`,
    );
  } else {
    process.stdout.write(
      `[tier1:schema-contracts] FAIL — ${result.totalViolations} violation(s):\n`,
    );
    for (const v of result.violations) {
      process.stdout.write(
        `  - [${v.rule}] ${v.file}:${v.line} — ${v.detail}\n`,
      );
    }
  }
  process.exit(result.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
