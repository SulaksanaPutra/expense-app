#!/usr/bin/env node
/**
 * Deterministic Accessibility & DOM Identifier Verification Gate.
 *
 * Scans all `.tsx` files under `src/components/` (excluding `src/components/ui/`
 * primitive internals, which forward `id` / `data-testid` / `aria-label`) and
 * `src/app/` to verify that every interactive element:
 *   1. Has a deterministic DOM identifier (`id` or `data-testid` or `idPrefix` for SegmentedControl)
 *   2. Has an accessible name (`aria-label`, `aria-labelledby`, `label`, `triggerAriaLabel`,
 *      `ariaLabel`, or non-empty visible child text / placeholder for inputs)
 *
 * Usage:
 *   node verifications/tier1/a11y/audit-a11y-dom-ids.mjs
 *   node verifications/tier1/a11y/audit-a11y-dom-ids.mjs --json
 *   node verifications/tier1/a11y/audit-a11y-dom-ids.mjs --fail-on-violation
 */

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const TARGET_DIRS = [
  path.join(ROOT, "src", "components"),
  path.join(ROOT, "src", "app"),
];

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const failOnViolation = args.includes("--fail-on-violation");

const INTERACTIVE_TAGS = new Set([
  "Button",
  "button",
  "Input",
  "DateInput",
  "SearchInput",
  "input",
  "Select",
  "select",
  "Switch",
  "SegmentedControl",
  "Dropdown",
  "Link",
  "a",
  "textarea",
]);

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Skip ui primitive internals (they expose & forward id/aria props to callers)
      if (full === path.join(ROOT, "src", "components", "ui")) continue;
      out.push(...walk(full));
    } else if (entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out.sort();
}

/**
 * Parses JSX opening tags accurately, handling nested `{ ... }` expressions and quoted strings.
 */
function findJsxOpeningTags(source) {
  const tags = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    if (source[i] === "<") {
      // Skip closing tags, comments, fragments
      const next = source[i + 1];
      if (!next || next === "/" || next === "!" || next === ">") {
        i += 1;
        continue;
      }
      // Read tag name
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_.]/.test(source[j])) j += 1;
      const tagName = source.slice(i + 1, j);
      if (!INTERACTIVE_TAGS.has(tagName) || (j < len && !/[\s/>]/.test(source[j]))) {
        i = j;
        continue;
      }

      // Scan until matching `>` outside quotes and `{...}`
      let braceDepth = 0;
      let quote = null;
      let k = j;
      while (k < len) {
        const ch = source[k];
        if (quote) {
          if (ch === "\\" && k + 1 < len) {
            k += 2;
            continue;
          }
          if (ch === quote) quote = null;
        } else {
          if (ch === '"' || ch === "'" || ch === "`") {
            quote = ch;
          } else if (ch === "{") {
            braceDepth += 1;
          } else if (ch === "}") {
            braceDepth = Math.max(0, braceDepth - 1);
          } else if (ch === ">" && braceDepth === 0) {
            break;
          }
        }
        k += 1;
      }

      const rawTag = source.slice(i, k + 1);
      const selfClosing = rawTag.endsWith("/>");
      const line = source.slice(0, i).split("\n").length;

      // Capture a short snippet after opening tag for visible text detection
      let innerPreview = "";
      if (!selfClosing) {
        const closeTag = `</${tagName}>`;
        const closeIdx = source.indexOf(closeTag, k + 1);
        if (closeIdx !== -1 && closeIdx - (k + 1) < 600) {
          innerPreview = source.slice(k + 1, closeIdx);
        }
      }

      tags.push({
        tagName,
        line,
        attrs: rawTag.slice(1 + tagName.length, selfClosing ? -2 : -1),
        selfClosing,
        innerPreview,
      });

      i = k + 1;
    } else {
      i += 1;
    }
  }
  return tags;
}

function hasProp(attrs, propName) {
  const re = new RegExp(`(?:^|[\\s{])${propName}\\s*=`);
  return re.test(attrs);
}

function hasVisibleText(inner) {
  if (!inner) return false;
  // Strip nested JSX tags & check if non-whitespace text or expression remains
  const stripped = inner.replace(/<[^>]+>/g, " ").trim();
  return stripped.length > 0;
}

const files = TARGET_DIRS.flatMap(walk);
const violations = [];
let totalInteractive = 0;

for (const absPath of files) {
  const relPath = path.relative(ROOT, absPath).split(path.sep).join("/");
  const source = fs.readFileSync(absPath, "utf8");
  const tags = findJsxOpeningTags(source);

  const staticIdLines = new Map();
  const staticIdRe = /\bid="([a-zA-Z0-9_-]+)"/g;
  let idMatch;
  while ((idMatch = staticIdRe.exec(source)) !== null) {
    const idVal = idMatch[1];
    const idLine = source.slice(0, idMatch.index).split("\n").length;
    const lines = staticIdLines.get(idVal) ?? [];
    lines.push(idLine);
    staticIdLines.set(idVal, lines);
  }
  for (const [idVal, lines] of staticIdLines.entries()) {
    if (lines.length > 1) {
      violations.push({
        file: relPath,
        line: lines[1],
        tag: "duplicate-id",
        missing: [`duplicate static id="${idVal}" (lines ${lines.join(", ")})`],
      });
    }
  }

  for (const tag of tags) {
    // Skip hidden file inputs (sr-only) only for visible text, still require id + aria-label
    totalInteractive += 1;
    const { tagName, line, attrs, innerPreview } = tag;

    const hasId =
      hasProp(attrs, "id") ||
      hasProp(attrs, "data-testid") ||
      (tagName === "SegmentedControl" && hasProp(attrs, "idPrefix"));

    const isFormField = [
      "Input",
      "DateInput",
      "SearchInput",
      "input",
      "Select",
      "select",
      "Switch",
      "textarea",
    ].includes(tagName);

    let hasAccessibleName =
      hasProp(attrs, "aria-label") ||
      hasProp(attrs, "aria-labelledby") ||
      hasProp(attrs, "ariaLabel") ||
      hasProp(attrs, "triggerAriaLabel") ||
      hasProp(attrs, "label");

    if (!hasAccessibleName && !isFormField) {
      hasAccessibleName = hasVisibleText(innerPreview);
    }

    const missing = [];
    if (!hasId) missing.push("id/data-testid");
    if (!hasAccessibleName) missing.push("aria-label/label");

    if (missing.length > 0) {
      violations.push({
        file: relPath,
        line,
        tag: tagName,
        missing,
      });
    }
  }
}

const byFile = new Map();
for (const v of violations) {
  byFile.set(v.file, (byFile.get(v.file) || 0) + 1);
}

const report = {
  scannedFiles: files.length,
  totalInteractiveElements: totalInteractive,
  totalViolations: violations.length,
  filesWithViolations: [...byFile.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([file, count]) => ({ file, count })),
  violations,
};

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(
    `Scanned ${report.scannedFiles} files (${report.totalInteractiveElements} interactive elements).`,
  );
  console.log(
    `Found ${report.totalViolations} a11y/DOM-ID violations across ${report.filesWithViolations.length} files.\n`,
  );
  for (const f of report.filesWithViolations) {
    console.log(`  ${String(f.count).padStart(3)}  ${f.file}`);
  }
}

if (failOnViolation && violations.length > 0) {
  process.exit(1);
}
