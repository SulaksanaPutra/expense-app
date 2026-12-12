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

const BENCHMARK_HUMAN_MOCK_RATIO = 0.26;
const BENCHMARK_AGENT_MOCK_RATIO = 0.36;

const FOCUSED_TEST_RE = /(?:\.only(?:\.\w+)?|\b(?:fit|fdescribe))\s*\(/g;
const SKIPPED_TEST_RE = /\b(?:describe|it|test)\.skip\s*\(/g;
const TEST_BLOCK_RE = /\b(?:it|test)\s*\(/g;
const ASSERTION_CALL_RE = /\b(?:expect|assert|expectTypeOf)\w*\s*\(/;
const MOCK_CALL_RE = /\bvi\.(?:mock|doMock|spyOn|stubGlobal)\s*\(/g;
const FETCH_MOCK_RE =
  /\bvi\.(?:spyOn\s*\(\s*(?:globalThis|window)\s*,\s*["']fetch["']|stubGlobal\s*\(\s*["']fetch["'])|\b(?:globalThis|window)\.fetch\s*=/;
const STATUS_200_RE = /\bstatus\s*:\s*200\b/;
const COLLECTION_URL_IN_TEST_RE =
  /\/api\/(?:expenses|reports\/expenses|settlements|reminders|notifications|search|groups|realtime\/events|fx)|\/(?:members|balances|debts|audit-logs|billing-cycles|cycle-summaries|invites|summary|revisions|adjustments|settings)\b/;
const HANDLES_404_CONTRACT_RE =
  /\bRECORD_NOT_FOUND\b|\bstatus\s*:\s*404\b|\bemptyCollectionResponse\b/;
const E2E_ERROR_GUARD_IMPORT_RE =
  /from\s+["'](?:\.\/|\.\.\/)+helpers\/error-guard(?:\.ts)?["']/;
const TAUTOLOGY_RE =
  /\bexpect\s*\(\s*(true|false|null|undefined|-?\d+(?:\.\d+)?)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/g;
const DISABLED_VERIFICATION_RE =
  /\bexpect\.assertions\s*\(\s*0\s*\)|\bvi\.stubGlobal\s*\(\s*["']expect["']|anti-mock-disable/g;

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") line += 1;
  }
  return line;
}

/**
 * Single-pass lexical scanner that masks JS/TS comments (`//`, `/* ... *\/`) and
 * string/template literal contents (`'...'`, `"..."`, `` `...` ``) with spaces
 * while preserving newlines and exact character offsets.
 *
 * @param {string} content
 * @returns {string}
 */
function maskCommentsAndStrings(content) {
  const len = content.length;
  let out = "";
  let i = 0;
  /** @type {number[]} */
  const templateBraceStack = [];

  while (i < len) {
    const ch = content[i];
    const next = content[i + 1];

    // Track brace nesting inside template literal `${...}` expressions
    if (templateBraceStack.length > 0) {
      if (ch === "{") {
        templateBraceStack[templateBraceStack.length - 1] += 1;
        out += ch;
        i += 1;
        continue;
      }
      if (ch === "}") {
        templateBraceStack[templateBraceStack.length - 1] -= 1;
        if (templateBraceStack[templateBraceStack.length - 1] === 0) {
          templateBraceStack.pop();
          out += ch;
          i += 1;
          // Resume scanning template literal body
          while (i < len) {
            const tc = content[i];
            const tn = content[i + 1];
            if (tc === "\\") {
              out += " ";
              i += 1;
              if (i < len) {
                out += content[i] === "\n" ? "\n" : " ";
                i += 1;
              }
              continue;
            }
            if (tc === "`") {
              out += "`";
              i += 1;
              break;
            }
            if (tc === "$" && tn === "{") {
              templateBraceStack.push(1);
              out += "${";
              i += 2;
              break;
            }
            out += tc === "\n" ? "\n" : " ";
            i += 1;
          }
          continue;
        }
        out += ch;
        i += 1;
        continue;
      }
    }

    // Line comment: // ...
    if (ch === "/" && next === "/") {
      out += "  ";
      i += 2;
      while (i < len && content[i] !== "\n") {
        out += " ";
        i += 1;
      }
      continue;
    }

    // Block comment: /* ... */
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len) {
        if (content[i] === "*" && content[i + 1] === "/") {
          out += "  ";
          i += 2;
          break;
        }
        out += content[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }

    // Single-quoted or double-quoted string literal
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += quote;
      i += 1;
      while (i < len) {
        const sc = content[i];
        if (sc === "\\") {
          out += " ";
          i += 1;
          if (i < len) {
            out += content[i] === "\n" ? "\n" : " ";
            i += 1;
          }
          continue;
        }
        if (sc === quote) {
          out += quote;
          i += 1;
          break;
        }
        if (sc === "\n") {
          out += "\n";
          i += 1;
          break;
        }
        out += " ";
        i += 1;
      }
      continue;
    }

    // Template literal: `...`
    if (ch === "`") {
      out += "`";
      i += 1;
      while (i < len) {
        const tc = content[i];
        const tn = content[i + 1];
        if (tc === "\\") {
          out += " ";
          i += 1;
          if (i < len) {
            out += content[i] === "\n" ? "\n" : " ";
            i += 1;
          }
          continue;
        }
        if (tc === "`") {
          out += "`";
          i += 1;
          break;
        }
        if (tc === "$" && tn === "{") {
          templateBraceStack.push(1);
          out += "${";
          i += 2;
          break;
        }
        out += tc === "\n" ? "\n" : " ";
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
 * Analyzes a single test file for hard anti-tautology/anti-gaming violations
 * and advisory mock-density metrics.
 *
 * @param {string} filePath
 * @param {string} content
 */
export function analyzeTestFile(filePath, content) {
  const raw = typeof content === "string" ? content : "";
  const code = maskCommentsAndStrings(raw);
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

  // 2. Hard violation: tautological assertions like expect(true).toBe(true), expect(1).toBe(1)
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

  // 4. Hard violation: ceremony test files with test()/it() blocks but zero expect()/assert() calls
  const testBlocks = code.match(TEST_BLOCK_RE) || [];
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

  // 5. Advisory metrics: mock usage & .skip() counts
  const mockMatches = code.match(MOCK_CALL_RE) || [];
  const skipMatches = code.match(SKIPPED_TEST_RE) || [];

  if (skipMatches.length > 0) {
    warnings.push({
      file: filePath,
      line: 1,
      rule: "advisory-skipped-tests",
      severity: "warn",
      message: `File contains ${skipMatches.length} skipped test/suite directive(s).`,
    });
  }

  if (mockMatches.length >= 6) {
    violations.push({
      file: filePath,
      line: 1,
      rule: "max-mock-density-per-file",
      severity: "error",
      message: `File contains ${mockMatches.length} vi.mock/vi.spyOn calls (max allowed: 5); split tests or test real pure modules/contracts instead of over-mocking.`,
    });
  }

  // 6. Hard violation: E2E specs must import the shared error-guard fixture
  const normalizedPath = String(filePath).replace(/\\/g, "/");
  const isE2ESpec =
    normalizedPath.startsWith("e2e/") && /\.spec\.ts$/.test(normalizedPath);
  if (isE2ESpec && !E2E_ERROR_GUARD_IMPORT_RE.test(raw)) {
    violations.push({
      file: filePath,
      line: 1,
      rule: "e2e-must-use-error-guard",
      severity: "error",
      message: `E2E spec must import test/expect from "./helpers/error-guard" so uncaught pageerror, console.error, unexpected >=400 API responses, and error banners fail tests automatically.`,
    });
  }

  // 7. Hard violation: UI tests mocking fetch with `status: 200` on 404-for-empty
  //    collection/report/search/singleton endpoints without testing `404 RECORD_NOT_FOUND`
  const isUiTest = /\.test\.tsx$/.test(normalizedPath);
  if (
    isUiTest &&
    FETCH_MOCK_RE.test(raw) &&
    COLLECTION_URL_IN_TEST_RE.test(raw) &&
    STATUS_200_RE.test(raw) &&
    !HANDLES_404_CONTRACT_RE.test(raw)
  ) {
    violations.push({
      file: filePath,
      line: 1,
      rule: "no-stale-empty-200-fetch-mock",
      severity: "error",
      message: `UI test mocks 404-for-empty API fetch with status 200 without testing the backend 404 RECORD_NOT_FOUND contract; add 404 RECORD_NOT_FOUND coverage or use an empty-404 response helper.`,
    });
  }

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
export function auditTestSuite(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const testsDir = path.join(root, "tests");
  const e2eDir = path.join(root, "e2e");
  const testFiles = [
    ...collectTestFiles(testsDir, /\.test\.(?:ts|tsx)$/),
    ...collectTestFiles(e2eDir, /\.spec\.ts$/),
  ];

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
    const analysis = analyzeTestFile(relPath, content);
    fileReports.push(analysis);
    allViolations.push(...analysis.violations);
    allWarnings.push(...analysis.warnings);
    if (analysis.usesMocks) filesWithMocks += 1;
    totalMockCalls += analysis.mockCalls;
    totalSkips += analysis.skipCount;
    totalTests += analysis.testCount;
  }

  const totalFiles = testFiles.length;
  const mockFileRatio = totalFiles > 0 ? Number((filesWithMocks / totalFiles).toFixed(4)) : 0;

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

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg === "--fail-on-violation") failOnViolation = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }

  const report = auditTestSuite(rootDir);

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
