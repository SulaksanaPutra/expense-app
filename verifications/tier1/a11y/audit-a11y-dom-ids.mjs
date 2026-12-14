#!/usr/bin/env node
/**
 * Deterministic Accessibility & DOM Identifier Verification Gate.
 *
 * Scans all `.tsx` files under `src/components/` (excluding `src/components/ui/`
 * primitive internals, which forward `id` / `data-testid` / `aria-label`) and
 * `src/app/` to verify that every interactive element:
 *   1. Has a deterministic DOM identifier (`id` or `data-testid` or `idPrefix` for SegmentedControl)
 *   2. Has an accessible name (`aria-label`, `aria-labelledby`, `label`, `triggerAriaLabel`,
 *      `ariaLabel`, associated `<label htmlFor="...">`, or non-empty visible child text)
 *
 * Usage:
 *   node verifications/tier1/a11y/audit-a11y-dom-ids.mjs [--root=.] [--json] [--fail-on-violation]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const NATIVE_INTERACTIVE_TAGS = new Set([
  "button",
  "input",
  "select",
  "textarea",
  "a",
]);

const CUSTOM_INTERACTIVE_TAG_RE =
  /^(?:[A-Z][A-Za-z0-9]*(?:Button|Input|Select|Switch|Link|Checkbox|Radio|Dropdown|Toggle|Combobox|SegmentedControl)|Button|Input|Select|Switch|Link|Checkbox|Radio|Dropdown|Toggle|Combobox|SegmentedControl)$/;

const FORM_FIELD_TAG_RE =
  /^(?:input|select|textarea|[A-Z][A-Za-z0-9]*(?:Input|Select|Switch|Checkbox|Radio|Combobox)|Input|Select|Switch|Checkbox|Radio|Combobox)$/;

const INTERACTIVE_ROLE_RE =
  /\brole\s*=\s*["'](?:button|link|tab|checkbox|switch|menuitem|radio|combobox|option|slider)["']/;

const ARIA_HIDDEN_TRUE_RE =
  /\baria-hidden(?:\s*=\s*(?:["']true["']|\{\s*true\s*\}))?(?=\s|$|\/|>)/;

function isDecorativeAriaHidden(tagName, attrs) {
  if (NATIVE_INTERACTIVE_TAGS.has(tagName)) return false;
  if (!ARIA_HIDDEN_TRUE_RE.test(attrs)) return false;
  // Still audit if it's wired up as an interactive control
  if (/\b(?:onClick|onChange|onKeyDown|href|to)\s*=/.test(attrs)) return false;
  return true;
}

const DEFAULT_UI_INTERACTIVE_TAGS = new Set([
  "Button",
  "Input",
  "DateInput",
  "SearchInput",
  "Select",
  "MultiSelect",
  "Switch",
  "SegmentedControl",
  "Dropdown",
  "Checkbox",
  "Radio",
  "Toggle",
  "Combobox",
  "Link",
]);

function discoverUiInteractivePrimitives(rootDir) {
  const uiDir = path.join(rootDir, "src", "components", "ui");
  if (!fs.existsSync(uiDir)) {
    return null; // Fixture without src/components/ui/: fall back to pattern matching
  }
  const primitives = new Set(["Link"]);
  const exportRe = /\bexport\s+(?:function|const|class)\s+([A-Z][A-Za-z0-9_]*)\b/g;
  const namedExportRe = /\bexport\s*\{([^}]+)\}/g;

  function scanUiDir(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanUiDir(full);
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        const src = fs.readFileSync(full, "utf8");
        let m;
        while ((m = exportRe.exec(src)) !== null) {
          if (CUSTOM_INTERACTIVE_TAG_RE.test(m[1])) primitives.add(m[1]);
        }
        while ((m = namedExportRe.exec(src)) !== null) {
          for (const part of m[1].split(",")) {
            const name = part.replace(/\btype\s+/, "").trim().split(/\s+as\s+/).pop()?.trim();
            if (name && CUSTOM_INTERACTIVE_TAG_RE.test(name)) primitives.add(name);
          }
        }
      }
    }
  }
  scanUiDir(uiDir);
  return primitives.size > 1 ? primitives : DEFAULT_UI_INTERACTIVE_TAGS;
}

function isInteractiveTag(tagName, attrs, uiPrimitives) {
  if (isDecorativeAriaHidden(tagName, attrs)) return false;
  if (NATIVE_INTERACTIVE_TAGS.has(tagName)) return true;
  if (uiPrimitives) {
    if (uiPrimitives.has(tagName)) return true;
  } else if (CUSTOM_INTERACTIVE_TAG_RE.test(tagName)) {
    return true;
  }
  if (INTERACTIVE_ROLE_RE.test(attrs)) return true;
  return false;
}

function walk(dir, rootDir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const uiPrimitivesDir = path.join(rootDir, "src", "components", "ui");
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Skip ui primitive internals (they expose & forward id/aria props to callers)
      if (full === uiPrimitivesDir) continue;
      out.push(...walk(full, rootDir));
    } else if (entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out.sort();
}

/**
 * Parses JSX opening/self-closing elements via the TypeScript TSX AST so
 * TypeScript generics (`useState<Foo<Bar>>()`), comments, and arrow functions
 * never corrupt JSX tag boundaries.
 */
function findJsxOpeningTags(source, filePath = "component.tsx", uiPrimitives = null) {
  const tags = [];
  const sf = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const tagName = node.tagName.getText(sf);
      const attrs = node.attributes.getText(sf);
      if (isInteractiveTag(tagName, attrs, uiPrimitives)) {
        const line =
          sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        const selfClosing = ts.isJsxSelfClosingElement(node);
        let innerPreview = "";
        if (!selfClosing && node.parent && ts.isJsxElement(node.parent)) {
          const start = node.getEnd();
          const end = node.parent.closingElement.getStart(sf);
          if (end > start) {
            innerPreview = source.slice(start, Math.min(end, start + 600));
          }
        }
        tags.push({
          tagName,
          line,
          attrs,
          selfClosing,
          innerPreview,
        });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return tags;
}

function hasProp(attrs, propName) {
  const re = new RegExp(`(?:^|[\\s{])${propName}\\s*=`);
  return re.test(attrs);
}

function getStaticPropValue(attrs, propName) {
  const re = new RegExp(`(?:^|[\\s{])${propName}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|\\{\\s*["'\`]([^"'\`]+)["'\`]\\s*\\})`);
  const match = attrs.match(re);
  return match ? match[1] || match[2] || match[3] || null : null;
}

function collectLabelHtmlForIds(source) {
  const ids = new Set();
  const re = /<(?:label|Label)\b[^>]*\bhtmlFor\s*=\s*(?:"([^"]+)"|'([^']+)'|\{\s*["'`]([^"'`]+)["'`]\s*\})/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const val = m[1] || m[2] || m[3];
    if (val) ids.add(val);
  }
  return ids;
}

function hasVisibleText(inner) {
  if (!inner) return false;
  // Strip JSX comments `{/* ... */}`, HTML comments, and nested JSX tags before checking text
  const stripped = inner
    .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .trim();
  return stripped.length > 0;
}

export function auditA11yDomIds(rootDir = process.cwd()) {
  const root = path.resolve(rootDir);
  const targetDirs = [
    path.join(root, "src", "components"),
    path.join(root, "src", "app"),
  ];

  const files = targetDirs.flatMap((d) => walk(d, root));
  const uiPrimitives = discoverUiInteractivePrimitives(root);
  const violations = [];
  let totalInteractive = 0;

  for (const absPath of files) {
    const relPath = path.relative(root, absPath).split(path.sep).join("/");
    const source = fs.readFileSync(absPath, "utf8");
    const tags = findJsxOpeningTags(source, absPath, uiPrimitives);
    const labelHtmlForIds = collectLabelHtmlForIds(source);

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
      totalInteractive += 1;
      const { tagName, line, attrs, innerPreview } = tag;

      const hasId =
        hasProp(attrs, "id") ||
        hasProp(attrs, "data-testid") ||
        (tagName === "SegmentedControl" && hasProp(attrs, "idPrefix"));

      const isFormField = FORM_FIELD_TAG_RE.test(tagName);
      const staticId = getStaticPropValue(attrs, "id");

      let hasAccessibleName =
        hasProp(attrs, "aria-label") ||
        hasProp(attrs, "aria-labelledby") ||
        hasProp(attrs, "ariaLabel") ||
        hasProp(attrs, "triggerAriaLabel") ||
        hasProp(attrs, "label") ||
        (staticId !== null && labelHtmlForIds.has(staticId));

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

  return {
    scannedFiles: files.length,
    totalInteractiveElements: totalInteractive,
    totalViolations: violations.length,
    filesWithViolations: [...byFile.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([file, count]) => ({ file, count })),
    violations,
  };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  const asJson = args.includes("--json");
  const failOnViolation = args.includes("--fail-on-violation");
  for (const arg of args) {
    if (arg.startsWith("--root=")) rootDir = arg.slice("--root=".length);
  }

  const report = auditA11yDomIds(rootDir);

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

  if (failOnViolation && report.totalViolations > 0) {
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
