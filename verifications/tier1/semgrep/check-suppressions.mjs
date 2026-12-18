#!/usr/bin/env node
/**
 * verifications/tier1/semgrep/check-suppressions.mjs
 *
 * Deterministic Tier 1 suppression escape-hatch gate for LedgerSplit.
 * Rejects newly added linter, TypeScript, Semgrep, Stryker, and coverage ignore
 * directives unless explicitly baselined in a strictly shrink-only allowlist.
 *
 * Exports:
 *   - SUPPRESSION_RULES
 *   - analyzeFileForSuppressions(filePath, content)
 *   - auditSuppressions(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/semgrep/check-suppressions.mjs [--root=.] [--allowlist=<path>] [--baseline-allowlist=<path>] [--json]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
]);
const SCAN_DIRS = ["src", "tests", "scripts", "supabase/functions"];
const ROOT_CONFIG_RE =
  /^(?:eslint\.config\.|tsconfig(?:\.[^.]+)?\.json$|next\.config\.|vitest\.config\.|playwright\.config\.|biome\.json$)/i;
const UNTYPED_JS_IN_SRC_RE = /\.(?:js|jsx|mjs|cjs)$/i;
const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  "out",
  "build",
  "coverage",
  ".git",
  ".verification",
  "_trusted_verifications",
]);

const DEFAULT_ALLOWLIST_REL = path.join(
  "verifications",
  "tier1",
  "semgrep",
  "suppression-allowlist.json",
);

export const SUPPRESSION_RULES = [
  {
    id: "eslint-disable",
    pattern:
      /(?:\beslint-disable(?:-next-line|-line)?\b|\/\*\s*eslint\s+[^*]*:\s*(?:\[\s*)?(?:["']?(?:off|warn)["']?|[01])\b)/i,
    label: "ESLint disable/downgrade directive",
  },
  {
    id: "ts-expect-error",
    pattern: /@ts-expect-error\b/i,
    label: "TypeScript @ts-expect-error directive",
  },
  {
    id: "ts-ignore",
    pattern: /@ts-ignore\b/i,
    label: "TypeScript @ts-ignore directive",
  },
  {
    id: "ts-nocheck",
    pattern: /@ts-nocheck\b/i,
    label: "TypeScript @ts-nocheck directive",
  },
  {
    id: "nosemgrep",
    pattern: /\bnosemgrep\b/i,
    label: "Semgrep nosemgrep directive",
  },
  {
    id: "stryker-disable",
    pattern: /\bStryker\s+disable\b/i,
    label: "Stryker disable directive",
  },
  {
    id: "coverage-ignore",
    pattern:
      /\b(?:(?:v8|c8|istanbul)\s+ignore|node:coverage\s+(?:disable|ignore))\b/i,
    label: "Coverage ignore directive",
  },
  {
    id: "biome-ignore",
    pattern: /\bbiome-ignore\b/i,
    label: "Biome ignore directive",
  },
  {
    id: "oxlint-disable",
    pattern: /\boxlint-disable(?:-next-line|-line)?\b/i,
    label: "Oxlint disable directive",
  },
  {
    id: "bundler-ignore",
    pattern: /\b(?:webpackIgnore|@vite-ignore)\b/i,
    label: "Bundler ignore directive",
  },
];

const VALID_RULE_IDS = new Set(SUPPRESSION_RULES.map((r) => r.id));

function getScriptKind(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".ts") return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

/**
 * Extracts all JS/TS/JSX comment ranges from a parsed TypeScript SourceFile.
 * String and template literals are never treated as comments.
 *
 * @param {ts.SourceFile} sourceFile
 * @returns {Array<{ pos: number, end: number, line: number, text: string }>}
 */
function extractComments(sourceFile) {
  const fullText = sourceFile.getFullText();
  const seenPos = new Set();
  const comments = [];

  const recordRanges = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      if (seenPos.has(r.pos)) continue;
      seenPos.add(r.pos);
      const { line } = sourceFile.getLineAndCharacterOfPosition(r.pos);
      comments.push({
        pos: r.pos,
        end: r.end,
        line: line + 1,
        text: fullText.slice(r.pos, r.end),
      });
    }
  };

  function visit(node) {
    recordRanges(ts.getLeadingCommentRanges(fullText, node.pos));
    recordRanges(ts.getTrailingCommentRanges(fullText, node.end));

    // Handle comments inside empty blocks, JSX expressions, object/array literals, classes, or interfaces
    if (
      (ts.isBlock(node) && node.statements.length === 0) ||
      (ts.isJsxExpression(node) && !node.expression) ||
      (ts.isObjectLiteralExpression(node) && node.properties.length === 0) ||
      (ts.isArrayLiteralExpression(node) && node.elements.length === 0) ||
      (ts.isClassDeclaration(node) && node.members.length === 0) ||
      (ts.isInterfaceDeclaration(node) && node.members.length === 0)
    ) {
      const innerStart = node.getStart(sourceFile) + 1;
      recordRanges(ts.getLeadingCommentRanges(fullText, innerStart));
      recordRanges(ts.getTrailingCommentRanges(fullText, innerStart));
    }

    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  if (sourceFile.endOfFileToken) {
    recordRanges(
      ts.getLeadingCommentRanges(fullText, sourceFile.endOfFileToken.pos),
    );
    recordRanges(
      ts.getTrailingCommentRanges(fullText, sourceFile.endOfFileToken.end),
    );
  }

  comments.sort((a, b) => a.pos - b.pos);
  return comments;
}

/**
 * Analyzes a single JS/TS file for suppression escape-hatch directives in comments.
 *
 * @param {string} filePath Relative POSIX path
 * @param {string} content File source text
 */
export function analyzeFileForSuppressions(filePath, content) {
  const normalizedPath = String(filePath).replace(/\\/g, "/");
  const text = typeof content === "string" ? content : "";
  const sourceFile = ts.createSourceFile(
    normalizedPath,
    text,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(normalizedPath),
  );

  const comments = extractComments(sourceFile);
  const findings = [];

  for (const comment of comments) {
    for (const rule of SUPPRESSION_RULES) {
      const flags = rule.pattern.flags.includes("g")
        ? rule.pattern.flags
        : `${rule.pattern.flags}g`;
      const re = new RegExp(rule.pattern.source, flags);
      let match;
      while ((match = re.exec(comment.text)) !== null) {
        const matchOffset = comment.pos + match.index;
        const matchLine =
          sourceFile.getLineAndCharacterOfPosition(matchOffset).line + 1;
        findings.push({
          file: normalizedPath,
          line: matchLine,
          rule: rule.id,
          match: match[0],
          preview: comment.text.replace(/\s+/g, " ").trim().slice(0, 100),
        });
      }
    }
  }

  return findings;
}

function collectCodeFiles(rootDir) {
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
        CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
      ) {
        results.push(fullPath);
      }
    }
  }

  for (const relDir of SCAN_DIRS) {
    walk(path.join(rootDir, relDir));
  }

  // Also scan root-level config files for suppression directives
  if (fs.existsSync(rootDir)) {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (
        entry.isFile() &&
        ROOT_CONFIG_RE.test(entry.name) &&
        CODE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
      ) {
        results.push(path.join(rootDir, entry.name));
      }
    }
  }

  return results;
}

function entryKey(file, rule) {
  return `${String(file).replace(/\\/g, "/")}::${rule}`;
}

function parseAllowlistData(rawObj, sourceLabel) {
  const violations = [];
  if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) {
    return {
      maxTotalCount: 0,
      entries: [],
      entryMap: new Map(),
      totalEntriesCount: 0,
      violations: [
        {
          file: sourceLabel,
          line: 1,
          rule: "allowlist-invalid-schema",
          severity: "error",
          message: `Allowlist "${sourceLabel}" must be a JSON object.`,
        },
      ],
    };
  }

  const maxTotalCount = rawObj.maxTotalCount;
  if (
    typeof maxTotalCount !== "number" ||
    !Number.isInteger(maxTotalCount) ||
    maxTotalCount < 0
  ) {
    violations.push({
      file: sourceLabel,
      line: 1,
      rule: "allowlist-invalid-schema",
      severity: "error",
      message: `Allowlist "${sourceLabel}" must define non-negative integer "maxTotalCount".`,
    });
  }

  const rawEntries = Array.isArray(rawObj.entries) ? rawObj.entries : null;
  if (!rawEntries) {
    violations.push({
      file: sourceLabel,
      line: 1,
      rule: "allowlist-invalid-schema",
      severity: "error",
      message: `Allowlist "${sourceLabel}" must define an "entries" array.`,
    });
  }

  const entries = [];
  const entryMap = new Map();
  let totalEntriesCount = 0;

  for (const [idx, item] of (rawEntries || []).entries()) {
    if (!item || typeof item !== "object") {
      violations.push({
        file: sourceLabel,
        line: 1,
        rule: "allowlist-invalid-entry",
        severity: "error",
        message: `Allowlist entry #${idx} must be an object.`,
      });
      continue;
    }

    const file =
      typeof item.file === "string" ? item.file.replace(/\\/g, "/").trim() : "";
    const rule = typeof item.rule === "string" ? item.rule.trim() : "";
    const count = item.count;
    const reason = typeof item.reason === "string" ? item.reason.trim() : "";

    if (!file) {
      violations.push({
        file: sourceLabel,
        line: 1,
        rule: "allowlist-invalid-entry",
        severity: "error",
        message: `Allowlist entry #${idx} is missing a valid "file" path.`,
      });
      continue;
    }

    if (!VALID_RULE_IDS.has(rule)) {
      violations.push({
        file: sourceLabel,
        line: 1,
        rule: "allowlist-invalid-entry",
        severity: "error",
        message: `Allowlist entry for "${file}" has unknown rule "${rule}".`,
      });
      continue;
    }

    if (typeof count !== "number" || !Number.isInteger(count) || count <= 0) {
      violations.push({
        file: sourceLabel,
        line: 1,
        rule: "allowlist-invalid-entry",
        severity: "error",
        message: `Allowlist entry for "${file}" (${rule}) must have integer count >= 1.`,
      });
      continue;
    }

    if (!reason) {
      violations.push({
        file: sourceLabel,
        line: 1,
        rule: "allowlist-invalid-entry",
        severity: "error",
        message: `Allowlist entry for "${file}" (${rule}) must include a non-empty "reason".`,
      });
      continue;
    }

    const key = entryKey(file, rule);
    if (entryMap.has(key)) {
      violations.push({
        file: sourceLabel,
        line: 1,
        rule: "allowlist-duplicate-entry",
        severity: "error",
        message: `Duplicate allowlist entry for "${file}" (${rule}).`,
      });
      continue;
    }

    const normalized = { file, rule, count, reason };
    entries.push(normalized);
    entryMap.set(key, normalized);
    totalEntriesCount += count;
  }

  if (
    typeof maxTotalCount === "number" &&
    Number.isInteger(maxTotalCount) &&
    maxTotalCount >= 0 &&
    totalEntriesCount > maxTotalCount
  ) {
    violations.push({
      file: sourceLabel,
      line: 1,
      rule: "allowlist-total-exceeded",
      severity: "error",
      message: `Allowlist entries total (${totalEntriesCount}) exceeds maxTotalCount (${maxTotalCount}).`,
    });
  }

  return {
    maxTotalCount:
      typeof maxTotalCount === "number" && Number.isInteger(maxTotalCount)
        ? maxTotalCount
        : 0,
    entries,
    entryMap,
    totalEntriesCount,
    violations,
  };
}

function loadAllowlistFile(filePath, required, rootDir) {
  const relLabel = path.relative(rootDir, filePath).replace(/\\/g, "/");
  if (!fs.existsSync(filePath)) {
    if (required) {
      return {
        maxTotalCount: 0,
        entries: [],
        entryMap: new Map(),
        totalEntriesCount: 0,
        violations: [
          {
            file: relLabel,
            line: 1,
            rule: "allowlist-missing",
            severity: "error",
            message: `Required allowlist file not found: ${filePath}`,
          },
        ],
      };
    }
    return parseAllowlistData(
      { schemaVersion: 1, maxTotalCount: 0, entries: [] },
      relLabel,
    );
  }

  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parseAllowlistData(raw, relLabel);
  } catch (err) {
    return {
      maxTotalCount: 0,
      entries: [],
      entryMap: new Map(),
      totalEntriesCount: 0,
      violations: [
        {
          file: relLabel,
          line: 1,
          rule: "allowlist-parse-error",
          severity: "error",
          message: `Failed to parse allowlist JSON "${relLabel}": ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
    };
  }
}

/**
 * Audits a repository for suppression escape-hatch directives against a
 * shrink-only baseline allowlist.
 *
 * @param {string} [rootDir]
 * @param {{ allowlistPath?: string, baselineAllowlistPath?: string }} [options]
 */
export function auditSuppressions(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const explicitAllowlist = Boolean(options.allowlistPath);
  const allowlistPath = options.allowlistPath
    ? path.resolve(root, options.allowlistPath)
    : path.join(root, DEFAULT_ALLOWLIST_REL);

  const allowlist = explicitAllowlist
    ? loadAllowlistFile(allowlistPath, true, root)
    : parseAllowlistData(
        { schemaVersion: 1, maxTotalCount: 0, entries: [] },
        DEFAULT_ALLOWLIST_REL,
      );
  const violations = [...allowlist.violations];

  // Zero-tolerance policy (SCN-186): default suppression-allowlist.json must not exist
  if (!explicitAllowlist && fs.existsSync(allowlistPath)) {
    violations.push({
      file: DEFAULT_ALLOWLIST_REL.replace(/\\/g, "/"),
      line: 1,
      rule: "suppression-allowlist-forbidden",
      severity: "error",
      message: `Suppression allowlist "${DEFAULT_ALLOWLIST_REL}" is forbidden under zero-tolerance clean-code policy (SCN-186); delete it and fix the underlying issue.`,
    });
  }

  // Shrink-only comparison against a trusted baseline allowlist when provided
  if (options.baselineAllowlistPath) {
    const baselinePath = path.resolve(root, options.baselineAllowlistPath);
    const baseline = loadAllowlistFile(baselinePath, true, root);
    violations.push(...baseline.violations);

    if (baseline.violations.length === 0 && allowlist.violations.length === 0) {
      const allowlistRel = path
        .relative(root, allowlistPath)
        .replace(/\\/g, "/");

      if (allowlist.maxTotalCount > baseline.maxTotalCount) {
        violations.push({
          file: allowlistRel,
          line: 1,
          rule: "allowlist-shrink-only-violation",
          severity: "error",
          message: `Shrink-only violation: allowlist maxTotalCount increased from ${baseline.maxTotalCount} to ${allowlist.maxTotalCount}.`,
        });
      }

      if (allowlist.totalEntriesCount > baseline.totalEntriesCount) {
        violations.push({
          file: allowlistRel,
          line: 1,
          rule: "allowlist-shrink-only-violation",
          severity: "error",
          message: `Shrink-only violation: allowlist total count increased from ${baseline.totalEntriesCount} to ${allowlist.totalEntriesCount}.`,
        });
      }

      for (const entry of allowlist.entries) {
        const key = entryKey(entry.file, entry.rule);
        const baseEntry = baseline.entryMap.get(key);
        if (!baseEntry) {
          violations.push({
            file: allowlistRel,
            line: 1,
            rule: "allowlist-new-entry-forbidden",
            severity: "error",
            message: `Shrink-only violation: adding new allowlist entry for "${entry.file}" (${entry.rule}) is forbidden.`,
          });
        } else if (entry.count > baseEntry.count) {
          violations.push({
            file: allowlistRel,
            line: 1,
            rule: "allowlist-count-increased",
            severity: "error",
            message: `Shrink-only violation: allowlist count for "${entry.file}" (${entry.rule}) increased from ${baseEntry.count} to ${entry.count}.`,
          });
        }
      }
    }
  }

  const files = collectCodeFiles(root);
  const allFindings = [];
  const findingsByKey = new Map();

  for (const fullPath of files) {
    const relPath = path.relative(root, fullPath).replace(/\\/g, "/");
    if (relPath.startsWith("src/") && UNTYPED_JS_IN_SRC_RE.test(relPath)) {
      violations.push({
        file: relPath,
        line: 1,
        rule: "no-untyped-js-in-src",
        severity: "error",
        message: `Untyped JavaScript file "${relPath}" under src/ bypasses TypeScript strict checking; convert to .ts/.tsx.`,
      });
    }
    const content = fs.readFileSync(fullPath, "utf8");
    const findings = analyzeFileForSuppressions(relPath, content);
    for (const finding of findings) {
      allFindings.push(finding);
      const key = entryKey(finding.file, finding.rule);
      const list = findingsByKey.get(key) || [];
      list.push(finding);
      findingsByKey.set(key, list);
    }
  }

  let baselinedCount = 0;

  for (const [key, group] of findingsByKey.entries()) {
    const entry = allowlist.entryMap.get(key);
    const allowed = entry ? entry.count : 0;

    if (allowed === 0) {
      for (const finding of group) {
        violations.push({
          file: finding.file,
          line: finding.line,
          rule: finding.rule,
          severity: "error",
          message: `Unbaselined suppression directive "${finding.match}" is forbidden: ${finding.preview}`,
        });
      }
    } else if (group.length > allowed) {
      baselinedCount += allowed;
      for (const finding of group.slice(allowed)) {
        violations.push({
          file: finding.file,
          line: finding.line,
          rule: finding.rule,
          severity: "error",
          message: `Suppression count for "${finding.file}" (${finding.rule}) exceeded allowlist baseline (${group.length} > ${allowed}): ${finding.preview}`,
        });
      }
    } else {
      baselinedCount += group.length;
    }
  }

  if (allFindings.length > allowlist.maxTotalCount) {
    violations.push({
      file: path.relative(root, allowlistPath).replace(/\\/g, "/"),
      line: 1,
      rule: "suppression-total-exceeded",
      severity: "error",
      message: `Total suppression count (${allFindings.length}) exceeds allowlist maxTotalCount (${allowlist.maxTotalCount}).`,
    });
  }

  const staleAllowlistEntries = [];
  for (const entry of allowlist.entries) {
    const key = entryKey(entry.file, entry.rule);
    const actual = (findingsByKey.get(key) || []).length;
    if (actual < entry.count) {
      staleAllowlistEntries.push({
        file: entry.file,
        rule: entry.rule,
        allowlistedCount: entry.count,
        actualCount: actual,
      });
    }
  }

  return {
    ok: violations.length === 0,
    rootDir: root,
    summary: {
      filesScanned: files.length,
      totalFindings: allFindings.length,
      baselinedFindings: baselinedCount,
      maxTotalCount: allowlist.maxTotalCount,
      allowlistEntries: allowlist.entries.length,
      staleAllowlistEntries: staleAllowlistEntries.length,
      errors: violations.length,
    },
    violations,
    staleAllowlistEntries,
  };
}

function main() {
  const argv = process.argv.slice(2);
  let rootDir = process.cwd();
  let allowlistPath;
  let baselineAllowlistPath;
  let json = false;

  for (const arg of argv) {
    if (arg === "--json") json = true;
    else if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
    else if (arg.startsWith("--allowlist=")) {
      allowlistPath = arg.slice("--allowlist=".length);
    } else if (arg.startsWith("--baseline-allowlist=")) {
      baselineAllowlistPath = arg.slice("--baseline-allowlist=".length);
    }
  }

  const report = auditSuppressions(rootDir, {
    allowlistPath,
    baselineAllowlistPath,
  });

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[tier1:suppression-gate] Scanned ${report.summary.filesScanned} file(s): ${report.summary.totalFindings} suppression(s) found (${report.summary.baselinedFindings} baselined, ceiling ${report.summary.maxTotalCount}), ${report.summary.errors} error(s).`,
    );
    for (const v of report.violations) {
      console.log(`  [ERROR] ${v.file}:${v.line} (${v.rule}) ${v.message}`);
    }
    for (const s of report.staleAllowlistEntries) {
      console.log(
        `  [INFO]  Allowlist entry for ${s.file} (${s.rule}) can be shrunk from ${s.allowlistedCount} to ${s.actualCount}.`,
      );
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
