#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-centralized-formatters.mjs
 *
 * Deterministic Tier 1 AST guard banning direct `Intl.DateTimeFormat`,
 * `Intl.NumberFormat`, `.toLocaleDateString()` / `.toLocaleTimeString()` /
 * `.toLocaleString()`, and `.slice(0, 10)` ISO date truncation in `.tsx`/`.jsx`
 * UI files inside frontend source files (`src/components/**`, `src/hooks/**`,
 * and `src/app/**` excluding `src/app/api/**` and `src/utils/**`).
 *
 * Centralizing date and number formatting in `@/utils/date` and `@/utils/money`
 * eliminates SSR/client hydration mismatches caused by implicit host timezones
 * or locales and guarantees consistent formatting across every page.
 *
 * Exports:
 *   - auditCentralizedFormatters(rootDir)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-centralized-formatters.mjs [--root=.] [--json] [--verbose]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts"]);
const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  "out",
  "build",
  "coverage",
  ".stryker-tmp",
]);

const BANNED_LOCALE_METHODS = new Set([
  "toLocaleDateString",
  "toLocaleTimeString",
  "toLocaleString",
]);

function walkSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (
      entry.isFile() &&
      CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()) &&
      !entry.name.endsWith(".d.ts") &&
      !entry.name.includes(".test.") &&
      !entry.name.includes(".spec.")
    ) {
      out.push(full);
    }
  }
  return out;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function getScriptKind(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".ts" || ext === ".mts" || ext === ".cts") {
    return ts.ScriptKind.TS;
  }
  return ts.ScriptKind.JS;
}

function getLineAndCol(sf, node) {
  const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  return { line: pos.line + 1, column: pos.character + 1 };
}

function getSnippet(sourceLines, line) {
  const raw = sourceLines[line - 1] ?? "";
  const trimmed = raw.trim();
  return trimmed.length > 160 ? `${trimmed.slice(0, 157)}...` : trimmed;
}

function getIntlFormatterName(expr) {
  if (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === "Intl" &&
    (expr.name.text === "DateTimeFormat" || expr.name.text === "NumberFormat")
  ) {
    return expr.name.text;
  }
  return null;
}

function checkFile(absPath, relPath, addViolation) {
  const content = fs.readFileSync(absPath, "utf8");
  const sourceLines = content.split(/\r?\n/);
  const sf = ts.createSourceFile(
    absPath,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(absPath),
  );
  const isUiComponentFile =
    (absPath.endsWith(".tsx") || absPath.endsWith(".jsx")) &&
    !relPath.startsWith("src/utils/");

  const record = (ruleId, node, message) => {
    const { line, column } = getLineAndCol(sf, node);
    addViolation(ruleId, relPath, line, column, getSnippet(sourceLines, line), message);
  };

  const walk = (node) => {
    if (ts.isNewExpression(node) || ts.isCallExpression(node)) {
      const intlName = getIntlFormatterName(node.expression);
      if (intlName === "DateTimeFormat") {
        record(
          "no-direct-intl-datetime-format",
          node,
          'Direct Intl.DateTimeFormat is banned in frontend code. Use centralized helpers from "@/utils/date".',
        );
      } else if (intlName === "NumberFormat") {
        record(
          "no-direct-intl-number-format",
          node,
          'Direct Intl.NumberFormat is banned in frontend code. Use centralized helpers from "@/utils/money".',
        );
      }
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      BANNED_LOCALE_METHODS.has(node.expression.name.text)
    ) {
      record(
        "no-direct-locale-string",
        node,
        `Direct .${node.expression.name.text}() is banned in frontend code. Use centralized helpers from "@/utils/date" or "@/utils/money".`,
      );
    }

    if (
      isUiComponentFile &&
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "slice" &&
      node.arguments.length === 2 &&
      ts.isNumericLiteral(node.arguments[0]) &&
      node.arguments[0].text === "0" &&
      ts.isNumericLiteral(node.arguments[1]) &&
      node.arguments[1].text === "10"
    ) {
      record(
        "no-iso-date-slice",
        node,
        'Direct .slice(0, 10) ISO date truncation is banned in UI files. Use centralized helpers from "@/utils/date".',
      );
    }

    ts.forEachChild(node, walk);
  };

  walk(sf);
}

export function auditCentralizedFormatters(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const scanDirs = [
    path.join(resolvedRoot, "src", "app"),
    path.join(resolvedRoot, "src", "components"),
  ];
  const hooksDir = path.join(resolvedRoot, "src", "hooks");
  if (fs.existsSync(hooksDir)) {
    scanDirs.push(hooksDir);
  }

  const targetFiles = scanDirs
    .flatMap((dir) => walkSourceFiles(dir))
    .filter((absPath) => {
      const rel = toPosixRel(resolvedRoot, absPath);
      return !rel.startsWith("src/app/api/");
    })
    .sort();

  const violations = [];
  const addViolation = (ruleId, file, line, column, snippet, message) => {
    violations.push({ ruleId, file, line, column, snippet, message });
  };

  for (const absPath of targetFiles) {
    const rel = toPosixRel(resolvedRoot, absPath);
    checkFile(absPath, rel, addViolation);
  }

  violations.sort((a, b) => {
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    if (a.line !== b.line) return a.line - b.line;
    return a.column - b.column;
  });

  const summaryByRule = {};
  for (const v of violations) {
    summaryByRule[v.ruleId] = (summaryByRule[v.ruleId] ?? 0) + 1;
  }

  return {
    ok: violations.length === 0,
    filesScanned: targetFiles.length,
    totalViolations: violations.length,
    summaryByRule,
    violations,
  };
}

function main() {
  const args = process.argv.slice(2);
  let root = process.cwd();
  let json = false;
  let verbose = false;
  for (const arg of args) {
    if (arg === "--json") json = true;
    else if (arg === "--verbose") verbose = true;
    else if (arg.startsWith("--root=")) root = path.resolve(arg.slice(7));
  }

  const result = auditCentralizedFormatters(root);
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `[tier1:centralized-formatters] PASS — scanned ${result.filesScanned} file(s) with 0 formatter violations.`,
    );
  } else {
    console.log(
      `[tier1:centralized-formatters] FAIL — ${result.totalViolations} violation(s):\n`,
    );
    const max = verbose ? Infinity : 80;
    for (const v of result.violations.slice(0, max)) {
      console.log(`  - ${v.file}:${v.line}:${v.column} [${v.ruleId}] ${v.snippet}`);
    }
    if (result.violations.length > max) {
      console.log(`  ... and ${result.violations.length - max} more`);
    }
  }
  process.exit(result.ok ? 0 : 1);
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isEntrypoint) {
  main();
}
