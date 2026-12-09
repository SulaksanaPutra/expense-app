#!/usr/bin/env node
/**
 * verifications/tier1/db/check-schema-contracts.mjs
 *
 * Deterministic Tier 1 pattern-based database schema & security invariant verifier
 * across all `supabase/migrations/*.sql` files (zero hardcoded table lists or migration filenames).
 *
 * CLI usage:
 *   node verifications/tier1/db/check-schema-contracts.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function stripCommentsAndStrings(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/--[^\n]*/g, "")
    .replace(/'(?:''|[^'])*'/g, (m) => m.replace(/[^\n]/g, " "));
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
  const migrationsDir = path.join(path.resolve(rootDir), "supabase", "migrations");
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
  const rlsEnabledTables = new Set();

  for (const file of files) {
    const rel = `supabase/migrations/${file}`;
    const rawSql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const cleanSql = stripCommentsAndStrings(rawSql);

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

    // 2. No floating-point column types (FLOAT, FLOAT4, FLOAT8, DOUBLE, REAL)
    const floatRe = /\b(FLOAT|FLOAT4|FLOAT8|DOUBLE|REAL)\b/gi;
    while ((m = floatRe.exec(cleanSql)) !== null) {
      add(
        "no-float-columns",
        rel,
        lineAt(cleanSql, m.index),
        `Floating-point SQL type "${m[0]}" is forbidden; use BIGINT minor units or NUMERIC.`,
      );
    }

    // 3. Every *_cents column declaration in CREATE TABLE or ALTER TABLE ADD COLUMN must be BIGINT
    const createTableHeadRe =
      /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?[a-z0-9_]+\s*\(/gi;
    while ((m = createTableHeadRe.exec(cleanSql)) !== null) {
      const openIdx = m.index + m[0].length - 1;
      const body = extractBalancedParenBody(cleanSql, openIdx);
      for (const clause of splitTopLevelCommas(body)) {
        const trimmed = clause.trim();
        if (/^(?:CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|EXCLUDE)\b/i.test(trimmed)) {
          continue;
        }
        const colMatch = trimmed.match(
          /^"?([a-z0-9_]+_cents)"?\s+([A-Za-z][A-Za-z0-9_]*)\b/i,
        );
        if (!colMatch) continue;
        const colName = colMatch[1];
        const colType = colMatch[2].toUpperCase();
        if (colType !== "BIGINT") {
          add(
            "bigint-monetary-columns",
            rel,
            lineAt(cleanSql, m.index),
            `Monetary column "${colName}" uses "${colType}" instead of BIGINT.`,
          );
        }
      }
    }

    const addColumnCentsRe =
      /\bADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z0-9_]+_cents)"?\s+([A-Za-z][A-Za-z0-9_]*)\b/gi;
    while ((m = addColumnCentsRe.exec(cleanSql)) !== null) {
      const colName = m[1];
      const colType = m[2].toUpperCase();
      if (colType !== "BIGINT") {
        add(
          "bigint-monetary-columns",
          rel,
          lineAt(cleanSql, m.index),
          `Monetary column "${colName}" added via ALTER TABLE uses "${colType}" instead of BIGINT.`,
        );
      }
    }

    // 4. Track created & dropped tables (for cross-migration RLS check)
    const createTableRe =
      /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?public\.([a-z0-9_]+)\b/gi;
    while ((m = createTableRe.exec(cleanSql)) !== null) {
      activeTables.set(m[1].toLowerCase(), { file: rel, line: lineAt(cleanSql, m.index) });
    }

    const dropTableRe =
      /\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-z0-9_]+)\b/gi;
    while ((m = dropTableRe.exec(cleanSql)) !== null) {
      activeTables.delete(m[1].toLowerCase());
    }

    const enableRlsRe =
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?([a-z0-9_]+)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY\b/gi;
    while ((m = enableRlsRe.exec(cleanSql)) !== null) {
      rlsEnabledTables.add(m[1].toLowerCase());
    }

    // 5. Zero CREATE VIEW statements
    const createViewRe = /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\b/gi;
    while ((m = createViewRe.exec(cleanSql)) !== null) {
      add(
        "no-sql-views",
        rel,
        lineAt(cleanSql, m.index),
        "CREATE VIEW is forbidden; use explicit normalized tables or write-time read models.",
      );
    }

    // 6. Zero TRUNCATE statements
    const truncateRe = /\bTRUNCATE\s+(?:TABLE\s+)?/gi;
    while ((m = truncateRe.exec(cleanSql)) !== null) {
      add(
        "no-truncate-in-migrations",
        rel,
        lineAt(cleanSql, m.index),
        "TRUNCATE is forbidden in migrations.",
      );
    }

    // 7. Every SECURITY DEFINER function must set search_path (checked on comment-stripped SQL, scoped to the function statement)
    const createFnRe =
      /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?([a-z0-9_]+)\s*\(/gi;
    while ((m = createFnRe.exec(cleanSql)) !== null) {
      const fnName = m[1];
      const startIdx = m.index;
      // Locate function statement end: find dollar-quoted body ($tag$...$tag$) and trailing attributes up to ';'
      const rest = cleanSql.slice(startIdx);
      const dollarMatch = rest.match(/\$([a-zA-Z_][a-zA-Z0-9_]*)?\$/);
      let stmtEndOffset = rest.indexOf(";");
      if (dollarMatch && dollarMatch.index !== undefined) {
        const tag = dollarMatch[0];
        const closeBodyIdx = rest.indexOf(tag, dollarMatch.index + tag.length);
        if (closeBodyIdx !== -1) {
          const semiAfterBody = rest.indexOf(";", closeBodyIdx + tag.length);
          stmtEndOffset = semiAfterBody !== -1 ? semiAfterBody + 1 : rest.length;
        }
      }
      const fnStmt = stmtEndOffset > 0 ? rest.slice(0, stmtEndOffset) : rest;
      // Inspect only the function declaration header/footer (outside the dollar-quoted body)
      let fnSignature = fnStmt;
      if (dollarMatch && dollarMatch.index !== undefined) {
        const tag = dollarMatch[0];
        const closeBodyIdx = fnStmt.indexOf(tag, dollarMatch.index + tag.length);
        if (closeBodyIdx !== -1) {
          fnSignature =
            fnStmt.slice(0, dollarMatch.index) +
            " " +
            fnStmt.slice(closeBodyIdx + tag.length);
        }
      }
      if (
        /\bSECURITY\s+DEFINER\b/i.test(fnSignature) &&
        !/\bSET\s+search_path\s*=/i.test(fnSignature)
      ) {
        add(
          "security-definer-search-path",
          rel,
          lineAt(cleanSql, startIdx),
          `SECURITY DEFINER function "${fnName}()" is missing "SET search_path = public".`,
        );
      }
    }
  }

  // 8. Every active public table must have ENABLE ROW LEVEL SECURITY
  for (const [tableName, loc] of activeTables.entries()) {
    if (!rlsEnabledTables.has(tableName)) {
      add(
        "require-rls-on-all-tables",
        loc.file,
        loc.line,
        `Active table "public.${tableName}" never enables Row-Level Security (ALTER TABLE public.${tableName} ENABLE ROW LEVEL SECURITY).`,
      );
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
      process.stdout.write(`  - [${v.rule}] ${v.file}:${v.line} — ${v.detail}\n`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
