#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-no-use-effect.mjs
 *
 * Deterministic Tier 1 AST guard that strictly bans `useEffect`,
 * `useLayoutEffect`, and `useInsertionEffect` across every application source
 * file under `src/` (pages, components, hooks, layouts, libs, utils,
 * controllers, services) with zero exemptions or allowlists.
 *
 * Uses TypeScript's Compiler API (already installed in devDependencies) so
 * comments and ordinary string literals do not produce false positives, while
 * catching:
 *   - `useEffect(...)` / `useLayoutEffect(...)` / `useInsertionEffect(...)` calls (and aliased imports / destructured aliases)
 *   - `React.useEffect(...)` / `*.useLayoutEffect(...)` / `*["useInsertionEffect"](...)`
 *   - `import { useEffect } from "react"` and `import { useLayoutEffect as fx } from ...`
 *   - `export { useEffect } from ...`
 *   - `const { useEffect } = React` / `const { useLayoutEffect: fx } = require("react")`
 *   - `require("react").useInsertionEffect`
 *
 * Exports:
 *   - auditNoUseEffect(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-no-use-effect.mjs [--root=.] [--json] [--verbose] [--changed-only] [--files=<f1,f2>] [--path=<p1,p2>]
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const BANNED_HOOKS = new Set([
  "useEffect",
  "useLayoutEffect",
  "useInsertionEffect",
]);

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
]);

const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  "out",
  "build",
  "coverage",
  ".stryker-tmp",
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
      !entry.name.endsWith(".d.ts")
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

function isPropertyAccessBannedHook(expr) {
  if (
    ts.isPropertyAccessExpression(expr) &&
    BANNED_HOOKS.has(expr.name.text)
  ) {
    return true;
  }
  if (
    ts.isElementAccessExpression(expr) &&
    expr.argumentExpression &&
    ts.isStringLiteral(expr.argumentExpression) &&
    BANNED_HOOKS.has(expr.argumentExpression.text)
  ) {
    return true;
  }
  return false;
}

function isRequireReactCall(node) {
  return (
    node &&
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "require" &&
    node.arguments.length === 1 &&
    ts.isStringLiteral(node.arguments[0]) &&
    (node.arguments[0].text === "react" ||
      node.arguments[0].text.startsWith("react/"))
  );
}

function detectGitChangedFiles(rootDir) {
  const files = new Set();
  try {
    const diffOut = execFileSync("git", ["diff", "--name-only", "HEAD"], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const line of diffOut.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) files.add(trimmed.replace(/\\/g, "/"));
    }
  } catch {
    // Ignore if git is unavailable or no HEAD exists
  }
  try {
    const untrackedOut = execFileSync(
      "git",
      ["ls-files", "--others", "--exclude-standard"],
      {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    for (const line of untrackedOut.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) files.add(trimmed.replace(/\\/g, "/"));
    }
  } catch {
    // Ignore if git is unavailable
  }
  return Array.from(files).sort();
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

  const localAliases = new Map([
    ["useEffect", "useEffect"],
    ["useLayoutEffect", "useLayoutEffect"],
    ["useInsertionEffect", "useInsertionEffect"],
  ]);
  const reportedNodes = new Set();

  const record = (ruleId, node, message) => {
    if (reportedNodes.has(node)) return;
    reportedNodes.add(node);
    const { line, column } = getLineAndCol(sf, node);
    const snippet = getSnippet(sourceLines, line);
    addViolation(ruleId, relPath, line, column, snippet, message);
  };

  // Pass 1: collect imports, re-exports, and destructured aliases of banned effect hooks.
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && stmt.importClause?.namedBindings) {
      const named = stmt.importClause.namedBindings;
      if (ts.isNamedImports(named)) {
        const spec = ts.isStringLiteral(stmt.moduleSpecifier)
          ? stmt.moduleSpecifier.text
          : "";
        for (const el of named.elements) {
          const importedName = (el.propertyName || el.name).text;
          const localName = el.name.text;
          if (BANNED_HOOKS.has(importedName)) {
            localAliases.set(localName, importedName);
            const aliasNote =
              localName !== importedName ? ` as "${localName}"` : "";
            record(
              "no-use-effect-import",
              el,
              `Importing "${importedName}"${aliasNote} from "${spec}" is strictly banned (zero exemptions).`,
            );
          }
        }
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      const spec =
        stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)
          ? stmt.moduleSpecifier.text
          : null;
      for (const el of stmt.exportClause.elements) {
        const exportedFrom = (el.propertyName || el.name).text;
        if (BANNED_HOOKS.has(exportedFrom)) {
          const fromNote = spec ? ` from "${spec}"` : "";
          record(
            "no-use-effect-import",
            el,
            `Re-exporting "${exportedFrom}"${fromNote} is strictly banned (zero exemptions).`,
          );
        }
      }
    }
  }

  const collectDestructuredAliases = (pattern, isReactRequire) => {
    if (!ts.isObjectBindingPattern(pattern)) return;
    for (const el of pattern.elements) {
      const propName = el.propertyName
        ? ts.isIdentifier(el.propertyName) ||
          ts.isStringLiteral(el.propertyName)
          ? el.propertyName.text
          : null
        : ts.isIdentifier(el.name)
          ? el.name.text
          : null;
      if (propName && BANNED_HOOKS.has(propName)) {
        if (ts.isIdentifier(el.name)) {
          localAliases.set(el.name.text, propName);
        }
        const sourceNote = isReactRequire
          ? ' from require("react")'
          : " via object destructuring";
        record(
          "no-use-effect-destructure",
          el,
          `Destructuring "${propName}"${sourceNote} is strictly banned (zero exemptions).`,
        );
      }
    }
  };

  // Pass 2: walk full AST for destructuring, calls, property/element access.
  const walk = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
      collectDestructuredAliases(node.name, isRequireReactCall(node.initializer));
    }

    if (
      ts.isParameter(node) &&
      ts.isObjectBindingPattern(node.name)
    ) {
      collectDestructuredAliases(node.name, false);
    }

    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      if (ts.isIdentifier(expr) && localAliases.has(expr.text)) {
        const hookName = localAliases.get(expr.text);
        const aliasNote =
          expr.text !== hookName ? ` (alias "${expr.text}")` : "";
        record(
          "no-use-effect-call",
          node,
          `Calling ${hookName}${aliasNote} is strictly banned across all source files (zero exemptions).`,
        );
        // Avoid double-reporting the callee expression
        reportedNodes.add(expr);
      } else if (isPropertyAccessBannedHook(expr)) {
        record(
          "no-use-effect-call",
          node,
          `Calling "${expr.getText(sf)}" is strictly banned across all source files (zero exemptions).`,
        );
        reportedNodes.add(expr);
      }
    } else if (isPropertyAccessBannedHook(node)) {
      // Skip if parent is a CallExpression that already reported this access
      if (
        !(ts.isCallExpression(node.parent) && node.parent.expression === node)
      ) {
        record(
          "no-use-effect-reference",
          node,
          `Referencing "${node.getText(sf)}" is strictly banned across all source files (zero exemptions).`,
        );
      }
    }

    ts.forEachChild(node, walk);
  };

  walk(sf);
}

function matchesPathPrefix(fileRel, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  const norm = fileRel.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((p) => norm.startsWith(p));
}

export function auditNoUseEffect(rootDir = process.cwd(), options = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const srcDir = path.join(resolvedRoot, "src");
  const allAbsFiles = walkSourceFiles(srcDir).sort();

  const fileFilterSet =
    options.files && options.files.length > 0
      ? new Set(
          options.files.map((f) =>
            String(f).replace(/\\/g, "/").replace(/^\.\//, ""),
          ),
        )
      : null;

  const pathPrefixes =
    options.paths && options.paths.length > 0
      ? options.paths.map((p) =>
          String(p).replace(/\\/g, "/").replace(/^\.\//, ""),
        )
      : null;

  const targetFiles = allAbsFiles.filter((absPath) => {
    const rel = toPosixRel(resolvedRoot, absPath);
    if (fileFilterSet && !fileFilterSet.has(rel)) return false;
    if (pathPrefixes && !matchesPathPrefix(rel, pathPrefixes)) return false;
    return true;
  });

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

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    verbose: false,
    changedOnly: false,
    files: null,
    paths: null,
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg === "--changed-only") args.changedOnly = true;
    else if (arg.startsWith("--root=")) {
      args.root = path.resolve(arg.slice("--root=".length));
    } else if (arg.startsWith("--files=")) {
      args.files = arg
        .slice("--files=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--path=")) {
      args.paths = arg
        .slice("--path=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const files = args.changedOnly
    ? [
        ...new Set([
          ...(args.files ?? []),
          ...detectGitChangedFiles(args.root),
        ]),
      ]
    : args.files;

  const result = auditNoUseEffect(args.root, {
    files,
    paths: args.paths,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(
      `[tier1:no-use-effect] PASS — scanned ${result.filesScanned} file(s) with 0 useEffect/useLayoutEffect/useInsertionEffect violations.`,
    );
  } else {
    const byRule = new Map();
    for (const v of result.violations) {
      const list = byRule.get(v.ruleId) ?? [];
      list.push(v);
      byRule.set(v.ruleId, list);
    }
    console.log(
      `[tier1:no-use-effect] FAIL — ${result.totalViolations} violation(s) across ${byRule.size} rule(s):\n`,
    );
    const maxPerRule = args.verbose ? Infinity : 25;
    for (const [ruleId, list] of byRule.entries()) {
      console.log(`  [${ruleId}] (${list.length})`);
      for (const v of list.slice(0, maxPerRule)) {
        const snippetPart = v.snippet ? ` | ${v.snippet}` : "";
        console.log(
          `    - ${v.file}:${v.line}:${v.column} — ${v.message}${snippetPart}`,
        );
      }
      if (list.length > maxPerRule) {
        console.log(
          `    ... and ${list.length - maxPerRule} more (run with --verbose to list all)`,
        );
      }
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
