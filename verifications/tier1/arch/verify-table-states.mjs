#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-table-states.mjs
 *
 * Deterministic Tier 1 AST scanner verifying that every `<Table>` outside
 * `src/components/ui/**` implements consistent loading and empty states via the
 * shared `<TableLoading>` and `<TableEmpty>` primitives from `@/components/ui/table`,
 * and that no raw `<table>` elements bypass the shared primitive.
 *
 * Usage:
 *   node verifications/tier1/arch/verify-table-states.mjs [--root=.] [--json] [--verbose]
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

function loadTypeScript(rootDir) {
  try {
    const pkgReq = createRequire(path.join(path.resolve(rootDir), "package.json"));
    return pkgReq("typescript");
  } catch {
    return require("typescript");
  }
}

function collectTsxFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && /\.(tsx|jsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

function getJsxTagName(ts, node) {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    return node.tagName.getText();
  }
  if (ts.isJsxElement(node)) {
    return node.openingElement.tagName.getText();
  }
  return null;
}

function findDescendantTags(ts, rootNode, targetNames) {
  const found = new Set();
  function visit(node) {
    const tag = getJsxTagName(ts, node);
    if (tag && targetNames.has(tag)) {
      found.add(tag);
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(rootNode, visit);
  return found;
}

function findFirstDescendantTag(ts, rootNode, targetTag) {
  let match = null;
  function visit(node) {
    if (match) return;
    if (ts.isJsxElement(node) && getJsxTagName(ts, node) === targetTag) {
      match = node;
      return;
    }
    ts.forEachChild(node, visit);
  }
  ts.forEachChild(rootNode, visit);
  return match;
}

/**
 * Deterministically audits all `<Table>` elements in `src/app` and `src/components`
 * (excluding `src/components/ui`).
 *
 * @param {{ rootDir?: string }} [options]
 */
export function verifyTableStates({ rootDir = process.cwd() } = {}) {
  const absRoot = path.resolve(rootDir);
  const ts = loadTypeScript(absRoot);

  const searchDirs = [
    path.join(absRoot, "src", "app"),
    path.join(absRoot, "src", "components"),
  ];
  const uiDir = path.join(absRoot, "src", "components", "ui") + path.sep;

  const files = searchDirs
    .flatMap((dir) => collectTsxFiles(dir))
    .filter((file) => !file.startsWith(uiDir));

  const violations = [];
  let tablesScanned = 0;

  for (const file of files) {
    const sourceText = fs.readFileSync(file, "utf8");
    if (!sourceText.includes("Table") && !sourceText.includes("<table")) {
      continue;
    }

    const relFile = path.relative(absRoot, file).replace(/\\/g, "/");
    const sourceFile = ts.createSourceFile(
      file,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );

    function visit(node) {
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tagName = getJsxTagName(ts, node);
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile),
        );

        if (tagName === "table") {
          tablesScanned += 1;
          violations.push({
            file: relFile,
            line: line + 1,
            rule: "no-raw-html-table",
            message: `Raw <table> element found. Use <Table>, <TableLoading>, and <TableEmpty> from "@/components/ui/table".`,
          });
        } else if (tagName === "Table" && ts.isJsxElement(node)) {
          tablesScanned += 1;
          const tableBody = findFirstDescendantTag(ts, node, "TableBody");
          if (!tableBody) {
            violations.push({
              file: relFile,
              line: line + 1,
              rule: "table-missing-body",
              message: `<Table> must render a <TableBody> with <TableLoading> and <TableEmpty> states.`,
            });
          } else {
            const stateTags = findDescendantTags(
              ts,
              tableBody,
              new Set(["TableLoading", "TableEmpty"]),
            );
            if (!stateTags.has("TableLoading")) {
              violations.push({
                file: relFile,
                line: line + 1,
                rule: "table-missing-loading-state",
                message: `<Table> is missing a consistent <TableLoading> state inside <TableBody>.`,
              });
            }
            if (!stateTags.has("TableEmpty")) {
              violations.push({
                file: relFile,
                line: line + 1,
                rule: "table-missing-empty-state",
                message: `<Table> is missing a consistent <TableEmpty> state inside <TableBody>.`,
              });
            }
          }
        }
      }

      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
  }

  return {
    ok: violations.length === 0,
    filesScanned: files.length,
    tablesScanned,
    violationCount: violations.length,
    violations,
  };
}

function main() {
  const args = process.argv.slice(2);
  let rootDir = process.cwd();
  let jsonOutput = false;

  for (const arg of args) {
    if (arg.startsWith("--root=")) {
      rootDir = arg.slice("--root=".length);
    } else if (arg === "--json") {
      jsonOutput = true;
    }
  }

  const result = verifyTableStates({ rootDir });

  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (result.ok) {
    process.stdout.write(
      `[verify-table-states] PASS: All ${result.tablesScanned} table(s) across ${result.filesScanned} file(s) implement consistent <TableLoading> and <TableEmpty> states.\n`,
    );
  } else {
    process.stderr.write(
      `[verify-table-states] FAIL: ${result.violationCount} table state violation(s) across ${result.tablesScanned} table(s):\n`,
    );
    for (const v of result.violations) {
      process.stderr.write(`  - [${v.rule}] ${v.file}:${v.line}: ${v.message}\n`);
    }
  }

  process.exit(result.ok ? 0 : 1);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
