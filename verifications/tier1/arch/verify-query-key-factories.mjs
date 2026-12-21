#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-query-key-factories.mjs
 *
 * Deterministic Tier 1 AST guard enforcing centralized TanStack Query key
 * factories under `src/utils/query-keys.ts`:
 *
 *  - `no-inline-query-key`: Object literals with `queryKey: [...]` or
 *    `queryKey: <localConstArray>` are banned outside `src/utils/query-keys.ts`.
 *    Use typed key factories (e.g., `groupKeys`, `expenseKeys`, `reportKeys`,
 *    `fxKeys`, `searchKeys`).
 *  - `no-inline-query-client-key`: Positional inline array literals passed as
 *    the query key to `setQueryData([...])`, `getQueryData([...])`,
 *    `getQueryState([...])`, or `ensureQueryData([...])` are banned outside
 *    `src/utils/query-keys.ts`.
 *
 * Exports:
 *   - auditQueryKeyFactories(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-query-key-factories.mjs [--root=.] [--json] [--verbose]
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

const POSITIONAL_QUERY_KEY_METHODS = new Set([
  "getQueryData",
  "setQueryData",
  "getQueryState",
  "ensureQueryData",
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

function unwrapExpression(expr) {
  let current = expr;
  while (
    current &&
    (ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isParenthesizedExpression(current) ||
      ts.isNonNullExpression(current))
  ) {
    current = current.expression;
  }
  return current;
}

function isInlineArrayLiteral(expr) {
  const unwrapped = unwrapExpression(expr);
  return Boolean(unwrapped && ts.isArrayLiteralExpression(unwrapped));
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

  const record = (ruleId, node, message) => {
    const { line, column } = getLineAndCol(sf, node);
    addViolation(ruleId, relPath, line, column, getSnippet(sourceLines, line), message);
  };

  // Pass 1: collect local `const <name> = [...]` array literal declarations.
  const localConstArrays = new Set();
  const collectLocalArrays = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.parent) &&
      (node.parent.flags & ts.NodeFlags.Const) !== 0 &&
      isInlineArrayLiteral(node.initializer)
    ) {
      localConstArrays.add(node.name.text);
    }
    ts.forEachChild(node, collectLocalArrays);
  };
  collectLocalArrays(sf);

  // Pass 2: flag inline array literals and local const array identifiers in queryKey / query client methods.
  const walk = (node) => {
    if (ts.isPropertyAssignment(node)) {
      const propName =
        ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)
          ? node.name.text
          : null;
      if (propName === "queryKey") {
        const unwrapped = unwrapExpression(node.initializer);
        if (isInlineArrayLiteral(node.initializer)) {
          record(
            "no-inline-query-key",
            node,
            'Inline array literal in "queryKey" is banned outside src/utils/query-keys.ts. Use a typed key factory from @/utils/query-keys.',
          );
        } else if (
          unwrapped &&
          ts.isIdentifier(unwrapped) &&
          localConstArrays.has(unwrapped.text)
        ) {
          record(
            "no-inline-query-key",
            node,
            `Local array literal "${unwrapped.text}" passed to "queryKey" is banned outside src/utils/query-keys.ts. Use a typed key factory from @/utils/query-keys.`,
          );
        }
      }
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      POSITIONAL_QUERY_KEY_METHODS.has(node.expression.name.text) &&
      node.arguments.length >= 1 &&
      isInlineArrayLiteral(node.arguments[0])
    ) {
      record(
        "no-inline-query-client-key",
        node.arguments[0],
        `Inline array literal passed to "${node.expression.name.text}(...)" is banned. Use a typed key factory from @/utils/query-keys.`,
      );
    }

    ts.forEachChild(node, walk);
  };

  walk(sf);
}

export function auditQueryKeyFactories(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const scanDirs = [
    path.join(resolvedRoot, "src", "app"),
    path.join(resolvedRoot, "src", "components"),
  ];
  const hooksDir = path.join(resolvedRoot, "src", "hooks");
  if (fs.existsSync(hooksDir)) {
    scanDirs.push(hooksDir);
  }
  const targetFiles = scanDirs.flatMap((dir) => walkSourceFiles(dir)).sort();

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

  const result = auditQueryKeyFactories(root);
  if (json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `[tier1:query-key-factories] PASS — scanned ${result.filesScanned} file(s) with 0 inline queryKey violations.`,
    );
  } else {
    console.log(
      `[tier1:query-key-factories] FAIL — ${result.totalViolations} violation(s):\n`,
    );
    const max = verbose ? Infinity : 50;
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
