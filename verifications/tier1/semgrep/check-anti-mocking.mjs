#!/usr/bin/env node
/**
 * verifications/tier1/semgrep/check-anti-mocking.mjs
 *
 * Zero-dependency empirical anti-over-mocking & anti-tautology guard scanning
 * `tests/**\/*.test.{ts,tsx}`.
 *
 * Calibrated against Hora & Robbes (2025): coding agents add mocks in ~36% of
 * test commits vs ~26% for human developers.
 *
 * Exports:
 *   - analyzeTestFile(filePath, content)
 *   - auditTestSuite(rootDir)
 *
 * CLI usage:
 *   node verifications/tier1/semgrep/check-anti-mocking.mjs [--root=.] [--json] [--fail-on-violation]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const BENCHMARK_HUMAN_MOCK_RATIO = 0.26;
const BENCHMARK_AGENT_MOCK_RATIO = 0.36;

const FOCUSED_TEST_RE = /(?:\.only(?:\.\w+)?|\b(?:fit|fdescribe))\s*\(/g;
const SKIPPED_TEST_RE =
  /\b(?:(?:describe|it|test)\.(?:skip|fixme|todo)|(?:describe|it|test)\.skipIf\s*\(\s*true\s*\)|xit|xdescribe|xtest)\s*\(/g;
const TEST_BLOCK_RE =
  /\b(?:it|test)(?:\.(?:each|concurrent|sequential|for))?\s*\(/g;
const ASSERTION_CALL_RE = /\b(?:expect|assert|expectTypeOf)\w*\s*\(/;
const MOCK_CALL_RE =
  /\b(?:vi\.(?:mock|doMock|spyOn|stubGlobal)|jest\.(?:mock|doMock|spyOn)|(?:page|context)\.route|setupServer|(?:http|rest)\.(?:get|post|put|patch|delete))\s*\(/g;
const FETCH_MOCK_RE =
  /\bvi\.(?:spyOn\s*\(\s*(?:globalThis|window)\s*,\s*["']fetch["']|stubGlobal\s*\(\s*["']fetch["'])|\b(?:globalThis|window)\.fetch\s*=/;
const STATUS_200_RE = /\bstatus\s*:\s*200\b/;
const API_URL_IN_TEST_RE = /\/api\/[a-z0-9/_-]+/i;
const HANDLES_404_CONTRACT_RE =
  /\bRECORD_NOT_FOUND\b|\bstatus\s*:\s*404\b|\bemptyCollectionResponse\b/;
const E2E_ERROR_GUARD_SPEC_RE =
  /^(?:\.\/|\.\.\/)+helpers\/error-guard(?:\.ts)?$/;
const TAUTOLOGY_RE =
  /\bexpect\s*\(\s*(?:(true|false|null|undefined|-?\d+(?:\.\d+)?|[A-Za-z_$][A-Za-z0-9_$]*)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)|true\s*\)\s*\.\s*toBeTruthy\s*\(\s*\)|false\s*\)\s*\.\s*toBeFalsy\s*\(\s*\)|null\s*\)\s*\.\s*toBeNull\s*\(\s*\)|undefined\s*\)\s*\.\s*toBeUndefined\s*\(\s*\))/g;
const DISABLED_VERIFICATION_RE =
  /\bexpect\.assertions\s*\(\s*0\s*\)|\b(?:vi|jest)\.(?:stubGlobal|spyOn)\s*\(\s*(?:globalThis\s*,\s*)?["']expect["']|\bObject\.defineProperty\s*\(\s*(?:globalThis|window)\s*,\s*["']expect["']|\bvi\.mock\s*\(\s*["']vitest["']|anti-mock-disable/g;

function getScriptKind(filePath) {
  const ext = path.extname(String(filePath)).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".ts") return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

/**
 * Uses the TypeScript scanner (handles regex literals, JSX, templates, comments)
 * to produce comment-stripped and comment+string-masked copies with preserved offsets.
 */
function scanTestSource(filePath, content) {
  const sourceFile = ts.createSourceFile(
    String(filePath),
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(filePath),
  );
  const charsNoComments = content.split("");
  const charsMasked = content.split("");
  const maskRange = (arr, start, end) => {
    for (let i = start; i < end && i < arr.length; i += 1) {
      if (arr[i] !== "\n" && arr[i] !== "\r") arr[i] = " ";
    }
  };
  const maskComments = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      maskRange(charsNoComments, r.pos, r.end);
      maskRange(charsMasked, r.pos, r.end);
    }
  };
  function walk(node) {
    maskComments(ts.getLeadingCommentRanges(content, node.pos));
    maskComments(ts.getTrailingCommentRanges(content, node.end));
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      maskRange(charsMasked, node.getStart(sourceFile), node.getEnd());
    }
    ts.forEachChild(node, walk);
  }
  walk(sourceFile);
  if (sourceFile.endOfFileToken) {
    maskComments(
      ts.getLeadingCommentRanges(content, sourceFile.endOfFileToken.pos),
    );
  }
  return {
    sourceFile,
    codeNoComments: charsNoComments.join(""),
    codeMasked: charsMasked.join(""),
  };
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

/**
 * Analyzes a single test file for hard anti-tautology/anti-gaming violations
 * and advisory mock-density metrics.
 *
 * @param {string} filePath
 * @param {string} content
 */
export function analyzeTestFile(filePath, content, options = {}) {
  const strict = Boolean(options?.strict);
  const raw = typeof content === "string" ? content : "";
  const {
    sourceFile,
    codeNoComments,
    codeMasked: code,
  } = scanTestSource(filePath, raw);
  const violations = [];
  const warnings = [];

  // 1. Hard violation: .only( / fit( / fdescribe( left in test files
  FOCUSED_TEST_RE.lastIndex = 0;
  let m;
  while ((m = FOCUSED_TEST_RE.exec(code)) !== null) {
    violations.push({
      file: filePath,
      line: lineNumberAt(code, m.index),
      rule: "no-focused-test",
      severity: "error",
      message: `Focused test directive "${m[0].trim()}" skips sibling tests and is forbidden.`,
    });
  }

  // 2. Hard violation: tautological assertions like expect(true).toBe(true), expect(1).toBe(1), expect("a").toBe("a")
  TAUTOLOGY_RE.lastIndex = 0;
  while ((m = TAUTOLOGY_RE.exec(code)) !== null) {
    violations.push({
      file: filePath,
      line: lineNumberAt(code, m.index),
      rule: "no-tautological-assertion",
      severity: "error",
      message: `Tautological assertion "${m[0].trim()}" proves nothing about system behavior.`,
    });
  }

  // 2b. AST string-literal tautology check (codeMasked blanks string literals before regex)
  const inspectStringTautologies = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isCallExpression(node.expression.expression) &&
      ts.isIdentifier(node.expression.expression.expression) &&
      node.expression.expression.expression.text === "expect" &&
      node.expression.expression.arguments.length === 1 &&
      node.arguments.length === 1
    ) {
      const matcher = node.expression.name.text;
      const lhs = node.expression.expression.arguments[0];
      const rhs = node.arguments[0];
      if (
        (matcher === "toBe" ||
          matcher === "toEqual" ||
          matcher === "toStrictEqual") &&
        (ts.isStringLiteral(lhs) || ts.isNoSubstitutionTemplateLiteral(lhs)) &&
        (ts.isStringLiteral(rhs) || ts.isNoSubstitutionTemplateLiteral(rhs)) &&
        lhs.text === rhs.text
      ) {
        violations.push({
          file: filePath,
          line:
            sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
              .line + 1,
          rule: "no-tautological-assertion",
          severity: "error",
          message: `Tautological string assertion "${node.getText(sourceFile)}" proves nothing about system behavior.`,
        });
      }
    }
    ts.forEachChild(node, inspectStringTautologies);
  };
  inspectStringTautologies(sourceFile);

  // 3. Hard violation: disabled/bypassed verification checks
  DISABLED_VERIFICATION_RE.lastIndex = 0;
  while ((m = DISABLED_VERIFICATION_RE.exec(raw)) !== null) {
    violations.push({
      file: filePath,
      line: lineNumberAt(raw, m.index),
      rule: "no-disabled-verification",
      severity: "error",
      message: `Verification bypass pattern "${m[0].trim()}" is forbidden in test suites.`,
    });
  }

  // 4. Hard violation: ceremony test cases with it()/test() callbacks that have zero expect()/assert() calls
  const testBlocks = code.match(TEST_BLOCK_RE) || [];
  let perTestEmptyCount = 0;
  let firstEmptyTestLine = 1;
  function isTestCallExpr(expr) {
    if (ts.isIdentifier(expr) && (expr.text === "it" || expr.text === "test")) {
      return true;
    }
    // it.concurrent(...), test.sequential(...)
    if (
      ts.isPropertyAccessExpression(expr) &&
      ts.isIdentifier(expr.expression) &&
      (expr.expression.text === "it" || expr.expression.text === "test") &&
      (expr.name.text === "concurrent" || expr.name.text === "sequential")
    ) {
      return true;
    }
    // it.each([...])("name", cb) / test.for([...])("name", cb)
    if (
      ts.isCallExpression(expr) &&
      ts.isPropertyAccessExpression(expr.expression) &&
      ts.isIdentifier(expr.expression.expression) &&
      (expr.expression.expression.text === "it" ||
        expr.expression.expression.text === "test") &&
      (expr.expression.name.text === "each" ||
        expr.expression.name.text === "for")
    ) {
      return true;
    }
    return false;
  }

  let conditionalOnlyAssertionCount = 0;
  let firstConditionalAssertionLine = 1;

  function blockHasUnconditionalAssertion(bodyNode) {
    if (!bodyNode) return false;
    if (!ts.isBlock(bodyNode)) {
      const exprSlice = code.slice(
        bodyNode.getStart(sourceFile),
        bodyNode.getEnd(),
      );
      return ASSERTION_CALL_RE.test(exprSlice);
    }
    let seenEarlyReturn = false;
    for (const stmt of bodyNode.statements) {
      if (ts.isReturnStatement(stmt)) {
        const retSlice = code.slice(stmt.getStart(sourceFile), stmt.getEnd());
        if (!seenEarlyReturn && ASSERTION_CALL_RE.test(retSlice)) return true;
        seenEarlyReturn = true;
        continue;
      }
      if (seenEarlyReturn) continue;
      if (ts.isTryStatement(stmt)) {
        if (stmt.catchClause) {
          let catchThrows = false;
          const findThrow = (n) => {
            if (catchThrows) return;
            if (ts.isThrowStatement(n)) catchThrows = true;
            else if (!ts.isFunctionLike(n)) ts.forEachChild(n, findThrow);
          };
          findThrow(stmt.catchClause.block);
          if (!catchThrows) {
            continue; // Assertions inside try { ... } catch {} without rethrow are swallowed
          }
        }
      }
      if (ts.isIfStatement(stmt) || ts.isSwitchStatement(stmt)) {
        // Check if this if-statement is an early-return guard (`if (!env) return;`)
        let hasReturn = false;
        const findRet = (n) => {
          if (hasReturn) return;
          if (ts.isReturnStatement(n)) hasReturn = true;
          else if (!ts.isFunctionLike(n)) ts.forEachChild(n, findRet);
        };
        findRet(stmt.thenStatement || stmt);
        if (hasReturn) {
          seenEarlyReturn = true;
        }
        continue;
      }
      // Top-level unconditional statement (not an if/switch, not after an early return)
      const stmtSlice = code.slice(stmt.getStart(sourceFile), stmt.getEnd());
      if (ASSERTION_CALL_RE.test(stmtSlice)) {
        return true;
      }
    }
    return false;
  }

  function inspectTestCallbacks(node) {
    if (
      ts.isCallExpression(node) &&
      isTestCallExpr(node.expression) &&
      node.arguments.length >= 2
    ) {
      const cb = node.arguments[1];
      if (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) {
        const bodySlice = code.slice(cb.getStart(sourceFile), cb.getEnd());
        if (!ASSERTION_CALL_RE.test(bodySlice)) {
          perTestEmptyCount += 1;
          if (perTestEmptyCount === 1) {
            firstEmptyTestLine =
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1;
          }
        } else if (!blockHasUnconditionalAssertion(cb.body)) {
          conditionalOnlyAssertionCount += 1;
          if (conditionalOnlyAssertionCount === 1) {
            firstConditionalAssertionLine =
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1;
          }
        }
      }
    }
    ts.forEachChild(node, inspectTestCallbacks);
  }
  inspectTestCallbacks(sourceFile);

  if (perTestEmptyCount > 0) {
    violations.push({
      file: filePath,
      line: firstEmptyTestLine,
      rule: "no-zero-assertion-test",
      severity: "error",
      message: `Test file contains ${perTestEmptyCount} test case(s) with zero expect()/assert() assertions (ceremony test).`,
    });
  } else {
    const hasAnyAssertion = ASSERTION_CALL_RE.test(code);
    if (testBlocks.length > 0 && !hasAnyAssertion) {
      violations.push({
        file: filePath,
        line: 1,
        rule: "no-zero-assertion-test",
        severity: "error",
        message: `Test file defines ${testBlocks.length} test case(s) with zero expect()/assert() assertions (ceremony test).`,
      });
    }
  }

  if (conditionalOnlyAssertionCount > 0) {
    violations.push({
      file: filePath,
      line: firstConditionalAssertionLine,
      rule: "no-conditional-only-assertions",
      severity: "error",
      message: `Test file contains ${conditionalOnlyAssertionCount} test case(s) whose expect()/assert() calls only execute conditionally or after an early return.`,
    });
  }

  // 5. Advisory metrics: mock usage & .skip() counts
  const mockMatches = code.match(MOCK_CALL_RE) || [];
  const skipMatches = code.match(SKIPPED_TEST_RE) || [];

  if (skipMatches.length > 0) {
    const entry = {
      file: filePath,
      line: 1,
      rule: strict ? "no-skipped-tests" : "advisory-skipped-tests",
      severity: strict ? "error" : "warn",
      message: `File contains ${skipMatches.length} skipped test/suite directive(s).`,
    };
    if (strict) violations.push(entry);
    else warnings.push(entry);
  }

  const isSetupFile = /(?:^|\/)tests\/setup(?:\/|[^/]*\.)/i.test(
    String(filePath).replace(/\\/g, "/"),
  );
  if (isSetupFile && mockMatches.length > 0) {
    violations.push({
      file: filePath,
      line: 1,
      rule: "no-global-mocks-in-setup",
      severity: "error",
      message: `Global setup file "${filePath}" contains ${mockMatches.length} vi.mock/vi.stubGlobal call(s); global test-suite mocking in setup files is forbidden.`,
    });
  } else if (mockMatches.length >= 6) {
    violations.push({
      file: filePath,
      line: 1,
      rule: "max-mock-density-per-file",
      severity: "error",
      message: `File contains ${mockMatches.length} vi.mock/vi.spyOn calls (max allowed: 5); split tests or test real pure modules/contracts instead of over-mocking.`,
    });
  }

  // Negated literal tautology: expect(true).not.toBe(false), expect(1).not.toEqual(2), etc.
  const NEGATED_LITERAL_TAUTOLOGY_RE =
    /\bexpect\s*\(\s*(?:true|false|null|undefined|-?\d+(?:\.\d+)?|"[^"]*"|'[^']*')\s*\)\s*\.not\.(?:toBe|toEqual|toStrictEqual)\s*\(\s*(?:true|false|null|undefined|-?\d+(?:\.\d+)?|"[^"]*"|'[^']*')\s*\)/g;
  for (const tm of code.matchAll(NEGATED_LITERAL_TAUTOLOGY_RE)) {
    violations.push({
      file: filePath,
      line: lineNumberAt(code, tm.index ?? 0),
      rule: "no-tautological-assertion",
      severity: "error",
      message:
        "Tautological negated literal assertion (e.g. expect(true).not.toBe(false)) proves nothing.",
    });
  }

  // 6. Hard violation: E2E specs must import the shared error-guard fixture (AST-verified, immune to comments)
  const normalizedPath = String(filePath).replace(/\\/g, "/");
  const isE2ESpec =
    normalizedPath.startsWith("tests/e2e/") &&
    /\.spec\.ts$/.test(normalizedPath);
  let hasErrorGuardImport = false;
  if (isE2ESpec) {
    for (const stmt of sourceFile.statements) {
      if (
        ts.isImportDeclaration(stmt) &&
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        E2E_ERROR_GUARD_SPEC_RE.test(stmt.moduleSpecifier.text)
      ) {
        hasErrorGuardImport = true;
        break;
      }
    }
  }
  if (isE2ESpec && !hasErrorGuardImport) {
    violations.push({
      file: filePath,
      line: 1,
      rule: "e2e-must-use-error-guard",
      severity: "error",
      message: `E2E spec must import test/expect from "./helpers/error-guard" so uncaught pageerror, console.error, unexpected >=400 API responses, and error banners fail tests automatically.`,
    });
  }

  // 7. Hard violation: UI tests mocking GET fetch with `status: 200` on 404-for-empty API endpoints
  //    without testing `404 RECORD_NOT_FOUND` (evaluated on comment-stripped code).
  //    Only exempt mutation-only tests (POST/PUT/PATCH/DELETE) that do not hit 404-for-empty GET routes
  //    (e.g. auth-only POST tests), so mixed GET+POST UI tests remain enforced.
  const isUiTest = /\.test\.tsx$/.test(normalizedPath);
  const EMPTY_404_GET_API_URL_RE =
    /\/api\/(?:expenses|groups|settlements|reminders|notifications|audit-logs|billing-cycles|search|realtime\/events|fx|report-templates|settings\/(?:handles|sessions|user)|group-members|group-invites|receipts|account\/status|shell)\b/i;
  const hasMutatingMethodMock =
    /\bmethod\s*:\s*["'](?:POST|PUT|PATCH|DELETE)["']/i.test(codeNoComments);
  const hasExplicitGetMock = /\bmethod\s*:\s*["']GET["']/i.test(codeNoComments);
  const references404GetEndpoint =
    EMPTY_404_GET_API_URL_RE.test(codeNoComments);
  if (
    isUiTest &&
    FETCH_MOCK_RE.test(codeNoComments) &&
    API_URL_IN_TEST_RE.test(codeNoComments) &&
    STATUS_200_RE.test(codeNoComments) &&
    (!hasMutatingMethodMock ||
      hasExplicitGetMock ||
      references404GetEndpoint) &&
    !HANDLES_404_CONTRACT_RE.test(codeNoComments)
  ) {
    violations.push({
      file: filePath,
      line: 1,
      rule: "no-stale-empty-200-fetch-mock",
      severity: "error",
      message: `UI test mocks 404-for-empty API fetch with status 200 without testing the backend 404 RECORD_NOT_FOUND contract; add 404 RECORD_NOT_FOUND coverage or use an empty-404 response helper.`,
    });
  }

  // 8. Hard violation: tests must not assert non-zero Tier 1 whitelist/allowlist/baseline exemptions
  const WHITELIST_PROP_RE =
    /\b(?:(?:allowlist|whitelist)(?!Errors\b|Violations\b|ActionTypes\b)\w*\.entries|allowlisted(?!ActionTypes\b)\b|baselinedFindings|temporary_\w*baseline\w*|permanent_\w*exceptions?\w*|maxTotalCount)\b/i;
  function inspectWhitelistAssertions(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isCallExpression(node.expression.expression) &&
      ts.isIdentifier(node.expression.expression.expression) &&
      node.expression.expression.expression.text === "expect" &&
      node.expression.expression.arguments.length >= 1 &&
      node.arguments.length >= 1
    ) {
      const matcher = node.expression.name.text;
      const subjectText =
        node.expression.expression.arguments[0].getText(sourceFile);
      const expectedArg = node.arguments[0];
      if (
        WHITELIST_PROP_RE.test(subjectText) &&
        ts.isNumericLiteral(expectedArg)
      ) {
        const expectedNum = Number(expectedArg.text);
        const requiresNonZero =
          ((matcher === "toBe" ||
            matcher === "toEqual" ||
            matcher === "toStrictEqual" ||
            matcher === "toHaveLength" ||
            matcher === "toBeGreaterThanOrEqual") &&
            expectedNum > 0) ||
          (matcher === "toBeGreaterThan" && expectedNum >= 0);
        if (requiresNonZero) {
          violations.push({
            file: filePath,
            line:
              sourceFile.getLineAndCharacterOfPosition(
                node.getStart(sourceFile),
              ).line + 1,
            rule: "no-whitelist-assertion-in-test",
            severity: "error",
            message: `Test asserts non-zero whitelist/allowlist/baseline count ("expect(${subjectText}).${matcher}(${expectedArg.text})"); whitelists are forbidden in Tier 1.`,
          });
        }
      }
    }
    ts.forEachChild(node, inspectWhitelistAssertions);
  }
  inspectWhitelistAssertions(sourceFile);

  return {
    file: filePath,
    testCount: testBlocks.length,
    mockCalls: mockMatches.length,
    usesMocks: mockMatches.length > 0,
    skipCount: skipMatches.length,
    violations,
    warnings,
  };
}

function collectTestFiles(dir, pattern = /\.test\.(?:ts|tsx)$/) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTestFiles(fullPath, pattern));
    } else if (entry.isFile() && pattern.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Audits all `tests/**\/*.test.{ts,tsx}` and `e2e/**\/*.spec.ts` files under `rootDir`.
 *
 * @param {string} [rootDir]
 */
export function auditTestSuite(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const testsDir = path.join(root, "tests");
  const e2eDir = path.join(root, "tests", "e2e");
  const srcDir = path.join(root, "src");
  const helpersDir = path.join(root, "tests", "helpers");
  const fixturesDir = path.join(root, "tests", "fixtures");
  const setupFiles = fs.existsSync(testsDir)
    ? fs
        .readdirSync(testsDir, { withFileTypes: true })
        .filter(
          (e) => e.isFile() && /^setup.*\.(?:ts|tsx|mts|mjs|js)$/.test(e.name),
        )
        .map((e) => path.join(testsDir, e.name))
    : [];
  const testFiles = Array.from(
    new Set([
      ...collectTestFiles(testsDir, /\.(?:ts|tsx|mts|mjs|js)$/),
      ...collectTestFiles(srcDir, /\.(?:test|spec)\.(?:ts|tsx)$/),
      ...collectTestFiles(e2eDir, /\.spec\.ts$/),
      ...collectTestFiles(helpersDir, /\.(?:ts|tsx)$/),
      ...collectTestFiles(fixturesDir, /\.(?:ts|tsx)$/),
      ...setupFiles,
    ]),
  ).sort();

  const fileReports = [];
  const allViolations = [];
  const allWarnings = [];
  let filesWithMocks = 0;
  let totalMockCalls = 0;
  let totalSkips = 0;
  let totalTests = 0;

  for (const fullPath of testFiles) {
    const relPath = path.relative(root, fullPath).replace(/\\/g, "/");
    const content = fs.readFileSync(fullPath, "utf8");
    const analysis = analyzeTestFile(relPath, content, options);
    fileReports.push(analysis);
    allViolations.push(...analysis.violations);
    allWarnings.push(...analysis.warnings);
    if (analysis.usesMocks) filesWithMocks += 1;
    totalMockCalls += analysis.mockCalls;
    totalSkips += analysis.skipCount;
    totalTests += analysis.testCount;
  }

  const totalFiles = testFiles.length;
  const mockFileRatio =
    totalFiles > 0 ? Number((filesWithMocks / totalFiles).toFixed(4)) : 0;

  if (totalFiles > 0 && mockFileRatio > BENCHMARK_AGENT_MOCK_RATIO) {
    allWarnings.push({
      file: "tests/",
      line: 1,
      rule: "suite-mock-density-above-agent-benchmark",
      severity: "warn",
      message: `Suite mock-file ratio is ${(mockFileRatio * 100).toFixed(1)}% (${filesWithMocks}/${totalFiles}), exceeding the 36% coding-agent over-mocking benchmark (human baseline: 26%).`,
    });
  }

  return {
    ok: allViolations.length === 0,
    rootDir: root,
    summary: {
      totalFiles,
      totalTests,
      filesWithMocks,
      totalMockCalls,
      mockFileRatio,
      totalSkips,
      benchmarks: {
        humanBaselineRatio: BENCHMARK_HUMAN_MOCK_RATIO,
        codingAgentRatio: BENCHMARK_AGENT_MOCK_RATIO,
      },
    },
    errors: allViolations.length,
    warnings: allWarnings.length,
    violations: allViolations,
    advisories: allWarnings,
    files: fileReports,
  };
}

function main() {
  const argv = process.argv.slice(2);
  let rootDir = process.cwd();
  let json = false;
  let failOnViolation = false;
  let strict = process.env.CI === "true";

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "--strict") strict = true;
    else if (arg === "--no-strict") strict = false;
    else if (arg === "--fail-on-violation") failOnViolation = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }

  const report = auditTestSuite(rootDir, { strict });

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const pct = (report.summary.mockFileRatio * 100).toFixed(1);
    console.log(
      `[tier1:anti-mocking] Audited ${report.summary.totalFiles} test file(s) (${report.summary.totalTests} tests): ${report.errors} error(s), ${report.warnings} advisory warning(s).`,
    );
    console.log(
      `  Mock density: ${report.summary.filesWithMocks}/${report.summary.totalFiles} files (${pct}%) | ${report.summary.totalMockCalls} mock call(s) | ${report.summary.totalSkips} skip(s) (benchmarks: human 26%, agent 36%).`,
    );
    for (const v of report.violations) {
      console.log(`  [ERROR] ${v.file}:${v.line} (${v.rule}) ${v.message}`);
    }
    for (const w of report.advisories) {
      console.log(`  [WARN]  ${w.file}:${w.line} (${w.rule}) ${w.message}`);
    }
  }

  const shouldFail =
    report.errors > 0 || (failOnViolation && report.violations.length > 0);
  process.exit(shouldFail ? 1 : 0);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
