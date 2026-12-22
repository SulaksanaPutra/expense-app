#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-ui-primitives.mjs
 *
 * Deterministic Tier 1 AST scanner that bans hand-rolled, custom, or overlapping
 * UI primitives outside `src/components/ui/**` whenever a canonical primitive
 * already exists in `@/components/ui/*`:
 *
 *   - `role="switch"` -> use `Switch` from `@/components/ui/switch`
 *   - `<dialog>`, `role="dialog"`, `role="alertdialog"` -> use `Dialog`, `Drawer`, `ConfirmDialog`, `FloatingPanel`, or `FilterPopover` from `@/components/ui/*`
 *   - `<select>` -> use `Select` / `MultiSelect` from `@/components/ui/*`
 *   - `<table>` -> use `Table` from `@/components/ui/table`
 *   - `<progress>`, `role="progressbar"` -> use `Progress` from `@/components/ui/progress`
 *   - `role="tablist"` -> use `SegmentedControl` from `@/components/ui/segmented-control`
 *   - Raw text/search/email/password/number/date `<input>` -> use `Input` / `DateInput` from `@/components/ui/*`
 *   - `<Table>` state completeness & reachability:
 *     - `table-missing-body` -> `<Table>` must render a `<TableBody>`
 *     - `table-missing-loading-state` -> `<TableBody>` descendants must include `<TableLoading>`
 *     - `table-missing-empty-state` -> `<TableBody>` descendants must include `<TableEmpty>`
 *     - `table-unreachable-empty-or-loading` -> `<Table>` must not be wrapped in an ancestor JSX guard on `.length > 0` / `.length >= 1` / `!isLoading && .length === 0` that hides `<TableLoading>` or `<TableEmpty>`
 *     - `table-empty-hardcoded-aria-label` -> `<TableEmpty>` must not hardcode a static string `aria-label` when `title` is a dynamic expression
 *   - Empty state standardization:
 *     - `empty-state-disallowed-prop` -> `<EmptyState>` and `<TableEmpty>` must not pass `icon` or `action` props (title + description only)
 *     - `no-custom-empty-state` -> hand-rolled empty-state blocks (`.length === 0` rendering `<p>`/`<div>`/`<Card>` or elements with `empty` testid/id without `<EmptyState>`/`<TableEmpty>`) are banned; use `<EmptyState>` or `<TableEmpty>`
 *   - Duplicate primitive component names exported outside `src/components/ui/**`
 *     (e.g. defining a custom `Switch`, `Dialog`, `Drawer`, `Select`, `MultiSelect`,
 *     `SegmentedControl`, `Table`, `EmptyState`, `Pagination`, `Progress`, `Badge`,
 *     `Button`, `Card`, `Input`, `DateInput`, `AlertBanner`, `ConfirmDialog`,
 *     `FilterPopover`, `FloatingPanel`, `InfoTooltip`, `Toast`, `Avatar`)
 *
 * Exports:
 *   - auditUiPrimitives(rootDir)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-ui-primitives.mjs [--root=.] [--json] [--verbose]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".tsx", ".jsx"]);
const IGNORED_DIRS = new Set([
  "node_modules",
  ".next",
  "out",
  "build",
  "coverage",
  ".stryker-tmp",
]);

const RESERVED_PRIMITIVE_NAMES = new Set([
  "AlertBanner",
  "Avatar",
  "AvatarStack",
  "Badge",
  "Button",
  "Card",
  "ConfirmDialog",
  "DateInput",
  "Dialog",
  "Drawer",
  "Dropdown",
  "EmptyState",
  "FilterPopover",
  "FloatingPanel",
  "InfoNote",
  "InfoTooltip",
  "Input",
  "MultiSelect",
  "Pagination",
  "Progress",
  "SegmentedControl",
  "Select",
  "Switch",
  "Table",
  "Toast",
]);

// Anchored spotlight coachmark overlay intentionally avoids native <dialog> top-layer so cutout scrims align.
const ALLOWED_RULE_FILES = new Map([
  ["no-custom-dialog", new Set(["src/components/shared/tour-spotlight-card.tsx"])],
]);

const BANNED_RAW_INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "password",
  "number",
  "url",
  "tel",
  "date",
]);

const COLUMN_GUARD_IDENTIFIERS = new Set(["columns", "cols", "headers"]);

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
      !entry.name.endsWith(".d.ts") &&
      !entry.name.includes(".test.") &&
      !entry.name.includes(".spec.")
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
  return path.extname(filePath).toLowerCase() === ".tsx"
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.JSX;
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

function getJsxTagName(openingLike) {
  const tag = openingLike.tagName;
  if (ts.isIdentifier(tag)) return tag.text;
  return null;
}

function getJsxAttr(openingLike, attrName) {
  for (const prop of openingLike.attributes.properties) {
    if (!ts.isJsxAttribute(prop)) continue;
    if (!ts.isIdentifier(prop.name) || prop.name.text !== attrName) continue;
    return prop;
  }
  return null;
}

function getStringAttr(openingLike, attrName) {
  const prop = getJsxAttr(openingLike, attrName);
  if (!prop) return null;
  if (!prop.initializer) return "";
  if (ts.isStringLiteral(prop.initializer)) {
    return prop.initializer.text;
  }
  if (
    ts.isJsxExpression(prop.initializer) &&
    prop.initializer.expression &&
    (ts.isStringLiteral(prop.initializer.expression) ||
      ts.isNoSubstitutionTemplateLiteral(prop.initializer.expression))
  ) {
    return prop.initializer.expression.text;
  }
  return null;
}

function hasDynamicExpressionAttr(openingLike, attrName) {
  const prop = getJsxAttr(openingLike, attrName);
  if (!prop || !prop.initializer) return false;
  if (!ts.isJsxExpression(prop.initializer) || !prop.initializer.expression) {
    return false;
  }
  const expr = prop.initializer.expression;
  return !(
    ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)
  );
}

function hasSrOnlyClass(openingLike) {
  const cls = getStringAttr(openingLike, "className");
  return typeof cls === "string" && /\bsr-only\b/.test(cls);
}

function findAllDescendantElements(rootNode, targetTag) {
  const matches = [];
  const visit = (node) => {
    if (ts.isJsxElement(node) && getJsxTagName(node.openingElement) === targetTag) {
      matches.push(node);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(rootNode, visit);
  return matches;
}

function findDescendantStateTags(rootNode, targetNames) {
  const found = new Set();
  const visit = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = getJsxTagName(node);
      if (tag && targetNames.has(tag)) {
        found.add(tag);
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(rootNode, visit);
  return found;
}

function isColumnLengthExpr(expr) {
  if (!expr) return false;
  if (
    ts.isPropertyAccessExpression(expr) &&
    expr.name.text === "length" &&
    (ts.isIdentifier(expr.expression) ||
      ts.isPropertyAccessExpression(expr.expression))
  ) {
    const baseName = ts.isIdentifier(expr.expression)
      ? expr.expression.text
      : expr.expression.name.text;
    return COLUMN_GUARD_IDENTIFIERS.has(baseName);
  }
  return false;
}

function isRowLengthGreaterThanZeroCheck(node) {
  if (!ts.isBinaryExpression(node)) return false;
  const op = node.operatorToken.kind;
  const left = node.left;
  const right = node.right;

  if (
    op === ts.SyntaxKind.GreaterThanToken &&
    ts.isPropertyAccessExpression(left) &&
    left.name.text === "length" &&
    ts.isNumericLiteral(right) &&
    right.text === "0" &&
    !isColumnLengthExpr(left)
  ) {
    return true;
  }

  if (
    op === ts.SyntaxKind.GreaterThanEqualsToken &&
    ts.isPropertyAccessExpression(left) &&
    left.name.text === "length" &&
    ts.isNumericLiteral(right) &&
    right.text === "1" &&
    !isColumnLengthExpr(left)
  ) {
    return true;
  }

  return false;
}

function isRowLengthEqualsZeroCheck(node) {
  if (!ts.isBinaryExpression(node)) return false;
  const op = node.operatorToken.kind;
  const left = node.left;
  const right = node.right;

  return (
    (op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.EqualsEqualsToken) &&
    ts.isPropertyAccessExpression(left) &&
    left.name.text === "length" &&
    ts.isNumericLiteral(right) &&
    right.text === "0" &&
    !isColumnLengthExpr(left)
  );
}

function isNotLoadingCheck(node) {
  if (!ts.isPrefixUnaryExpression(node)) return false;
  if (node.operator !== ts.SyntaxKind.ExclamationToken) return false;
  const operand = node.operand;
  const name = ts.isIdentifier(operand)
    ? operand.text
    : ts.isPropertyAccessExpression(operand)
      ? operand.name.text
      : null;
  if (!name) return false;
  return /^(?:isLoading|loading|isFetching|isPending)$/i.test(name);
}

function containsUnreachableGuard(expr, branch = "truthy") {
  if (!expr) return null;
  if (ts.isParenthesizedExpression(expr)) {
    return containsUnreachableGuard(expr.expression, branch);
  }

  if (branch === "truthy") {
    if (isRowLengthGreaterThanZeroCheck(expr)) {
      return ".length > 0 / .length >= 1";
    }
    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      const leftHit = containsUnreachableGuard(expr.left, "truthy");
      if (leftHit) return leftHit;
      return containsUnreachableGuard(expr.right, "truthy");
    }
  } else if (branch === "falsy") {
    if (isRowLengthEqualsZeroCheck(expr)) {
      return ".length === 0";
    }
    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      const hasNotLoading =
        isNotLoadingCheck(expr.left) || isNotLoadingCheck(expr.right);
      const hasLenZero =
        isRowLengthEqualsZeroCheck(expr.left) ||
        isRowLengthEqualsZeroCheck(expr.right);
      if (hasNotLoading && hasLenZero) {
        return "!isLoading && .length === 0";
      }
      const leftHit = containsUnreachableGuard(expr.left, "falsy");
      if (leftHit) return leftHit;
      return containsUnreachableGuard(expr.right, "falsy");
    }
    if (
      ts.isBinaryExpression(expr) &&
      expr.operatorToken.kind === ts.SyntaxKind.BarBarToken
    ) {
      const leftHit = containsUnreachableGuard(expr.left, "falsy");
      if (leftHit) return leftHit;
      return containsUnreachableGuard(expr.right, "falsy");
    }
  }

  return null;
}

function findUnreachableAncestorGuard(tableNode) {
  let current = tableNode;
  let parent = tableNode.parent;

  while (parent) {
    if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      parent.right === current
    ) {
      const hit = containsUnreachableGuard(parent.left, "truthy");
      if (hit) return hit;
    } else if (ts.isConditionalExpression(parent)) {
      if (parent.whenTrue === current) {
        const hit = containsUnreachableGuard(parent.condition, "truthy");
        if (hit) return hit;
      } else if (parent.whenFalse === current) {
        const hit = containsUnreachableGuard(parent.condition, "falsy");
        if (hit) return hit;
      }
    }

    current = parent;
    parent = parent.parent;
  }

  return null;
}

function containsComponentTag(rootNode, tagNames) {
  let found = false;
  const visit = (node) => {
    if (found) return;
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = getJsxTagName(node);
      if (tag && tagNames.has(tag)) {
        found = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(rootNode);
  return found;
}

function unwrapJsxBranch(node) {
  let cur = node;
  while (cur && ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

const EMPTY_CONTAINER_TAGS = new Set(["div", "p", "Card", "section"]);
const CANONICAL_EMPTY_TAGS = new Set([
  "EmptyState",
  "TableEmpty",
  "TableLoading",
  "Table",
  "ExpensesMobileEmptyState",
]);

function isEmptyStateTestIdOrId(openingLike) {
  for (const attr of ["data-testid", "id"]) {
    const val = getStringAttr(openingLike, attr);
    if (val && /(?:^|-)empty(?:-state|-search-state)?$/i.test(val)) {
      return true;
    }
  }
  return false;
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

  const report = (rule, node, message) => {
    if (ALLOWED_RULE_FILES.get(rule)?.has(relPath)) return;
    const { line, column } = getLineAndCol(sf, node);
    addViolation(
      rule,
      relPath,
      line,
      column,
      getSnippet(sourceLines, line),
      message,
    );
  };

  const walk = (node) => {
    // 1. Check exported duplicate primitive component names
    if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      RESERVED_PRIMITIVE_NAMES.has(node.name.text) &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      report(
        "no-duplicate-ui-primitive",
        node,
        `Exporting "${node.name.text}" outside src/components/ui/ overlaps the canonical primitive. Import from "@/components/ui/*" instead.`,
      );
    }

    if (
      ts.isVariableStatement(node) &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      for (const decl of node.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          RESERVED_PRIMITIVE_NAMES.has(decl.name.text)
        ) {
          report(
            "no-duplicate-ui-primitive",
            decl,
            `Exporting "${decl.name.text}" outside src/components/ui/ overlaps the canonical primitive. Import from "@/components/ui/*" instead.`,
          );
        }
      }
    }

    // 2. Check JSX intrinsic elements that bypass canonical UI primitives
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = getJsxTagName(node);
      if (tag === "Input") {
        const inputType = (getStringAttr(node, "type") ?? "").toLowerCase();
        if (inputType === "date") {
          report(
            "no-input-type-date",
            node,
            'Use <DateInput> from "@/components/ui/date-input" instead of <Input type="date">.',
          );
        }
      }
      if (tag && tag[0] === tag[0].toLowerCase()) {
        const role = getStringAttr(node, "role");

        if (role === "switch") {
          report(
            "no-custom-switch",
            node,
            'Hand-rolled role="switch" is banned. Use Switch from "@/components/ui/switch".',
          );
        } else if (
          tag === "dialog" ||
          role === "dialog" ||
          role === "alertdialog"
        ) {
          report(
            "no-custom-dialog",
            node,
            'Raw <dialog> / role="dialog" / role="alertdialog" is banned. Use Dialog, Drawer, ConfirmDialog, FloatingPanel, or FilterPopover from "@/components/ui/*".',
          );
        } else if (tag === "select") {
          report(
            "no-raw-select",
            node,
            'Raw <select> is banned. Use Select or MultiSelect from "@/components/ui/select" or "@/components/ui/multi-select".',
          );
        } else if (tag === "table") {
          report(
            "no-raw-table",
            node,
            'Raw <table> is banned. Use Table primitives from "@/components/ui/table".',
          );
        } else if (tag === "progress" || role === "progressbar") {
          report(
            "no-custom-progress",
            node,
            'Raw <progress> / role="progressbar" is banned. Use Progress from "@/components/ui/progress".',
          );
        } else if (role === "tablist") {
          report(
            "no-custom-tablist",
            node,
            'Hand-rolled role="tablist" is banned. Use SegmentedControl from "@/components/ui/segmented-control".',
          );
        } else if (tag === "input" && !hasSrOnlyClass(node)) {
          const inputType = (getStringAttr(node, "type") ?? "text").toLowerCase();
          if (BANNED_RAW_INPUT_TYPES.has(inputType)) {
            report(
              "no-raw-input",
              node,
              `Raw <input type="${inputType}"> is banned. Use Input or DateInput from "@/components/ui/input" or "@/components/ui/date-input".`,
            );
          }
        }
      } else if (tag === "TableEmpty" || tag === "EmptyState") {
        if (getJsxAttr(node, "icon")) {
          report(
            "empty-state-disallowed-prop",
            node,
            `<${tag}> must not use "icon". Standard empty states render title and description only.`,
          );
        }
        if (getJsxAttr(node, "action")) {
          report(
            "empty-state-disallowed-prop",
            node,
            `<${tag}> must not use "action". Standard empty states render title and description only.`,
          );
        }
        if (tag === "TableEmpty") {
          const staticAriaLabel = getStringAttr(node, "aria-label");
          if (
            staticAriaLabel !== null &&
            hasDynamicExpressionAttr(node, "title")
          ) {
            report(
              "table-empty-hardcoded-aria-label",
              node,
              '<TableEmpty> uses a static string aria-label while title is dynamic. Bind aria-label to the same expression or omit it.',
            );
          }
        }
      }

      if (
        tag &&
        !CANONICAL_EMPTY_TAGS.has(tag) &&
        EMPTY_CONTAINER_TAGS.has(tag) &&
        isEmptyStateTestIdOrId(node)
      ) {
        const containerNode = ts.isJsxOpeningElement(node) ? node.parent : node;
        if (!containsComponentTag(containerNode, CANONICAL_EMPTY_TAGS)) {
          report(
            "no-custom-empty-state",
            node,
            'Hand-rolled empty state container is banned. Use <EmptyState> from "@/components/ui/empty-state" instead.',
          );
        }
      }
    }

    // 2b. Check `.length === 0` conditional branches that render hand-rolled empty states
    if (
      ts.isConditionalExpression(node) &&
      containsUnreachableGuard(node.condition, "falsy") === ".length === 0"
    ) {
      const branch = unwrapJsxBranch(node.whenTrue);
      if (
        branch &&
        (ts.isJsxElement(branch) || ts.isJsxSelfClosingElement(branch))
      ) {
        const opening = ts.isJsxElement(branch)
          ? branch.openingElement
          : branch;
        const branchTag = getJsxTagName(opening);
        if (
          branchTag &&
          EMPTY_CONTAINER_TAGS.has(branchTag) &&
          !containsComponentTag(branch, CANONICAL_EMPTY_TAGS)
        ) {
          report(
            "no-custom-empty-state",
            opening,
            'Hand-rolled ".length === 0" empty state is banned. Use <EmptyState> from "@/components/ui/empty-state" (or <TableEmpty> inside <Table>).',
          );
        }
      }
    }

    // 3. Check <Table> state completeness and ancestor reachability guards
    if (
      ts.isJsxSelfClosingElement(node) &&
      getJsxTagName(node) === "Table"
    ) {
      report(
        "table-missing-body",
        node,
        "<Table> must render a <TableBody> with <TableLoading> and <TableEmpty> states.",
      );
      const guard = findUnreachableAncestorGuard(node);
      if (guard) {
        report(
          "table-unreachable-empty-or-loading",
          node,
          `<Table> is guarded by an ancestor condition (${guard}) that makes <TableLoading> / <TableEmpty> unreachable.`,
        );
      }
    } else if (
      ts.isJsxElement(node) &&
      getJsxTagName(node.openingElement) === "Table"
    ) {
      const tableBodies = findAllDescendantElements(node, "TableBody");
      if (tableBodies.length === 0) {
        report(
          "table-missing-body",
          node.openingElement,
          "<Table> must render a <TableBody> with <TableLoading> and <TableEmpty> states.",
        );
      } else {
        const stateTags = new Set();
        const targetStateTags = new Set(["TableLoading", "TableEmpty"]);
        for (const body of tableBodies) {
          for (const found of findDescendantStateTags(body, targetStateTags)) {
            stateTags.add(found);
          }
        }
        if (!stateTags.has("TableLoading")) {
          report(
            "table-missing-loading-state",
            node.openingElement,
            "<Table> is missing a consistent <TableLoading> state inside <TableBody>.",
          );
        }
        if (!stateTags.has("TableEmpty")) {
          report(
            "table-missing-empty-state",
            node.openingElement,
            "<Table> is missing a consistent <TableEmpty> state inside <TableBody>.",
          );
        }
      }

      const guard = findUnreachableAncestorGuard(node);
      if (guard) {
        report(
          "table-unreachable-empty-or-loading",
          node.openingElement,
          `<Table> is guarded by an ancestor condition (${guard}) that makes <TableLoading> / <TableEmpty> unreachable.`,
        );
      }
    }

    ts.forEachChild(node, walk);
  };

  walk(sf);
}

export function auditUiPrimitives(rootDir = process.cwd()) {
  const absRoot = path.resolve(rootDir);
  const scanRoots = [
    path.join(absRoot, "src", "components"),
    path.join(absRoot, "src", "app"),
  ];

  const files = [];
  for (const scanRoot of scanRoots) {
    for (const file of walkSourceFiles(scanRoot)) {
      const rel = toPosixRel(absRoot, file);
      if (rel.startsWith("src/components/ui/")) continue;
      if (rel.startsWith("src/app/api/")) continue;
      files.push({ abs: file, rel });
    }
  }

  const violations = [];
  const addViolation = (rule, file, line, column, snippet, message) => {
    violations.push({ rule, file, line, column, snippet, message });
  };

  for (const { abs, rel } of files) {
    checkFile(abs, rel, addViolation);
  }

  return {
    passed: violations.length === 0,
    filesScanned: files.length,
    violationCount: violations.length,
    violations,
  };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  let jsonOut = false;
  let verbose = false;

  for (const arg of args) {
    if (arg.startsWith("--root=")) {
      rootDir = arg.slice("--root=".length);
    } else if (arg === "--json") {
      jsonOut = true;
    } else if (arg === "--verbose") {
      verbose = true;
    }
  }

  const result = auditUiPrimitives(rootDir);

  if (jsonOut) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.passed) {
    console.log(
      `[verify-ui-primitives] PASS: 0 overlapping/custom UI primitive violations across ${result.filesScanned} files.`,
    );
  } else {
    console.error(
      `[verify-ui-primitives] FAIL: ${result.violationCount} overlapping/custom UI primitive violation(s) found across ${result.filesScanned} files:\n`,
    );
    for (const v of result.violations) {
      console.error(`  - [${v.rule}] ${v.file}:${v.line}:${v.column}`);
      console.error(`    ${v.message}`);
      if (verbose && v.snippet) {
        console.error(`    > ${v.snippet}`);
      }
    }
  }

  process.exit(result.passed ? 0 : 1);
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main();
}
