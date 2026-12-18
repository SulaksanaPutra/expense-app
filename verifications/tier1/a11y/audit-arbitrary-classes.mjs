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
import ts from "typescript";

const TARGET_EXTENSIONS = new Set([".ts", ".tsx", ".css"]);

// Matches Tailwind arbitrary tokens like:
//   text-[13px], hover:border-[#c1c6d5], sm:w-[248px], shadow-[0_8px_24px_rgba(0,0,0,0.08)]
// Excludes TypeScript/JS array indexing or destructuring by requiring a hyphen before `[`
// preceded by a valid Tailwind utility prefix (optional variant prefixes like `sm:`, `hover:`, etc.).
const ARBITRARY_TOKEN_RE =
  /(?<![A-Za-z0-9_])((?:[a-z0-9-]+:)*-?[a-z][a-z0-9-]*-\[[^\]\s"'`]+\])/g;

// Matches Tailwind arbitrary CSS property tokens like `[background:#ff00aa]` or `hover:[color:red]`
const ARBITRARY_PROP_RE =
  /(?<![A-Za-z0-9_])((?:[a-z0-9-]+:)*\[[a-z][a-z0-9-]*:[^\]\s"'`]+\])/g;

const VISUAL_INLINE_STYLE_KEYS = new Set([
  "color",
  "background",
  "backgroundColor",
  "backgroundImage",
  "fontSize",
  "borderRadius",
  "padding",
  "paddingTop",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
  "margin",
  "marginTop",
  "marginBottom",
  "marginLeft",
  "marginRight",
  "boxShadow",
]);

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
  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("*") ||
    trimmed.startsWith("/*")
  ) {
    return false;
  }
  // Ignore console/logger prefix tags like `console.warn("[module:fn] ...")`
  if (/\bconsole\.(?:log|warn|error|info|debug)\s*\(/.test(line)) {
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
  const allowedCategories = options.categories
    ? new Set(options.categories)
    : null;

  const files = walk(srcDir);
  const occurrences = [];

  for (const absPath of files) {
    const relPath = path.relative(root, absPath).split(path.sep).join("/");
    const rawText = fs.readFileSync(absPath, "utf8");
    const commentStripped = rawText.replace(/\/\*[\s\S]*?\*\//g, (c) =>
      c.replace(/[^\n]/g, " "),
    );
    const lines = commentStripped.split(/\r?\n/);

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

      ARBITRARY_PROP_RE.lastIndex = 0;
      let propMatch;
      while ((propMatch = ARBITRARY_PROP_RE.exec(line)) !== null) {
        const token = propMatch[1];
        if (!isLikelyCssClassContext(line, propMatch.index)) continue;
        const category = "arbitrary-property";
        if (allowedCategories && !allowedCategories.has(category)) continue;
        occurrences.push({
          file: relPath,
          line: i + 1,
          token,
          category,
        });
      }
    });

    // TSX AST pass: flag static visual keys inside JSX style={{ ... }}
    // Skip stylesheet-less root document error boundaries (components rendering <html> without importing CSS)
    if (absPath.endsWith(".tsx")) {
      const sf = ts.createSourceFile(
        absPath,
        rawText,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      let importsCss = false;
      let rendersHtmlRoot = false;
      const detectRootDocBoundary = (node) => {
        if (
          ts.isImportDeclaration(node) &&
          ts.isStringLiteral(node.moduleSpecifier) &&
          /\.css(?:$|\?)/.test(node.moduleSpecifier.text)
        ) {
          importsCss = true;
        }
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          ts.isIdentifier(node.tagName) &&
          node.tagName.text === "html"
        ) {
          rendersHtmlRoot = true;
        }
        ts.forEachChild(node, detectRootDocBoundary);
      };
      detectRootDocBoundary(sf);
      if (rendersHtmlRoot && !importsCss) {
        continue;
      }
      const unwrapStyleExpr = (expr) => {
        let cur = expr;
        while (
          cur &&
          (ts.isParenthesizedExpression(cur) ||
            ts.isAsExpression(cur) ||
            ts.isSatisfiesExpression(cur) ||
            ts.isNonNullExpression(cur))
        ) {
          cur = cur.expression;
        }
        return cur;
      };
      const localStyleObjects = new Map();
      const collectLocalStyles = (node) => {
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.initializer
        ) {
          const u = unwrapStyleExpr(node.initializer);
          if (u && ts.isObjectLiteralExpression(u)) {
            localStyleObjects.set(node.name.text, u);
          }
        }
        ts.forEachChild(node, collectLocalStyles);
      };
      collectLocalStyles(sf);

      const inspectStyleObj = (objLit) => {
        for (const prop of objLit.properties) {
          if (ts.isSpreadAssignment(prop)) {
            const sp = unwrapStyleExpr(prop.expression);
            if (sp && ts.isIdentifier(sp) && localStyleObjects.has(sp.text)) {
              inspectStyleObj(localStyleObjects.get(sp.text));
            }
            continue;
          }
          if (!ts.isPropertyAssignment(prop)) continue;
          let key = null;
          if (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) {
            key = prop.name.text;
          } else if (ts.isComputedPropertyName(prop.name)) {
            const kExpr = unwrapStyleExpr(prop.name.expression);
            if (
              kExpr &&
              (ts.isStringLiteral(kExpr) ||
                ts.isNoSubstitutionTemplateLiteral(kExpr))
            ) {
              key = kExpr.text;
            }
          }
          const valNode = unwrapStyleExpr(prop.initializer);
          const isStaticVal =
            valNode &&
            (ts.isStringLiteral(valNode) ||
              ts.isNoSubstitutionTemplateLiteral(valNode) ||
              ts.isNumericLiteral(valNode));
          if (!key || !isStaticVal) continue;
          const isCssVarColor =
            key.startsWith("--") &&
            (ts.isStringLiteral(valNode) ||
              ts.isNoSubstitutionTemplateLiteral(valNode)) &&
            /(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?|oklch|color-mix)\s*\()/i.test(
              valNode.text,
            );
          if (!VISUAL_INLINE_STYLE_KEYS.has(key) && !isCssVarColor) continue;
          const category = "inline-style";
          if (allowedCategories && !allowedCategories.has(category)) continue;
          const lineNum =
            sf.getLineAndCharacterOfPosition(prop.getStart(sf)).line + 1;
          occurrences.push({
            file: relPath,
            line: lineNum,
            token: `style={{ ${key}: ${prop.initializer.getText(sf)} }}`,
            category,
          });
        }
      };

      const visitStyle = (node) => {
        if (
          ts.isJsxAttribute(node) &&
          ts.isIdentifier(node.name) &&
          node.name.text === "style" &&
          node.initializer &&
          ts.isJsxExpression(node.initializer) &&
          node.initializer.expression
        ) {
          const expr = unwrapStyleExpr(node.initializer.expression);
          if (expr && ts.isObjectLiteralExpression(expr)) {
            inspectStyleObj(expr);
          } else if (
            expr &&
            ts.isIdentifier(expr) &&
            localStyleObjects.has(expr.text)
          ) {
            inspectStyleObj(localStyleObjects.get(expr.text));
          }
        }
        ts.forEachChild(node, visitStyle);
      };
      visitStyle(sf);
    }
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
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
