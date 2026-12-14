#!/usr/bin/env node
/**
 * verifications/tier1/semgrep/check-production-stubs.mjs
 *
 * Deterministic Tier 1 production-stub scanner for LedgerSplit.
 * Rejects agent half-baked markers ("for now", "for simplicity", "simplified",
 * "in a real implementation", "as a fallback", mocks/stubs outside test
 * directories, and newly introduced TODOs) while scoping "placeholder" strictly
 * to comments and non-JSX server files so React `<input placeholder="..." />`
 * attributes never trigger false positives.
 *
 * Exports:
 *   - isNonJsxServerFile(filePath, content)
 *   - analyzeProductionFileForStubs(filePath, content)
 *   - auditProductionStubs(rootDir)
 *
 * CLI usage:
 *   node verifications/tier1/semgrep/check-production-stubs.mjs [--root=.] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const JSX_EXTENSIONS = new Set([".tsx", ".jsx"]);
const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  "out",
  "build",
  "coverage",
  ".git",
  ".verification",
  "_trusted_verifications",
  "__tests__",
  "__mocks__",
]);

const TEST_FILE_RE = /\.(?:test|spec)\.(?:ts|tsx|js|jsx|mjs|cjs)$/i;

const TEST_MOCK_MODULES = new Set([
  "vitest",
  "jest",
  "@jest/globals",
  "sinon",
  "msw",
  "nock",
  "@faker-js/faker",
  "testdouble",
]);

const TEST_MOCK_CALL_METHODS = new Set([
  "mock",
  "doMock",
  "fn",
  "spyOn",
  "stubGlobal",
  "stubEnv",
]);

const MOCK_IDENTIFIER_RE =
  /^(?:mock[A-Z]\w*|stub[A-Z]\w*|createMock\w*|createStub\w*|fake[A-Z]\w*Data|mockData|stubData|fakeData|mockClient|stubClient|__mock\w*)$/;

const MOCK_COMMENT_RE =
  /\b(?:mock|stub)\s+(?:implementation|response|data|client|service|handler|endpoint|user|session|auth|backend|api)\b/i;

const COMMENT_GENERAL_RULES = [
  {
    id: "stub-for-now",
    pattern: /\bfor\s+now\b/i,
    label: 'Half-baked marker "for now"',
  },
  {
    id: "stub-for-simplicity",
    pattern: /\bfor\s+simplicity\b/i,
    label: 'Half-baked marker "for simplicity"',
  },
  {
    id: "stub-simplified",
    // Allow canonical LedgerSplit Debt Simplification domain terminology ("simplified debts", "simplified transfers")
    pattern:
      /\bsimplified\b(?!\s+(?:peer\s+balances?|transfers?|debts?|balances?)\b)/i,
    label: 'Half-baked marker "simplified"',
  },
  {
    id: "stub-in-a-real-implementation",
    pattern: /\bin\s+a\s+real\s+implementation\b/i,
    label: 'Half-baked marker "in a real implementation"',
  },
  {
    id: "stub-as-a-fallback",
    pattern: /\bas\s+a\s+fallback\b/i,
    label: 'Half-baked marker "as a fallback"',
  },
  {
    id: "stub-todo",
    pattern: /\b(?:TODO|FIXME|HACK|XXX)\b/i,
    label: 'Unresolved "TODO/FIXME/HACK" marker',
  },
  {
    id: "stub-not-implemented",
    pattern: /\bnot\s+implemented\b/i,
    label: 'Half-baked "not implemented" marker',
  },
  {
    id: "stub-placeholder",
    pattern: /\bplaceholder\b/i,
    label: 'Stub "placeholder" marker in comment',
  },
];

const STRING_GENERAL_RULES = [
  {
    id: "stub-for-now",
    pattern: /\bfor\s+now\b/i,
    label: 'Half-baked marker "for now"',
  },
  {
    id: "stub-for-simplicity",
    pattern: /\bfor\s+simplicity\b/i,
    label: 'Half-baked marker "for simplicity"',
  },
  {
    id: "stub-simplified",
    // Allow canonical LedgerSplit Debt Simplification UI copy ("Simplified Peer Balances", "simplified transfers")
    pattern:
      /\bsimplified\b(?!\s+(?:peer\s+balances?|transfers?|debts?|balances?)\b)/i,
    label: 'Half-baked marker "simplified"',
  },
  {
    id: "stub-in-a-real-implementation",
    pattern: /\bin\s+a\s+real\s+implementation\b/i,
    label: 'Half-baked marker "in a real implementation"',
  },
  {
    id: "stub-as-a-fallback",
    pattern: /\bas\s+a\s+fallback\b/i,
    label: 'Half-baked marker "as a fallback"',
  },
  {
    id: "stub-todo",
    pattern: /\bTODO\b/,
    label: 'Unresolved "TODO" marker',
  },
];

const PLACEHOLDER_RE = /\bplaceholder\b/i;

function getScriptKind(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".ts") return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function hasUseClientDirective(sourceFile) {
  for (const stmt of sourceFile.statements) {
    if (
      ts.isExpressionStatement(stmt) &&
      ts.isStringLiteral(stmt.expression)
    ) {
      if (stmt.expression.text === "use client") {
        return true;
      }
      continue;
    }
    break;
  }
  return false;
}

/**
 * Determines whether a relative POSIX file path is a non-JSX server file where
 * `"placeholder"` should be rejected even outside comments.
 *
 * @param {string} filePath
 * @param {ts.SourceFile | string} [sourceOrContent]
 * @returns {boolean}
 */
export function isNonJsxServerFile(filePath, sourceOrContent) {
  const rel = String(filePath).replace(/\\/g, "/");
  const ext = path.extname(rel).toLowerCase();
  if (JSX_EXTENSIONS.has(ext)) {
    return false;
  }

  // Explicitly mark files with `"use server"` directive as server files even inside UI route folders
  const hasUseServer =
    typeof sourceOrContent === "string"
      ? /^["']use server["']\s*;?/.test(
          sourceOrContent.replace(
            /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*/,
            "",
          ),
        )
      : Boolean(
          sourceOrContent &&
            sourceOrContent.statements?.some(
              (s) =>
                ts.isExpressionStatement(s) &&
                ts.isStringLiteral(s.expression) &&
                s.expression.text === "use server",
            ),
        );
  if (hasUseServer) {
    return true;
  }

  // Client UI component & Next.js App Router UI route directories (everything under src/app/
  // except src/app/api/ and server Route Handlers `route.ts`, without `"use server"`) are UI helper files.
  const isRouteHandler = /(?:^|\/)route\.(?:ts|js|mjs|cjs)$/i.test(rel);
  if (
    rel.startsWith("src/components/") ||
    (rel.startsWith("src/app/") && !rel.startsWith("src/app/api/") && !isRouteHandler)
  ) {
    return false;
  }

  if (typeof sourceOrContent === "string") {
    const stripped = sourceOrContent.replace(
      /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*/,
      "",
    );
    if (/^["']use client["']\s*;?/.test(stripped)) {
      return false;
    }
  } else if (sourceOrContent && hasUseClientDirective(sourceOrContent)) {
    return false;
  }

  return true;
}

function extractComments(sourceFile) {
  const seen = new Map();
  const fullText = sourceFile.getFullText();

  const recordRange = (pos, end) => {
    if (seen.has(pos)) return;
    const { line } = sourceFile.getLineAndCharacterOfPosition(pos);
    seen.set(pos, {
      pos,
      end,
      line: line + 1,
      text: fullText.slice(pos, end),
    });
  };

  const recordRanges = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      recordRange(r.pos, r.end);
    }
  };

  function walk(node) {
    recordRanges(ts.getLeadingCommentRanges(fullText, node.pos));
    recordRanges(ts.getTrailingCommentRanges(fullText, node.end));
    if (ts.isBlock(node) && node.statements.length === 0) {
      const openBracePos = node.getStart(sourceFile);
      recordRanges(ts.getLeadingCommentRanges(fullText, openBracePos + 1));
      recordRanges(ts.getTrailingCommentRanges(fullText, openBracePos + 1));
    }
    if (ts.isJsxExpression(node) && !node.expression) {
      const innerStart = node.getStart(sourceFile) + 1;
      recordRanges(ts.getLeadingCommentRanges(fullText, innerStart));
      recordRanges(ts.getTrailingCommentRanges(fullText, innerStart));
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  if (sourceFile.endOfFileToken) {
    recordRanges(
      ts.getLeadingCommentRanges(fullText, sourceFile.endOfFileToken.pos),
    );
  }

  return Array.from(seen.values()).sort((a, b) => a.pos - b.pos);
}

function lineAt(sourceFile, pos) {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

function isMockModuleSpecifier(specifier) {
  if (TEST_MOCK_MODULES.has(specifier)) return true;
  if (specifier.startsWith("msw/")) return true;
  return false;
}

/**
 * Analyzes a single production file under `src/` for agent half-baked markers,
 * mocks/stubs outside test directories, TODOs, and JSX-safe placeholder usage.
 *
 * @param {string} filePath Relative POSIX path
 * @param {string} content File source text
 */
export function analyzeProductionFileForStubs(filePath, content) {
  const normalizedPath = String(filePath).replace(/\\/g, "/");
  const text = typeof content === "string" ? content : "";
  const sourceFile = ts.createSourceFile(
    normalizedPath,
    text,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(normalizedPath),
  );

  const serverNonJsx = isNonJsxServerFile(normalizedPath, sourceFile);
  const violations = [];

  // 1. Scan all comments (including JSX {/* ... */} comments)
  const comments = extractComments(sourceFile);
  for (const comment of comments) {
    const preview = comment.text.replace(/\s+/g, " ").trim().slice(0, 100);
    for (const rule of COMMENT_GENERAL_RULES) {
      const match = rule.pattern.exec(comment.text);
      if (match) {
        violations.push({
          file: normalizedPath,
          line: comment.line,
          rule: rule.id,
          severity: "error",
          message: `${rule.label} detected in comment: ${preview}`,
        });
      }
    }
    if (MOCK_COMMENT_RE.test(comment.text)) {
      violations.push({
        file: normalizedPath,
        line: comment.line,
        rule: "stub-mock-in-production",
        severity: "error",
        message: `Mock/stub marker detected in production comment: ${preview}`,
      });
    }
  }

  // 2. Walk AST for string literals, JSX text, mock/stub imports/calls/declarations,
  //    and non-JSX server-file placeholder usage.
  function checkStringValue(node, value) {
    const line = lineAt(sourceFile, node.getStart(sourceFile));
    const preview = value.replace(/\s+/g, " ").trim().slice(0, 100);

    for (const rule of STRING_GENERAL_RULES) {
      if (rule.pattern.test(value)) {
        violations.push({
          file: normalizedPath,
          line,
          rule: rule.id,
          severity: "error",
          message: `${rule.label} detected in production string: "${preview}"`,
        });
      }
    }

    if (serverNonJsx && PLACEHOLDER_RE.test(value)) {
      violations.push({
        file: normalizedPath,
        line,
        rule: "stub-placeholder",
        severity: "error",
        message: `Stub "placeholder" string detected in non-JSX server file: "${preview}"`,
      });
    }
  }

  function checkDeclaredIdentifier(idNode) {
    if (!idNode || !ts.isIdentifier(idNode)) return;
    const name = idNode.text;
    const line = lineAt(sourceFile, idNode.getStart(sourceFile));

    if (MOCK_IDENTIFIER_RE.test(name)) {
      violations.push({
        file: normalizedPath,
        line,
        rule: "stub-mock-in-production",
        severity: "error",
        message: `Mock/stub identifier "${name}" is forbidden outside test directories.`,
      });
    }

    if (serverNonJsx && /placeholder/i.test(name)) {
      violations.push({
        file: normalizedPath,
        line,
        rule: "stub-placeholder",
        severity: "error",
        message: `Stub identifier "${name}" containing "placeholder" is forbidden in non-JSX server files.`,
      });
    }
  }

  function walk(node) {
    // Skip import/export module specifiers from prose marker scans, but check for test/mock imports
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      if (isMockModuleSpecifier(spec)) {
        violations.push({
          file: normalizedPath,
          line: lineAt(sourceFile, node.getStart(sourceFile)),
          rule: "stub-mock-in-production",
          severity: "error",
          message: `Test/mocking library import "${spec}" is forbidden in production code.`,
        });
      }
      return;
    }

    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const spec = node.moduleSpecifier.text;
      if (isMockModuleSpecifier(spec)) {
        violations.push({
          file: normalizedPath,
          line: lineAt(sourceFile, node.getStart(sourceFile)),
          rule: "stub-mock-in-production",
          severity: "error",
          message: `Test/mocking library re-export "${spec}" is forbidden in production code.`,
        });
      }
      return;
    }

    // Check dynamic import("vitest" | "msw" | ...)
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      isMockModuleSpecifier(node.arguments[0].text)
    ) {
      violations.push({
        file: normalizedPath,
        line: lineAt(sourceFile, node.getStart(sourceFile)),
        rule: "stub-mock-in-production",
        severity: "error",
        message: `Dynamic test/mocking import("${node.arguments[0].text}") is forbidden in production code.`,
      });
    }

    // Check require("vitest" | "sinon" | "msw")
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "require" &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0]) &&
      isMockModuleSpecifier(node.arguments[0].text)
    ) {
      violations.push({
        file: normalizedPath,
        line: lineAt(sourceFile, node.getStart(sourceFile)),
        rule: "stub-mock-in-production",
        severity: "error",
        message: `Test/mocking library require("${node.arguments[0].text}") is forbidden in production code.`,
      });
    }

    // Check vi.mock / vi.fn / vi.spyOn / jest.mock / jest.fn / jest.spyOn calls
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      (node.expression.expression.text === "vi" ||
        node.expression.expression.text === "jest") &&
      TEST_MOCK_CALL_METHODS.has(node.expression.name.text)
    ) {
      violations.push({
        file: normalizedPath,
        line: lineAt(sourceFile, node.getStart(sourceFile)),
        rule: "stub-mock-in-production",
        severity: "error",
        message: `Test mocking call "${node.expression.expression.text}.${node.expression.name.text}()" is forbidden outside test directories.`,
      });
    }

    // Check mock/stub/placeholder declarations (variables, functions, classes, methods, object properties)
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      checkDeclaredIdentifier(node.name);
    } else if (
      (ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isMethodDeclaration(node) ||
        ts.isPropertyAssignment(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    ) {
      checkDeclaredIdentifier(node.name);
    }

    // String & template literals
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      checkStringValue(node, node.text);
    } else if (ts.isJsxText(node)) {
      const trimmed = node.getText(sourceFile).trim();
      if (trimmed) {
        checkStringValue(node, trimmed);
      }
    }

    ts.forEachChild(node, walk);
  }

  walk(sourceFile);

  return {
    file: normalizedPath,
    isNonJsxServerFile: serverNonJsx,
    violations,
  };
}

function collectProductionFiles(rootDir) {
  const srcDir = path.join(rootDir, "src");
  const results = [];

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (
        entry.isFile() &&
        CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase()) &&
        !TEST_FILE_RE.test(entry.name)
      ) {
        results.push(fullPath);
      }
    }
  }

  walk(srcDir);
  return results;
}

/**
 * Audits all production files under `src/` for half-baked stub markers,
 * mocks/stubs outside test directories, TODOs, and JSX-safe placeholder usage.
 *
 * @param {string} [rootDir]
 */
export function auditProductionStubs(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const files = collectProductionFiles(root);
  const allViolations = [];

  for (const fullPath of files) {
    const relPath = path.relative(root, fullPath).replace(/\\/g, "/");
    const content = fs.readFileSync(fullPath, "utf8");
    const analysis = analyzeProductionFileForStubs(relPath, content);
    allViolations.push(...analysis.violations);
  }

  return {
    ok: allViolations.length === 0,
    rootDir: root,
    summary: {
      filesScanned: files.length,
      errors: allViolations.length,
    },
    violations: allViolations,
  };
}

function main() {
  const argv = process.argv.slice(2);
  let rootDir = process.cwd();
  let json = false;

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }

  const report = auditProductionStubs(rootDir);

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[tier1:production-stub-scan] Scanned ${report.summary.filesScanned} production file(s): ${report.summary.errors} error(s).`,
    );
    for (const v of report.violations) {
      console.log(`  [ERROR] ${v.file}:${v.line} (${v.rule}) ${v.message}`);
    }
  }

  process.exit(report.ok ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
