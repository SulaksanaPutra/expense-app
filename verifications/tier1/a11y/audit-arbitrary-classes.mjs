#!/usr/bin/env node
/**
 * Deterministic Tailwind arbitrary value (`-[...]`) auditor.
 *
 * Scans all `.ts`, `.tsx`, `.css` files under `src/` and reports every
 * Tailwind arbitrary value token (e.g. `text-[13px]`, `bg-[#0066cc]`,
 * `rounded-[18px]`, `shadow-[...]`, `w-[248px]`, etc.), grouped by utility
 * category with exact counts, unique values, and `file:line` references.
 *
 * Usage:
 *   node verifications/tier1/a11y/audit-arbitrary-classes.mjs [--root=.] [--json] [--fail-on-match] [--category=rounded,bg,text]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TARGET_EXTENSIONS = new Set([".ts", ".tsx", ".css"]);

// Matches Tailwind arbitrary tokens like:
//   text-[13px], hover:border-[#c1c6d5], sm:w-[248px], shadow-[0_8px_24px_rgba(0,0,0,0.08)]
// Excludes TypeScript/JS array indexing or destructuring by requiring a hyphen before `[`
// preceded by a valid Tailwind utility prefix (optional variant prefixes like `sm:`, `hover:`, etc.).
const ARBITRARY_TOKEN_RE =
  /(?<![A-Za-z0-9_])((?:[a-z0-9-]+:)*-?[a-z][a-z0-9-]*-\[[^\]\s"'`]+\])/g;

function walk(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(fullPath));
    } else if (TARGET_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function getUtilityCategory(token) {
  // Strip Tailwind variant prefixes (e.g., "hover:", "sm:", "focus-visible:", "backdrop:")
  const base = token.split(":").pop() || token;
  const idx = base.indexOf("-[");
  if (idx === -1) return "other";
  return base.slice(0, idx).replace(/^-/, "");
}

function isLikelyCssClassContext(line, matchIndex) {
  // Ignore lines that are pure comments
  const trimmed = line.trim();
  if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
    return false;
  }
  // Ignore URLs or regex literals
  const prefix = line.slice(Math.max(0, matchIndex - 12), matchIndex);
  if (prefix.includes("http://") || prefix.includes("https://")) {
    return false;
  }
  return true;
}

export function auditArbitraryClasses(rootDir = process.cwd(), options = {}) {
  const root = path.resolve(rootDir);
  const srcDir = path.join(root, "src");
  const allowedCategories = options.categories ? new Set(options.categories) : null;

  const files = walk(srcDir);
  const occurrences = [];

  for (const absPath of files) {
    const relPath = path.relative(root, absPath).split(path.sep).join("/");
    const lines = fs.readFileSync(absPath, "utf8").split(/\r?\n/);

    lines.forEach((line, i) => {
      ARBITRARY_TOKEN_RE.lastIndex = 0;
      let match;
      while ((match = ARBITRARY_TOKEN_RE.exec(line)) !== null) {
        const token = match[1];
        if (!isLikelyCssClassContext(line, match.index)) continue;

        // Filter out false positives like CSS attribute selectors (e.g. `data-[...]`, `aria-[...]`)
        const category = getUtilityCategory(token);
        if (category === "data" || category === "aria") continue;
        if (allowedCategories && !allowedCategories.has(category)) continue;

        occurrences.push({
          file: relPath,
          line: i + 1,
          token,
          category,
        });
      }
    });
  }

  // Aggregate deterministically
  const byCategory = new Map();
  const byFile = new Map();

  for (const occ of occurrences) {
    if (!byCategory.has(occ.category)) {
      byCategory.set(occ.category, {
        count: 0,
        uniqueTokens: new Map(),
      });
    }
    const cat = byCategory.get(occ.category);
    cat.count += 1;
    cat.uniqueTokens.set(occ.token, (cat.uniqueTokens.get(occ.token) || 0) + 1);

    byFile.set(occ.file, (byFile.get(occ.file) || 0) + 1);
  }

  const sortedCategories = [...byCategory.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .map(([category, data]) => ({
      category,
      count: data.count,
      uniqueCount: data.uniqueTokens.size,
      topTokens: [...data.uniqueTokens.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([token, count]) => ({ token, count })),
    }));

  const sortedFiles = [...byFile.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([file, count]) => ({ file, count }));

  return {
    scannedFiles: files.length,
    totalOccurrences: occurrences.length,
    filesWithMatches: sortedFiles.length,
    categories: sortedCategories,
    files: sortedFiles,
    occurrences,
  };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  const asJson = args.includes("--json");
  const failOnMatch = args.includes("--fail-on-match");
  const categoryArg = args.find((a) => a.startsWith("--category="));
  const categories = categoryArg
    ? categoryArg
        .slice("--category=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : null;

  for (const arg of args) {
    if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }

  const report = auditArbitraryClasses(rootDir, { categories });

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Scanned ${report.scannedFiles} files under src/`);
    console.log(
      `Found ${report.totalOccurrences} arbitrary Tailwind -[... ] class occurrences across ${report.filesWithMatches} files.\n`,
    );

    console.log("=== BY CATEGORY ===");
    for (const c of report.categories) {
      const sample = c.topTokens
        .slice(0, 6)
        .map((t) => `${t.token} (${t.count})`)
        .join(", ");
      const more = c.uniqueCount > 6 ? `, +${c.uniqueCount - 6} more` : "";
      console.log(
        `  ${c.category.padEnd(18)} total=${String(c.count).padStart(4)}  unique=${String(c.uniqueCount).padStart(3)}  | ${sample}${more}`,
      );
    }

    console.log("\n=== TOP FILES ===");
    for (const f of report.files.slice(0, 20)) {
      console.log(`  ${String(f.count).padStart(4)}  ${f.file}`);
    }
  }

  if (failOnMatch && report.totalOccurrences > 0) {
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
