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
import ts from "typescript";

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
  const activeTableColumns = new Map(); // tableName -> Map<colName, { file, line }>
  const nonCascadingUserFkTables = new Set(); // active tables with REFERENCES public.users(id) without ON DELETE CASCADE/SET NULL
  const activeFunctions = new Map(); // fnName -> { file, line, header, body }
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

    // 3. Every *_cents column declaration in CREATE TABLE or ALTER TABLE ADD COLUMN must be BIGINT,
    //    and track live columns for cross-checking against src/types/*.ts
    const createTableHeadRe =
      /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(public)\.)?"?([a-z0-9_]+)"?\s*\(/gi;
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
        if (
          !trimmed ||
          /^(?:CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|EXCLUDE|LIKE)\b/i.test(trimmed)
        ) {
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

    const alterTableStmtRe =
      /\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s+([^;]+);/gi;
    while ((m = alterTableStmtRe.exec(cleanSql)) !== null) {
      const tblName = m[1].toLowerCase();
      const alterBody = m[2];
      const stmtLine = lineAt(cleanSql, m.index);
      const colMap = activeTableColumns.get(tblName);
      if (!colMap) continue;
      for (const action of splitTopLevelCommas(alterBody)) {
        const trimmed = action.trim();
        const addCol = trimmed.match(
          /^ADD\s+(?!CONSTRAINT\b|PRIMARY\b|FOREIGN\b|UNIQUE\b|CHECK\b|EXCLUDE\b)(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?"?([a-z][a-z0-9_]*)"?\s+[A-Za-z]/i,
        );
        if (addCol) {
          colMap.set(addCol[1].toLowerCase(), { file: rel, line: stmtLine });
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
      const tbl = m[1].toLowerCase();
      activeTables.delete(tbl);
      activeTableColumns.delete(tbl);
      nonCascadingUserFkTables.delete(tbl);
    }

    const dropFnRe =
      /\bDROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?([a-z0-9_]+)\b/gi;
    while ((m = dropFnRe.exec(cleanSql)) !== null) {
      activeFunctions.delete(m[1].toLowerCase());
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
      let fnBody = "";
      if (dollarMatch && dollarMatch.index !== undefined) {
        const tag = dollarMatch[0];
        const closeBodyIdx = fnStmt.indexOf(tag, dollarMatch.index + tag.length);
        if (closeBodyIdx !== -1) {
          fnBody = fnStmt.slice(dollarMatch.index + tag.length, closeBodyIdx);
          fnSignature =
            fnStmt.slice(0, dollarMatch.index) +
            " " +
            fnStmt.slice(closeBodyIdx + tag.length);
        }
      }
      activeFunctions.set(fnName.toLowerCase(), {
        file: rel,
        line: lineAt(cleanSql, startIdx),
        header: fnSignature,
        body: fnBody,
      });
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

  // 8b. Active non-trigger SQL RPC invariants:
  //   - When recompute_group_read_models exists, any active RPC mutating ledger source tables
  //     (expenses, expense_adjustments, settlements) must invoke recompute_group_read_models(...)
  //   - Any active RPC executing DELETE FROM public.users must handle all active tables with
  //     non-cascading foreign keys to public.users(id)
  const hasReadModelRecomputeFn = activeFunctions.has("recompute_group_read_models");
  for (const [fnName, info] of activeFunctions.entries()) {
    if (/\bRETURNS\s+TRIGGER\b/i.test(info.header)) continue;
    const callsRecompute = /\brecompute_group_read_models\s*\(/i.test(info.body);

    if (
      hasReadModelRecomputeFn &&
      fnName !== "recompute_group_read_models" &&
      /\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+(?:public\.)?(?:expenses|expense_adjustments|settlements)\b/i.test(
        info.body,
      ) &&
      !callsRecompute
    ) {
      add(
        "rpc-ledger-read-model-sync",
        info.file,
        info.line,
        `Active SQL RPC "public.${fnName}()" mutates ledger tables (expenses/expense_adjustments/settlements) without calling public.recompute_group_read_models(...).`,
      );
    }

    if (/\bDELETE\s+FROM\s+(?:public\.)?users\b/i.test(info.body)) {
      const missingFkTables = Array.from(nonCascadingUserFkTables)
        .filter((tbl) => activeTables.has(tbl))
        .filter((tbl) => {
          if (tbl === "expense_reports" && callsRecompute) return false;
          return !new RegExp(`\\b${tbl}\\b`, "i").test(info.body);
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

    const entityInterfaces = new Map(); // InterfaceName -> { rel, line, props: Map<colName, { optional: boolean, line: number }> }
    for (const entry of fs.readdirSync(typesDir)) {
      if (!entry.endsWith(".ts") || entry === "database.ts" || entry === "index.ts") {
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
        if (ts.isInterfaceDeclaration(stmt) && stmt.name) {
          const props = new Map();
          for (const member of stmt.members) {
            if (ts.isPropertySignature(member) && member.name) {
              const propName = ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)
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
                const asRowMatch = rowText.match(/\bAsRow<\s*([A-Za-z0-9_]+)\s*>/);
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
      if (!entityInfo) continue;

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
