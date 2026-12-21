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
 *   3. Does not place `aria-label` on any element with `aria-hidden="true"` / `aria-hidden={true}`
 *   4. Does not place a static `aria-label` on `<Dialog>` / `<Drawer>` when `title` is also present (unless `bare={true}`)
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

function isJsxTrueAttr(attr) {
  if (!attr.initializer) return true;
  if (ts.isStringLiteral(attr.initializer)) {
    return attr.initializer.text === "true";
  }
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    let expr = attr.initializer.expression;
    while (
      expr &&
      (ts.isParenthesizedExpression(expr) ||
        ts.isAsExpression(expr) ||
        ts.isSatisfiesExpression(expr) ||
        ts.isNonNullExpression(expr))
    ) {
      expr = expr.expression;
    }
    return (
      expr.kind === ts.SyntaxKind.TrueKeyword ||
      ((ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) &&
        expr.text === "true")
    );
  }
  return false;
}

function getReturnedRootJsxElements(fnNode) {
  const roots = [];
  function unwrapExpr(expr) {
    let cur = expr;
    while (
      cur &&
      (ts.isParenthesizedExpression(cur) ||
        ts.isAsExpression(cur) ||
        ts.isSatisfiesExpression(cur))
    ) {
      cur = cur.expression;
    }
    return cur;
  }
  function collectFromExpr(expr) {
    const u = unwrapExpr(expr);
    if (!u) return;
    if (ts.isJsxElement(u)) {
      roots.push(u.openingElement);
    } else if (ts.isJsxSelfClosingElement(u)) {
      roots.push(u);
    } else if (ts.isConditionalExpression(u)) {
      collectFromExpr(u.whenTrue);
      collectFromExpr(u.whenFalse);
    } else if (
      ts.isBinaryExpression(u) &&
      u.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      collectFromExpr(u.right);
    }
  }
  if (ts.isArrowFunction(fnNode) && !ts.isBlock(fnNode.body)) {
    collectFromExpr(fnNode.body);
    return roots;
  }
  const body = fnNode.body;
  if (!body) return roots;
  function walkBody(node) {
    if (
      node !== body &&
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node))
    ) {
      return;
    }
    if (ts.isReturnStatement(node) && node.expression) {
      collectFromExpr(node.expression);
      return;
    }
    ts.forEachChild(node, walkBody);
  }
  walkBody(body);
  return roots;
}

function componentDeclRendersInteractiveRoot(declNode, sf) {
  let fnNode = null;
  if (ts.isFunctionDeclaration(declNode)) {
    fnNode = declNode;
  } else if (ts.isVariableDeclaration(declNode) && declNode.initializer) {
    let init = declNode.initializer;
    while (ts.isParenthesizedExpression(init)) init = init.expression;
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
      fnNode = init;
    } else if (ts.isCallExpression(init) && init.arguments.length > 0) {
      const arg = init.arguments[0];
      if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
        fnNode = arg;
      }
    }
  }
  if (!fnNode) return false;
  const roots = getReturnedRootJsxElements(fnNode);
  for (const opening of roots) {
    const tagName = opening.tagName.getText(sf);
    if (NATIVE_INTERACTIVE_TAGS.has(tagName)) return true;
    const attrs = opening.attributes.getText(sf);
    if (INTERACTIVE_ROLE_RE.test(attrs)) return true;
  }
  return false;
}

function discoverUiInteractivePrimitives(rootDir) {
  const uiDir = path.join(rootDir, "src", "components", "ui");
  if (!fs.existsSync(uiDir)) {
    return null; // Fixture without src/components/ui/: fall back to pattern matching
  }
  const primitives = new Set(["Link"]);

  function scanUiDir(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        scanUiDir(full);
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        const src = fs.readFileSync(full, "utf8");
        const sf = ts.createSourceFile(
          full,
          src,
          ts.ScriptTarget.Latest,
          true,
          entry.name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
        );
        const localDecls = new Map();
        const exportedNames = new Set();

        for (const stmt of sf.statements) {
          const isExported = Boolean(
            stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
          );
          if (ts.isFunctionDeclaration(stmt) && stmt.name) {
            localDecls.set(stmt.name.text, stmt);
            if (isExported) exportedNames.add(stmt.name.text);
          } else if (ts.isVariableStatement(stmt)) {
            for (const decl of stmt.declarationList.declarations) {
              if (ts.isIdentifier(decl.name)) {
                localDecls.set(decl.name.text, decl);
                if (isExported) exportedNames.add(decl.name.text);
              }
            }
          } else if (
            ts.isExportDeclaration(stmt) &&
            stmt.exportClause &&
            ts.isNamedExports(stmt.exportClause)
          ) {
            for (const el of stmt.exportClause.elements) {
              if (el.isTypeOnly) continue;
              const exportedName = el.name.text;
              const localName = el.propertyName
                ? el.propertyName.text
                : el.name.text;
              exportedNames.add(exportedName);
              if (localDecls.has(localName) && !localDecls.has(exportedName)) {
                localDecls.set(exportedName, localDecls.get(localName));
              }
            }
          }
        }

        for (const name of exportedNames) {
          if (!/^[A-Z]/.test(name)) continue;
          if (CUSTOM_INTERACTIVE_TAG_RE.test(name)) {
            primitives.add(name);
            continue;
          }
          const decl = localDecls.get(name);
          if (decl && componentDeclRendersInteractiveRoot(decl, sf)) {
            primitives.add(name);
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
  if (/\b(?:onClick|onKeyDown|tabIndex)\s*=/.test(attrs)) return true;
  return false;
}

function walk(dir, rootDir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Audit src/components/ui/ interactive DOM as well (Sim 17)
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
function extractAstAttrValue(attr) {
  if (!attr.initializer)
    return {
      present: true,
      isStatic: false,
      staticValue: null,
      isEmpty: false,
    };
  if (ts.isStringLiteral(attr.initializer)) {
    const val = attr.initializer.text;
    return {
      present: true,
      isStatic: true,
      staticValue: val,
      isEmpty: val.trim().length === 0,
    };
  }
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
    let expr = attr.initializer.expression;
    while (
      expr &&
      (ts.isParenthesizedExpression(expr) ||
        ts.isAsExpression(expr) ||
        ts.isSatisfiesExpression(expr) ||
        ts.isNonNullExpression(expr))
    ) {
      expr = expr.expression;
    }
    if (
      expr.kind === ts.SyntaxKind.NullKeyword ||
      expr.kind === ts.SyntaxKind.FalseKeyword ||
      (ts.isIdentifier(expr) && expr.text === "undefined")
    ) {
      return { present: true, isStatic: true, staticValue: "", isEmpty: true };
    }
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
      const val = expr.text;
      return {
        present: true,
        isStatic: true,
        staticValue: val,
        isEmpty: val.trim().length === 0,
      };
    }
    return {
      present: true,
      isStatic: false,
      staticValue: null,
      isEmpty: false,
    };
  }
  return { present: true, isStatic: false, staticValue: null, isEmpty: false };
}

function jsxElementHasRealVisibleText(jsxElement) {
  if (!jsxElement || !ts.isJsxElement(jsxElement)) return false;
  let found = false;
  function walkChildren(children) {
    for (const child of children) {
      if (found) return;
      if (ts.isJsxText(child) && child.text.trim().length > 0) {
        found = true;
        return;
      }
      if (ts.isJsxExpression(child) && child.expression) {
        if (
          (ts.isStringLiteral(child.expression) ||
            ts.isNoSubstitutionTemplateLiteral(child.expression)) &&
          child.expression.text.trim().length > 0
        ) {
          found = true;
          return;
        }
      }
      if (ts.isJsxElement(child)) {
        const isAriaHidden = child.openingElement.attributes.properties.some(
          (p) => {
            if (
              !ts.isJsxAttribute(p) ||
              !ts.isIdentifier(p.name) ||
              p.name.text !== "aria-hidden"
            )
              return false;
            return isJsxTrueAttr(p);
          },
        );
        if (!isAriaHidden) walkChildren(child.children);
      } else if (ts.isJsxFragment(child)) {
        walkChildren(child.children);
      }
    }
  }
  walkChildren(jsxElement.children);
  return found;
}

function findJsxOpeningTags(
  source,
  filePath = "component.tsx",
  uiPrimitives = null,
) {
  const tags = [];
  const staticIdLines = new Map();
  const extraViolations = [];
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
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

      const attrMap = new Map();
      let hasSpreadProps = false;
      let isAriaHiddenTrue = false;
      let isBareTrue = false;
      for (const prop of node.attributes.properties) {
        if (ts.isJsxSpreadAttribute(prop)) {
          hasSpreadProps = true;
        } else if (ts.isJsxAttribute(prop)) {
          const pName = prop.name.getText(sf);
          const info = extractAstAttrValue(prop);
          attrMap.set(pName, info);
          if (pName === "aria-hidden" && isJsxTrueAttr(prop)) {
            isAriaHiddenTrue = true;
          }
          if (pName === "bare" && isJsxTrueAttr(prop)) {
            isBareTrue = true;
          }
          if (
            pName === "id" &&
            info.isStatic &&
            info.staticValue &&
            !info.isEmpty
          ) {
            const lines = staticIdLines.get(info.staticValue) ?? [];
            lines.push(line);
            staticIdLines.set(info.staticValue, lines);
          }
        }
      }

      const ariaLabelInfo = attrMap.get("aria-label");
      const hasAriaLabel = Boolean(
        ariaLabelInfo && ariaLabelInfo.present && !ariaLabelInfo.isEmpty,
      );
      if (isAriaHiddenTrue && hasAriaLabel) {
        extraViolations.push({
          line,
          tag: tagName,
          missing: ["remove aria-label from aria-hidden element"],
        });
      }

      if (
        (tagName === "Dialog" || tagName === "Drawer") &&
        ariaLabelInfo &&
        ariaLabelInfo.isStatic &&
        !ariaLabelInfo.isEmpty &&
        !isBareTrue
      ) {
        const titleInfo = attrMap.get("title");
        if (titleInfo && titleInfo.present && !titleInfo.isEmpty) {
          extraViolations.push({
            line,
            tag: tagName,
            missing: [
              `redundant static aria-label on <${tagName}> with title prop`,
            ],
          });
        }
      }

      if (isInteractiveTag(tagName, attrs, uiPrimitives)) {
        const selfClosing = ts.isJsxSelfClosingElement(node);
        const hasRealText =
          !selfClosing && node.parent && ts.isJsxElement(node.parent)
            ? jsxElementHasRealVisibleText(node.parent)
            : false;
        tags.push({
          tagName,
          line,
          attrs,
          attrMap,
          hasSpreadProps,
          selfClosing,
          hasRealText,
        });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return { tags, staticIdLines, extraViolations };
}

function collectLabelHtmlForIds(source) {
  const ids = new Set();
  const re =
    /<(?:label|Label)\b[^>]*\bhtmlFor\s*=\s*(?:"([^"]+)"|'([^']+)'|\{\s*["'`]([^"'`]+)["'`]\s*\})/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const val = m[1] || m[2] || m[3];
    if (val) ids.add(val);
  }
  return ids;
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
    const { tags, staticIdLines, extraViolations } = findJsxOpeningTags(
      source,
      absPath,
      uiPrimitives,
    );
    const labelHtmlForIds = collectLabelHtmlForIds(source);
    const isUiPrimitiveFile = relPath.startsWith("src/components/ui/");

    for (const [idVal, lines] of staticIdLines.entries()) {
      if (lines.length > 1) {
        violations.push({
          file: relPath,
          line: lines[1],
          tag: "duplicate-id",
          missing: [
            `duplicate static id="${idVal}" (lines ${lines.join(", ")})`,
          ],
        });
      }
    }

    for (const ev of extraViolations) {
      violations.push({
        file: relPath,
        line: ev.line,
        tag: ev.tag,
        missing: ev.missing,
      });
    }

    const hasNonEmptyAttr = (attrMap, name) => {
      const info = attrMap.get(name);
      return Boolean(info && info.present && !info.isEmpty);
    };

    for (const tag of tags) {
      totalInteractive += 1;
      const { tagName, line, attrMap, hasSpreadProps, hasRealText } = tag;

      // UI primitive files that forward `{...props}` to a native element expose id/aria to callers,
      // unless they explicitly pass an empty aria-label=""!
      const ariaLabelInfo = attrMap.get("aria-label");
      const hasEmptyAriaLabel = Boolean(ariaLabelInfo && ariaLabelInfo.isEmpty);
      if (isUiPrimitiveFile && hasSpreadProps && !hasEmptyAriaLabel) {
        continue;
      }

      const hasId =
        hasNonEmptyAttr(attrMap, "id") ||
        hasNonEmptyAttr(attrMap, "data-testid") ||
        (tagName === "SegmentedControl" &&
          hasNonEmptyAttr(attrMap, "idPrefix"));

      const isFormField = FORM_FIELD_TAG_RE.test(tagName);
      const idInfo = attrMap.get("id");
      const staticId =
        idInfo && idInfo.isStatic && !idInfo.isEmpty
          ? idInfo.staticValue
          : null;

      let hasAccessibleName =
        hasNonEmptyAttr(attrMap, "aria-label") ||
        hasNonEmptyAttr(attrMap, "aria-labelledby") ||
        hasNonEmptyAttr(attrMap, "ariaLabel") ||
        hasNonEmptyAttr(attrMap, "triggerAriaLabel") ||
        hasNonEmptyAttr(attrMap, "label") ||
        (staticId !== null && labelHtmlForIds.has(staticId));

      if (!hasAccessibleName && !isFormField) {
        hasAccessibleName = hasRealText;
      }

      const missing = [];
      if (!hasId) missing.push("id/data-testid");
      if (hasEmptyAriaLabel) missing.push("non-empty aria-label");
      else if (!hasAccessibleName) missing.push("aria-label/label");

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
  const failOnViolation =
    args.includes("--fail-on-violation") || process.env.CI === "true";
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
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main();
}
