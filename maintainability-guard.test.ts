import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Deterministic Maintainability & Design-System Guard Suite
 *
 * Drop-in path: tests/maintainability-guard.test.ts
 * Prevents structural, design-token, UI-primitive, type-safety, and duplication
 * regressions in src/ using exact ratchets (tighten ceilings as refactors land).
 */

const REPO_ROOT = fs.existsSync(path.resolve(__dirname, "../src"))
  ? path.resolve(__dirname, "..")
  : process.cwd();
const SRC_ROOT = path.join(REPO_ROOT, "src");

function walkFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      results.push(...walkFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results.sort();
}

function toRel(filePath: string): string {
  return path.relative(REPO_ROOT, filePath).replaceAll(path.sep, "/");
}

function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

interface ScannedFile {
  rel: string;
  content: string;
  lines: string[];
  ast: ts.SourceFile | null;
}

const ALL_FILES: ScannedFile[] = walkFiles(SRC_ROOT, [".ts", ".tsx", ".css"]).map(
  (filePath) => {
    const content = fs.readFileSync(filePath, "utf8");
    const lines = content.split(/\r?\n/);
    const isTs = filePath.endsWith(".ts") || filePath.endsWith(".tsx");
    const ast = isTs
      ? ts.createSourceFile(
          filePath,
          content,
          ts.ScriptTarget.Latest,
          true,
          filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
        )
      : null;
    return { rel: toRel(filePath), content, lines, ast };
  },
);

const TS_FILES = ALL_FILES.filter((f) => f.ast !== null);
const TSX_FILES = TS_FILES.filter((f) => f.rel.endsWith(".tsx"));

describe("Code Structure & Maintainability Guardrails (src/)", () => {
  it("ratchets hardcoded hex/rgb/hsl and arbitrary Tailwind colors outside canonical token files", () => {
    const TOKEN_ALLOWLIST = new Set([
      "src/app/globals.css",
      "src/lib/design-tokens.ts",
    ]);
    const ARBITRARY_COLOR_RE =
      /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|shadow|accent|caret|decoration|placeholder)-\[(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^\]]+\))\]/g;
    const HEX_COLOR_RE =
      /(?<![A-Za-z0-9_-])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
    const RGB_HSL_RE =
      /\b(?:rgba?|hsla?)\(\s*[\d.%]+(?:\s*,\s*|\s+)[\d.%]+(?:\s*,\s*|\s+)[\d.%]+[^)]*\)/g;
    const RAW_TW_PALETTE_RE =
      /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\/\d{1,3})?\b/g;

    const arbitraryHits: string[] = [];
    const hexHits: string[] = [];
    const rgbHslHits: string[] = [];
    const rawTwHits: string[] = [];

    for (const file of ALL_FILES) {
      if (TOKEN_ALLOWLIST.has(file.rel)) continue;
      file.lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (
          trimmed.startsWith("//") ||
          trimmed.startsWith("*") ||
          trimmed.startsWith("/*")
        ) {
          return;
        }
        const lineNo = idx + 1;
        for (const m of line.matchAll(ARBITRARY_COLOR_RE)) {
          arbitraryHits.push(`${file.rel}:${lineNo} (${m[0]})`);
        }
        const withoutArb = line.replace(ARBITRARY_COLOR_RE, "");
        for (const m of withoutArb.matchAll(HEX_COLOR_RE)) {
          hexHits.push(`${file.rel}:${lineNo} (${m[0]})`);
        }
        for (const m of withoutArb.matchAll(RGB_HSL_RE)) {
          rgbHslHits.push(`${file.rel}:${lineNo} (${m[0]})`);
        }
        for (const m of line.matchAll(RAW_TW_PALETTE_RE)) {
          rawTwHits.push(`${file.rel}:${lineNo} (${m[0]})`);
        }
      });
    }

    expect(rgbHslHits, `Unexpected rgb/hsl literals:\n${rgbHslHits.join("\n")}`).toHaveLength(0);
    expect(
      arbitraryHits.length,
      `Arbitrary Tailwind color count regressed (${arbitraryHits.length} > 56)`,
    ).toBeLessThanOrEqual(56);
    expect(
      hexHits.length,
      `Raw hex literal count regressed (${hexHits.length} > 79)`,
    ).toBeLessThanOrEqual(79);
    expect(
      rawTwHits.length,
      `Non-semantic Tailwind palette count regressed (${rawTwHits.length} > 80)`,
    ).toBeLessThanOrEqual(80);
  });

  it("ratchets raw inline <svg> elements outside src/components/ui/", () => {
    const rawSvgRefs: string[] = [];

    for (const file of TSX_FILES) {
      if (file.rel.startsWith("src/components/ui/")) continue;
      const ast = file.ast!;
      const visit = (node: ts.Node) => {
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          node.tagName.getText(ast) === "svg"
        ) {
          rawSvgRefs.push(`${file.rel}:${lineOf(ast, node.getStart())}`);
        }
        ts.forEachChild(node, visit);
      };
      visit(ast);
    }

    expect(
      rawSvgRefs.length,
      `Raw inline <svg> outside src/components/ui/ regressed:\n${rawSvgRefs.join("\n")}`,
    ).toBeLessThanOrEqual(3);
  });

  it("prevents new monolithic TSX (>500 LOC) and lib (>800 LOC) files", () => {
    const ALLOWED_TSX_OVER_500 = new Set([
      "src/components/split-groups/SplitGroupsClient.tsx",
      "src/components/dashboard/DashboardClient.tsx",
      "src/components/expenses/ExpensesClient.tsx",
      "src/components/expenses/AddEditExpenseModal.tsx",
      "src/components/settings/SettingsClient.tsx",
      "src/components/shell/TopBar.tsx",
      "src/components/split-groups/SplitRulesInviteTab.tsx",
      "src/components/shell/ActiveGroupContext.tsx",
      "src/components/ui/Select.tsx",
      "src/components/expenses/RecordSettlementModal.tsx",
      "src/components/split-groups/JoinGroupClient.tsx",
      "src/components/settings/SecuritySessionsCard.tsx",
      "src/components/split-groups/CreateGroupModal.tsx",
    ]);

    const ALLOWED_LIB_OVER_800 = new Set([
      "src/lib/groups/service.ts",
      "src/lib/groups/ledger-guards.ts",
      "src/lib/settings/service.ts",
      "src/lib/groups/onboarding.ts",
      "src/lib/expenses/ledger.ts",
      "src/lib/groups/departure.ts",
      "src/lib/groups/audit-log.ts",
    ]);

    const newTsxMonoliths: string[] = [];
    let maxTsxLoc = 0;
    for (const file of TSX_FILES) {
      const loc = file.lines.length;
      if (loc > maxTsxLoc) maxTsxLoc = loc;
      if (loc > 500 && !ALLOWED_TSX_OVER_500.has(file.rel)) {
        newTsxMonoliths.push(`${file.rel} (${loc} LOC)`);
      }
    }

    const newLibMonoliths: string[] = [];
    let maxLibLoc = 0;
    for (const file of TS_FILES) {
      if (!file.rel.startsWith("src/lib/")) continue;
      const loc = file.lines.length;
      if (loc > maxLibLoc) maxLibLoc = loc;
      if (loc > 800 && !ALLOWED_LIB_OVER_800.has(file.rel)) {
        newLibMonoliths.push(`${file.rel} (${loc} LOC)`);
      }
    }

    expect(
      newTsxMonoliths,
      `New TSX files exceeded 500 LOC:\n${newTsxMonoliths.join("\n")}`,
    ).toHaveLength(0);
    expect(maxTsxLoc).toBeLessThanOrEqual(2250);

    expect(
      newLibMonoliths,
      `New src/lib/ files exceeded 800 LOC:\n${newLibMonoliths.join("\n")}`,
    ).toHaveLength(0);
    expect(maxLibLoc).toBeLessThanOrEqual(1920);
  });

  it("ratchets useState hook sprawl (>10 hooks per component) and wide *Props interfaces (>10 props)", () => {
    const ALLOWED_USESTATE_OVER_10 = new Set([
      "src/components/split-groups/SplitGroupsClient.tsx",
      "src/components/settings/SettingsClient.tsx",
      "src/components/expenses/ExpensesClient.tsx",
      "src/components/dashboard/DashboardClient.tsx",
      "src/components/expenses/AddEditExpenseModal.tsx",
      "src/components/split-groups/SplitRulesInviteTab.tsx",
      "src/components/shell/ActiveGroupContext.tsx",
      "src/components/split-groups/CreateGroupModal.tsx",
    ]);

    const newUseStateOffenders: string[] = [];
    let maxUseState = 0;
    const widePropsAll: string[] = [];
    const widePropsFeature: string[] = [];

    for (const file of TSX_FILES) {
      const ast = file.ast!;
      const countUseState = (root: ts.Node): number => {
        let count = 0;
        const walk = (n: ts.Node) => {
          if (ts.isCallExpression(n)) {
            const text = n.expression.getText(ast);
            if (text === "useState" || text === "React.useState") count++;
          }
          ts.forEachChild(n, walk);
        };
        walk(root);
        return count;
      };

      const visit = (node: ts.Node) => {
        if (ts.isFunctionDeclaration(node) && node.name && /^[A-Z]/.test(node.name.text)) {
          const count = countUseState(node);
          if (count > maxUseState) maxUseState = count;
          if (count > 10 && !ALLOWED_USESTATE_OVER_10.has(file.rel)) {
            newUseStateOffenders.push(
              `${file.rel}:${lineOf(ast, node.getStart())} (${node.name.text}: ${count} useState)`,
            );
          }
        }
        if (ts.isInterfaceDeclaration(node) && node.name.text.endsWith("Props")) {
          const propCount = node.members.filter((m: ts.TypeElement) => ts.isPropertySignature(m)).length;
          if (propCount > 10) {
            const ref = `${file.rel}:${lineOf(ast, node.getStart())} (${node.name.text}: ${propCount})`;
            widePropsAll.push(ref);
            if (!file.rel.startsWith("src/components/ui/")) widePropsFeature.push(ref);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(ast);
    }

    expect(
      newUseStateOffenders,
      `New components exceeded 10 useState hooks:\n${newUseStateOffenders.join("\n")}`,
    ).toHaveLength(0);
    expect(maxUseState).toBeLessThanOrEqual(25);
    expect(widePropsAll.length, `Wide *Props interfaces regressed:\n${widePropsAll.join("\n")}`).toBeLessThanOrEqual(6);
    expect(widePropsFeature.length, `Wide feature *Props regressed:\n${widePropsFeature.join("\n")}`).toBeLessThanOrEqual(2);
  });

  it("enforces shared src/components/ui/ primitives over raw HTML interactive controls", () => {
    const rawZeroTags = new Set(["button", "select", "textarea", "dialog"]);
    const forbiddenHits: string[] = [];
    const rawInputHits: string[] = [];

    for (const file of TSX_FILES) {
      if (file.rel.startsWith("src/components/ui/")) continue;
      const ast = file.ast!;
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText(ast);
          const ref = `${file.rel}:${lineOf(ast, node.getStart())} (<${tag}>)`;
          if (rawZeroTags.has(tag)) forbiddenHits.push(ref);
          else if (tag === "input") rawInputHits.push(ref);
        }
        ts.forEachChild(node, visit);
      };
      visit(ast);
    }

    expect(
      forbiddenHits,
      `Raw HTML controls bypassing src/components/ui/:\n${forbiddenHits.join("\n")}`,
    ).toHaveLength(0);
    expect(
      rawInputHits.length,
      `Raw <input> count outside src/components/ui/ regressed:\n${rawInputHits.join("\n")}`,
    ).toBeLessThanOrEqual(3);
  });

  it("enforces type-safety and lint/console hygiene across src/", () => {
    const anyHits: string[] = [];
    const tsSuppressHits: string[] = [];
    const eslintDisableHits: string[] = [];
    const consoleLogHits: string[] = [];
    const doubleCastHits: string[] = [];

    for (const file of TS_FILES) {
      const ast = file.ast!;
      const visit = (node: ts.Node) => {
        if (node.kind === ts.SyntaxKind.AnyKeyword) {
          anyHits.push(`${file.rel}:${lineOf(ast, node.getStart())}`);
        }
        if (
          ts.isAsExpression(node) &&
          ts.isAsExpression(node.expression) &&
          node.expression.type.kind === ts.SyntaxKind.UnknownKeyword
        ) {
          doubleCastHits.push(`${file.rel}:${lineOf(ast, node.getStart())}`);
        }
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.expression.getText(ast) === "console"
        ) {
          const method = node.expression.name.text;
          if (method === "log" || method === "debug") {
            consoleLogHits.push(`${file.rel}:${lineOf(ast, node.getStart())} (console.${method})`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(ast);

      file.lines.forEach((line, idx) => {
        const lineNo = idx + 1;
        if (/@ts-(?:ignore|expect-error|nocheck)\b/.test(line)) {
          tsSuppressHits.push(`${file.rel}:${lineNo}`);
        }
        if (/eslint-disable(?:-next-line|-line)?\b/.test(line)) {
          eslintDisableHits.push(`${file.rel}:${lineNo}`);
        }
      });
    }

    expect(anyHits, `Explicit \`any\` found:\n${anyHits.join("\n")}`).toHaveLength(0);
    expect(tsSuppressHits, `TypeScript suppression comments found:\n${tsSuppressHits.join("\n")}`).toHaveLength(0);
    expect(consoleLogHits, `Stray console.log/debug found:\n${consoleLogHits.join("\n")}`).toHaveLength(0);
    expect(eslintDisableHits.length).toBeLessThanOrEqual(3);
    expect(doubleCastHits.length).toBeLessThanOrEqual(45);
  });

  it("ratchets duplicated formatters/helpers and forbids deep relative imports", () => {
    const currencyOutsideMoney: string[] = [];
    const dateFormatCalls: string[] = [];
    const deepRelativeImports: string[] = [];
    const localHelpers = new Map<string, string[]>();

    for (const file of TS_FILES) {
      if (file.rel !== "src/lib/money.ts") {
        file.lines.forEach((line, idx) => {
          if (/Intl\.NumberFormat\([^)]*currency|style:\s*["']currency["']/.test(line)) {
            currencyOutsideMoney.push(`${file.rel}:${idx + 1}`);
          }
        });
      }
      file.lines.forEach((line, idx) => {
        if (/\b(?:Intl\.DateTimeFormat|toLocaleDateString|toLocaleTimeString)\b/.test(line)) {
          dateFormatCalls.push(`${file.rel}:${idx + 1}`);
        }
      });

      const ast = file.ast!;
      const visit = (node: ts.Node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          if (node.moduleSpecifier.text.startsWith("../../")) {
            deepRelativeImports.push(
              `${file.rel}:${lineOf(ast, node.getStart())} (${node.moduleSpecifier.text})`,
            );
          }
        }
        if (ts.isFunctionDeclaration(node) && node.name && !/^[A-Z]/.test(node.name.text)) {
          const name = node.name.text;
          if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "createClient"].includes(name)) {
            const list = localHelpers.get(name) ?? [];
            list.push(`${file.rel}:${lineOf(ast, node.getStart())}`);
            localHelpers.set(name, list);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(ast);
    }

    const duplicatedHelperNames = [...localHelpers.entries()].filter(([, refs]) => refs.length >= 2);

    expect(
      deepRelativeImports,
      `Use @/ path alias instead of deep relative imports:\n${deepRelativeImports.join("\n")}`,
    ).toHaveLength(0);
    expect(currencyOutsideMoney.length).toBeLessThanOrEqual(1);
    expect(dateFormatCalls.length).toBeLessThanOrEqual(13);
    expect(duplicatedHelperNames.length).toBeLessThanOrEqual(8);
  });
});
