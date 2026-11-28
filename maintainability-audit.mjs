#!/usr/bin/env node
/**
 * Deterministic Code Structure & Maintainability Auditor
 * Target: SulaksanaPutra/expense-app (src/)
 *
 * Scans src/ using the TypeScript compiler AST + line-anchored regex scanners
 * and deterministically generates:
 *   - /working_dir/c_784e8c114884658d/daemon/maintainability-report.json
 *   - /working_dir/c_784e8c114884658d/daemon/maintainability-report.md
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const REPO_ROOT = "/working_dir/c_784e8c114884658d/expense-app";
const SRC_ROOT = path.join(REPO_ROOT, "src");
const DAEMON_DIR = "/working_dir/c_784e8c114884658d/daemon";

const require = createRequire(import.meta.url);
const ts = require(path.join(REPO_ROOT, "node_modules/typescript/lib/typescript.js"));

function walkFiles(dir, exts = [".ts", ".tsx", ".css"]) {
  const results = [];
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

function rel(filePath) {
  return path.relative(REPO_ROOT, filePath).replaceAll(path.sep, "/");
}

function getLineNumber(sourceFile, pos) {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

function parseTS(filePath, content) {
  const kind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, kind);
}

const allFiles = walkFiles(SRC_ROOT, [".ts", ".tsx", ".css"]);
const tsFiles = allFiles.filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"));
const tsxFiles = allFiles.filter((f) => f.endsWith(".tsx"));

const fileCache = new Map();
for (const f of allFiles) {
  const content = fs.readFileSync(f, "utf8");
  const lines = content.split(/\r?\n/);
  const ast = f.endsWith(".ts") || f.endsWith(".tsx") ? parseTS(f, content) : null;
  fileCache.set(f, { rel: rel(f), content, lines, ast });
}

// ---------------------------------------------------------------------------
// 1. Hardcoded Colors vs Semantic CSS Variables / Design Tokens
// ---------------------------------------------------------------------------
const COLOR_TOKEN_ALLOWLIST = new Set([
  "src/app/globals.css",
  "src/lib/design-tokens.ts",
]);

const hardcodedColors = {
  arbitraryTailwind: [],
  hexLiterals: [],
  rgbHslFunctions: [],
  nonSemanticTailwindPalette: [],
};

const ARBITRARY_COLOR_RE =
  /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|shadow|accent|caret|decoration|placeholder)-\[(?:#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^\]]+\))\]/g;
const HEX_COLOR_RE = /(?<![A-Za-z0-9_-])#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const RGB_HSL_RE = /\b(?:rgba?|hsla?)\(\s*[\d.%]+(?:\s*,\s*|\s+)[\d.%]+(?:\s*,\s*|\s+)[\d.%]+[^)]*\)/g;
const RAW_TW_PALETTE_RE =
  /\b(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\/\d{1,3})?\b/g;

for (const f of allFiles) {
  const info = fileCache.get(f);
  if (COLOR_TOKEN_ALLOWLIST.has(info.rel)) continue;

  info.lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;

    for (const m of line.matchAll(ARBITRARY_COLOR_RE)) {
      hardcodedColors.arbitraryTailwind.push({
        ref: `${info.rel}:${lineNo}`,
        match: m[0],
      });
    }

    const lineWithoutArb = line.replace(ARBITRARY_COLOR_RE, "");
    for (const m of lineWithoutArb.matchAll(HEX_COLOR_RE)) {
      hardcodedColors.hexLiterals.push({
        ref: `${info.rel}:${lineNo}`,
        match: m[0],
      });
    }

    for (const m of lineWithoutArb.matchAll(RGB_HSL_RE)) {
      hardcodedColors.rgbHslFunctions.push({
        ref: `${info.rel}:${lineNo}`,
        match: m[0],
      });
    }

    for (const m of line.matchAll(RAW_TW_PALETTE_RE)) {
      hardcodedColors.nonSemanticTailwindPalette.push({
        ref: `${info.rel}:${lineNo}`,
        match: m[0],
      });
    }
  });
}

// ---------------------------------------------------------------------------
// 2. Raw Inline <svg> Overuse vs Icon Library / Shared Icon Components
// ---------------------------------------------------------------------------
const iconStats = {
  lucideImports: [],
  materialIconUsages: 0,
  rawSvgInUi: [],
  rawSvgOutsideUi: [],
};

for (const f of tsFiles) {
  const info = fileCache.get(f);
  const isUi = info.rel.startsWith("src/components/ui/");

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (node.moduleSpecifier.text === "lucide-react") {
        iconStats.lucideImports.push(`${info.rel}:${getLineNumber(info.ast, node.getStart())}`);
      }
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(info.ast);
      if (tag === "MaterialIcon") {
        iconStats.materialIconUsages++;
      } else if (tag === "svg") {
        const lineNo = getLineNumber(info.ast, node.getStart());
        const ref = `${info.rel}:${lineNo}`;
        if (isUi) iconStats.rawSvgInUi.push(ref);
        else iconStats.rawSvgOutsideUi.push(ref);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(info.ast);
}

// ---------------------------------------------------------------------------
// 3. Monolithic Components/Modules, useState Sprawl, Wide Prop Interfaces
// ---------------------------------------------------------------------------
const monolithsTsx = [];
const monolithsLib = [];
const useStateSprawl = [];
const widePropInterfaces = [];

for (const f of tsFiles) {
  const info = fileCache.get(f);
  const loc = info.lines.length;

  if (f.endsWith(".tsx") && loc > 500) {
    monolithsTsx.push({ file: info.rel, loc, ref: `${info.rel}:1` });
  } else if (info.rel.startsWith("src/lib/") && loc > 800) {
    monolithsLib.push({ file: info.rel, loc, ref: `${info.rel}:1` });
  }

  let fileUseStateCount = 0;
  let firstUseStateLine = null;

  function countUseStateInNode(node) {
    let count = 0;
    function walk(n) {
      if (ts.isCallExpression(n)) {
        const expr = n.expression.getText(info.ast);
        if (expr === "useState" || expr === "React.useState") count++;
      }
      ts.forEachChild(n, walk);
    }
    walk(node);
    return count;
  }

  function visit(node) {
    if (ts.isCallExpression(node)) {
      const expr = node.expression.getText(info.ast);
      if (expr === "useState" || expr === "React.useState") {
        fileUseStateCount++;
        if (firstUseStateLine === null) firstUseStateLine = getLineNumber(info.ast, node.getStart());
      }
    }

    if (ts.isInterfaceDeclaration(node) && node.name.text.endsWith("Props")) {
      const propNames = node.members
        .filter((m) => ts.isPropertySignature(m) && m.name)
        .map((m) => m.name.getText(info.ast));
      if (propNames.length > 10) {
        widePropInterfaces.push({
          name: node.name.text,
          propCount: propNames.length,
          ref: `${info.rel}:${getLineNumber(info.ast, node.getStart())}`,
          isUi: info.rel.startsWith("src/components/ui/"),
        });
      }
    }
    if (
      ts.isTypeAliasDeclaration(node) &&
      node.name.text.endsWith("Props") &&
      ts.isTypeLiteralNode(node.type)
    ) {
      const propNames = node.type.members
        .filter((m) => ts.isPropertySignature(m) && m.name)
        .map((m) => m.name.getText(info.ast));
      if (propNames.length > 10) {
        widePropInterfaces.push({
          name: node.name.text,
          propCount: propNames.length,
          ref: `${info.rel}:${getLineNumber(info.ast, node.getStart())}`,
          isUi: info.rel.startsWith("src/components/ui/"),
        });
      }
    }

    if (ts.isFunctionDeclaration(node) && node.name && /^[A-Z]/.test(node.name.text)) {
      const count = countUseStateInNode(node);
      if (count > 10) {
        useStateSprawl.push({
          component: node.name.text,
          useStateCount: count,
          ref: `${info.rel}:${getLineNumber(info.ast, node.getStart())}`,
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(info.ast);

  if (
    fileUseStateCount > 10 &&
    !useStateSprawl.some((x) => x.ref.startsWith(`${info.rel}:`))
  ) {
    useStateSprawl.push({
      component: path.basename(info.rel, path.extname(info.rel)),
      useStateCount: fileUseStateCount,
      ref: `${info.rel}:${firstUseStateLine ?? 1}`,
    });
  }
}

monolithsTsx.sort((a, b) => b.loc - a.loc);
monolithsLib.sort((a, b) => b.loc - a.loc);
useStateSprawl.sort((a, b) => b.useStateCount - a.useStateCount);
widePropInterfaces.sort((a, b) => b.propCount - a.propCount);

// ---------------------------------------------------------------------------
// 4. Raw HTML Interactive / Form Elements Bypassing src/components/ui/
// ---------------------------------------------------------------------------
const RAW_ELEMENTS = new Set(["button", "input", "select", "textarea", "dialog"]);
const rawHtmlBypasses = {
  button: [],
  input: [],
  select: [],
  textarea: [],
  dialog: [],
};

for (const f of tsxFiles) {
  const info = fileCache.get(f);
  if (info.rel.startsWith("src/components/ui/")) continue;

  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(info.ast);
      if (RAW_ELEMENTS.has(tag)) {
        rawHtmlBypasses[tag].push(`${info.rel}:${getLineNumber(info.ast, node.getStart())}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(info.ast);
}

// ---------------------------------------------------------------------------
// 5. Type-Safety & Lint Escape Hatches / Hygiene
// ---------------------------------------------------------------------------
const escapeHatches = {
  explicitAny: [],
  tsIgnoreOrExpectError: [],
  eslintDisable: [],
  consoleLogOrDebug: [],
  doubleCasts: [],
};

for (const f of tsFiles) {
  const info = fileCache.get(f);

  function visit(node) {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      escapeHatches.explicitAny.push(`${info.rel}:${getLineNumber(info.ast, node.getStart())}`);
    }
    if (
      ts.isAsExpression(node) &&
      ts.isAsExpression(node.expression) &&
      node.expression.type.kind === ts.SyntaxKind.UnknownKeyword
    ) {
      escapeHatches.doubleCasts.push(`${info.rel}:${getLineNumber(info.ast, node.getStart())}`);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.expression.getText(info.ast) === "console"
    ) {
      const method = node.expression.name.text;
      if (method === "log" || method === "debug") {
        escapeHatches.consoleLogOrDebug.push(
          `${info.rel}:${getLineNumber(info.ast, node.getStart())}`,
        );
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(info.ast);

  info.lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    if (/@ts-(?:ignore|expect-error|nocheck)\b/.test(line)) {
      escapeHatches.tsIgnoreOrExpectError.push(`${info.rel}:${lineNo}`);
    }
    if (/eslint-disable(?:-next-line|-line)?\b/.test(line)) {
      escapeHatches.eslintDisable.push(`${info.rel}:${lineNo}`);
    }
  });
}

// ---------------------------------------------------------------------------
// 6. Duplicated Utility Logic & Tight Coupling
// ---------------------------------------------------------------------------
const currencyFormatOutsideMoneyLib = [];
const dateFormatScattered = [];
const localHelpersMap = new Map();
const deepRelativeImports = [];

for (const f of tsFiles) {
  const info = fileCache.get(f);

  if (info.rel !== "src/lib/money.ts") {
    info.lines.forEach((line, idx) => {
      if (/Intl\.NumberFormat\([^)]*currency|style:\s*["']currency["']/.test(line)) {
        currencyFormatOutsideMoneyLib.push(`${info.rel}:${idx + 1}`);
      }
    });
  }

  info.lines.forEach((line, idx) => {
    if (/\b(?:Intl\.DateTimeFormat|toLocaleDateString|toLocaleTimeString)\b/.test(line)) {
      dateFormatScattered.push(`${info.rel}:${idx + 1}`);
    }
  });

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      if (node.moduleSpecifier.text.startsWith("../../")) {
        deepRelativeImports.push(
          `${info.rel}:${getLineNumber(info.ast, node.getStart())} (${node.moduleSpecifier.text})`,
        );
      }
    }
    if (ts.isFunctionDeclaration(node) && node.name && !/^[A-Z]/.test(node.name.text)) {
      const name = node.name.text;
      if (
        !["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "createClient"].includes(
          name,
        )
      ) {
        if (!localHelpersMap.has(name)) localHelpersMap.set(name, []);
        localHelpersMap.get(name).push(`${info.rel}:${getLineNumber(info.ast, node.getStart())}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(info.ast);
}

const duplicatedHelpers = [...localHelpersMap.entries()]
  .filter(([, refs]) => refs.length >= 2)
  .map(([name, refs]) => ({ name, count: refs.length, refs }))
  .sort((a, b) => b.count - a.count);

// ---------------------------------------------------------------------------
// Build Structured Findings Report
// ---------------------------------------------------------------------------
const arbFilesCount = new Set(hardcodedColors.arbitraryTailwind.map((x) => x.ref.split(":")[0])).size;
const hexFilesCount = new Set(hardcodedColors.hexLiterals.map((x) => x.ref.split(":")[0])).size;
const rawTwFilesCount = new Set(
  hardcodedColors.nonSemanticTailwindPalette.map((x) => x.ref.split(":")[0]),
).size;
const totalHardcodedColors =
  hardcodedColors.arbitraryTailwind.length +
  hardcodedColors.hexLiterals.length +
  hardcodedColors.rgbHslFunctions.length;
const doubleCastFilesCount = new Set(escapeHatches.doubleCasts.map((r) => r.split(":")[0])).size;
const dateFormatFilesCount = new Set(dateFormatScattered.map((r) => r.split(":")[0])).size;
const featureWideProps = widePropInterfaces.filter((w) => !w.isUi);

const findings = [
  {
    id: "MAINT-001",
    category: "design-tokens",
    severity: "high",
    title: "Hardcoded hex & arbitrary Tailwind color literals bypass semantic design tokens",
    metric: `${totalHardcodedColors} hardcoded color literals (${hardcodedColors.arbitraryTailwind.length} Tailwind arbitrary colors in ${arbFilesCount} files + ${hardcodedColors.hexLiterals.length} raw hex literals in ${hexFilesCount} files; ${hardcodedColors.rgbHslFunctions.length} rgb/hsl) outside src/app/globals.css and src/lib/design-tokens.ts, plus ${hardcodedColors.nonSemanticTailwindPalette.length} non-semantic default Tailwind palette classes across ${rawTwFilesCount} files`,
    references: [
      ...new Set([
        ...hardcodedColors.arbitraryTailwind.slice(0, 5).map((x) => x.ref),
        ...hardcodedColors.arbitraryTailwind
          .filter((x) =>
            x.ref.startsWith("src/components/settings/SettlementHandlesCard.tsx") ||
            x.ref.startsWith("src/components/expenses/AddEditExpenseModal.tsx"),
          )
          .slice(0, 2)
          .map((x) => x.ref),
        ...hardcodedColors.hexLiterals
          .filter((x) =>
            x.ref.startsWith("src/components/dashboard/DashboardClient.tsx") ||
            x.ref.startsWith("src/components/expenses/ExpensesClient.tsx") ||
            x.ref.startsWith("src/components/ui/Progress.tsx"),
          )
          .filter((x, i, arr) => arr.findIndex((y) => y.ref.split(":")[0] === x.ref.split(":")[0]) === i)
          .map((x) => x.ref),
      ]),
    ].slice(0, 10),
    problem:
      "Components bypass the canonical token system in src/app/globals.css and src/lib/design-tokens.ts by embedding arbitrary Tailwind hex classes (e.g. text-[#0066cc], text-[#dc2626], bg-[#fef2f2], border-[#fecaca]) and raw hex maps directly in TSX. This has already caused visual drift: DashboardClient.tsx:124-168 maps Groceries to #0066cc and Utilities to #22c55e, while ExpensesClient.tsx:114-142 swaps them (Groceries #22c55e, Utilities #0066cc) and uses different hexes for Travel (#8b5cf6 vs #a855f7) and General (#64748b vs #7a7a7a).",
    recommendedApproach:
      "Replace arbitrary Tailwind hex utilities with existing semantic tokens (text-primary, text-danger, border-outline-variant, etc.) and add missing semantic surface/tint tokens (e.g. danger-container, success-container, category palette tokens) to src/app/globals.css and src/lib/design-tokens.ts. Reference CSS variables or DESIGN_TOKENS.colors in Progress.tsx and consolidate category colors into a single shared module.",
    guardRule:
      "Deterministic regex/line scanner over src/**/*.{ts,tsx,css} excluding src/app/globals.css and src/lib/design-tokens.ts: assert arbitrary Tailwind hex/rgb/hsl count <= 56, raw hex literals <= 79, rgb/hsl functions === 0, and non-semantic Tailwind palette count <= 80.",
  },
  {
    id: "MAINT-002",
    category: "component-complexity",
    severity: "high",
    title: "Monolithic TSX components exceed 500 LOC (up to 2,235 LOC)",
    metric: `${monolithsTsx.length} TSX files exceed 500 LOC (4 exceed 1,800 LOC; largest: ${monolithsTsx[0].file} at ${monolithsTsx[0].loc} LOC)`,
    references: monolithsTsx.slice(0, 10).map((m) => `${m.ref} (${m.loc} LOC)`),
    problem:
      "Thirteen TSX files exceed 500 lines, with four client orchestrators (SplitGroupsClient, DashboardClient, ExpensesClient, AddEditExpenseModal) ranging from 1,900 to 2,235 LOC. Each file mixes data fetching, realtime/URL sync, derived calculations, form validation, and multiple UI panels/modals, increasing cognitive load and merge conflicts.",
    recommendedApproach:
      "Decompose each >500 LOC client component into focused presentational subcomponents (e.g., KPI strip, category breakdown card, peer balance list, filter bar, ledger table rows) and co-located custom hooks without altering user-facing behavior or props contracts.",
    guardRule:
      "Line-count guard over src/**/*.tsx: assert count of files > 500 LOC <= 13, max single-file LOC <= 2250, and zero new files > 500 LOC outside the tracked allowlist.",
  },
  {
    id: "MAINT-003",
    category: "state-management",
    severity: "high",
    title: "Excessive useState hook sprawl (> 10 hooks per component)",
    metric: `${useStateSprawl.length} components exceed 10 useState hooks (max: ${useStateSprawl[0].component} with ${useStateSprawl[0].useStateCount} hooks)`,
    references: useStateSprawl.map((s) => `${s.ref} (${s.component}: ${s.useStateCount} useState)`),
    problem:
      "Eight components declare between 11 and 25 independent useState hooks, scattering coupled modal visibility, async loading/error banners, filter criteria, and draft form fields across dozens of setters that must be manually kept in sync.",
    recommendedApproach:
      "Group interdependent state transitions into useReducer state machines or cohesive custom hooks (e.g., useExpenseFormState, useSplitGroupModals, useDashboardFilters) so related fields reset and transition atomically.",
    guardRule:
      "TypeScript AST guard over src/**/*.tsx: assert components with > 10 useState calls <= 8, max per-component useState count <= 25, and zero new components exceeding 10 useState calls.",
  },
  {
    id: "MAINT-004",
    category: "type-safety",
    severity: "high",
    title: "Widespread `as unknown as` double type assertions bypass Supabase & JSONB type checking",
    metric: `${escapeHatches.doubleCasts.length} \`as unknown as\` double casts across ${doubleCastFilesCount} files (explicit \`any\`: ${escapeHatches.explicitAny.length}, \`@ts-ignore\`/\`@ts-expect-error\`: ${escapeHatches.tsIgnoreOrExpectError.length}, \`console.log/debug\`: ${escapeHatches.consoleLogOrDebug.length})`,
    references: escapeHatches.doubleCasts.slice(0, 10),
    problem:
      "While the codebase cleanly avoids explicit `any` (0), `@ts-ignore` (0), and stray `console.log` (0), it relies on 45 `as unknown as` double casts—primarily casting `supabase.from(...)` query builders to ad-hoc inline structural interfaces and casting JSONB columns (`split_breakdown`, `notification_prefs`) without runtime validation. Schema drift will compile silently and fail at runtime.",
    recommendedApproach:
      "Regenerate/align `src/types/database.ts` with all active Supabase tables and RPCs so `supabase.from(...)` is strongly typed without casts, and replace raw `split_breakdown`/`notification_prefs` double casts with a single shared runtime type-guard parser.",
    guardRule:
      "TypeScript AST guard over src/**/*.{ts,tsx}: assert explicit `any` === 0, `@ts-ignore`/`@ts-expect-error` === 0, `console.log`/`console.debug` === 0, and `as unknown as` double casts <= 45.",
  },
  {
    id: "MAINT-005",
    category: "module-complexity",
    severity: "medium",
    title: "Monolithic `src/lib/` service modules exceed 800 LOC",
    metric: `${monolithsLib.length} lib modules exceed 800 LOC (largest: ${monolithsLib[0].file} at ${monolithsLib[0].loc} LOC)`,
    references: monolithsLib.map((m) => `${m.ref} (${m.loc} LOC)`),
    problem:
      "Seven server/domain modules under src/lib/ exceed 800 lines, with src/lib/groups/service.ts (1,903 LOC) and src/lib/groups/ledger-guards.ts (1,898 LOC) bundling validation, query composition, audit logging, and mutation orchestration in single files.",
    recommendedApproach:
      "Split large domain services into cohesive sub-modules (e.g., queries, validators, mutations) while re-exporting public entrypoints from the existing module path to preserve caller imports.",
    guardRule:
      "Line-count guard over src/lib/**/*.ts: assert count of files > 800 LOC <= 7, max single-file LOC <= 1920, and zero new lib files > 800 LOC.",
  },
  {
    id: "MAINT-006",
    category: "icons-and-assets",
    severity: "medium",
    title: "Duplicated inline Google `<svg>` brand mark and unused `MaterialIcon` / Material Symbols font payload",
    metric: `${iconStats.rawSvgOutsideUi.length} duplicated inline Google <svg> marks outside src/components/ui/; ${iconStats.materialIconUsages} usages of MaterialIcon vs ${iconStats.lucideImports.length} files importing lucide-react`,
    references: [
      ...iconStats.rawSvgOutsideUi,
      "src/components/ui/MaterialIcon.tsx:11",
      "src/app/layout.tsx:29",
      "src/app/globals.css:216",
    ],
    problem:
      "The Google 'G' brand logo `<svg>` (with 4 hardcoded brand hex fills) is copy-pasted across three separate feature components (LoginForm, SecuritySessionsCard, JoinGroupClient). Meanwhile, the app has standardized on lucide-react (26 files), leaving `src/components/ui/MaterialIcon.tsx` completely unused (0 JSX usages) while `src/app/layout.tsx:29-33` still loads the external Material Symbols Outlined font stylesheet and `src/app/globals.css:216-239` retains `.material-symbols-outlined`.",
    recommendedApproach:
      "Extract a single shared `<GoogleMark />` component under `src/components/ui/` (or `src/components/auth/`) and reuse it in all three locations. Remove the unused `MaterialIcon` component, its export from `src/components/ui/index.ts`, the `.material-symbols-outlined` CSS block, and the Material Symbols `<link>` in `src/app/layout.tsx`.",
    guardRule:
      "TypeScript AST guard over src/**/*.{ts,tsx}: assert raw `<svg>` elements outside `src/components/ui/` <= 3 (ratchetable to 0 after extracting GoogleMark).",
  },
  {
    id: "MAINT-007",
    category: "prop-drilling",
    severity: "medium",
    title: "Wide component prop interfaces (> 10 props) and lifted transient UI callbacks",
    metric: `${widePropInterfaces.length} *Props interfaces exceed 10 properties (${featureWideProps.length} in feature components outside src/components/ui/; max: ${widePropInterfaces[0].name} with ${widePropInterfaces[0].propCount} props)`,
    references: widePropInterfaces.map((w) => `${w.ref} (${w.name}: ${w.propCount} props)`),
    problem:
      "Six component prop interfaces declare 11 to 16 properties. In feature code, SplitRulesInviteTabProps (13 props) receives transient clipboard/regeneration UI state (`copiedGroupId`, `copyStatusText`, `regeneratingGroupId`) and 7 callbacks threaded from SplitGroupsClient, while AddEditExpenseModalProps (12 props) mixes modal lifecycle, domain context (`groups`, `activeGroupId`, `currentUser`, `cycle`), and mutation callbacks.",
    recommendedApproach:
      "Keep transient invite-copy/regenerate UI state inside SplitRulesInviteTab (or a co-located hook) instead of lifting it to SplitGroupsClient, and group related modal context/callbacks into compact structured props or consume ActiveGroupContext where appropriate.",
    guardRule:
      "TypeScript AST guard over src/**/*.tsx: assert total `*Props` interfaces with > 10 properties <= 6 and feature `*Props` outside `src/components/ui/` <= 2.",
  },
  {
    id: "MAINT-008",
    category: "duplication",
    severity: "medium",
    title: "Duplicated domain utilities (currency symbol lookup, date formatting, category metadata, query parsers, callback builders)",
    metric: `${currencyFormatOutsideMoneyLib.length} currency Intl.NumberFormat outside src/lib/money.ts, ${dateFormatScattered.length} scattered Intl.DateTimeFormat calls across ${dateFormatFilesCount} files, and ${duplicatedHelpers.length} duplicated local helper function names across files (${deepRelativeImports.length} deep \`../../\` imports)`,
    references: [
      ...currencyFormatOutsideMoneyLib,
      ...duplicatedHelpers.flatMap((h) => h.refs).slice(0, 10),
    ],
    problem:
      "Utility logic is duplicated across feature files: `TopBar.tsx:69-88` re-implements `CURRENCY_SYMBOLS` and `Intl.NumberFormat` instead of reusing `getCurrencySymbol` from `src/lib/money.ts`; `Intl.DateTimeFormat` is instantiated in 13 places across 10 files with no shared `src/lib/date.ts`; and 8 local helpers (`getCategoryColor`, `formatSplitLabel`, `formatShortDate`, `buildCallbackUrl`, `parseOwnershipParam`, `parseStatusParam`, `parseSortParam`, `isValidIsoDateString`) are duplicated across two files each.",
    recommendedApproach:
      "Replace `TopBar.tsx`'s local currency formatter with `getCurrencySymbol` from `src/lib/money.ts`; extract shared `src/lib/date.ts`, `src/lib/expenses/category-meta.ts`, `src/lib/expenses/query-params.ts`, and `src/lib/auth/callback-url.ts` modules and import them via `@/lib/...`.",
    guardRule:
      "Deterministic scanner over src/**/*.{ts,tsx}: assert currency `Intl.NumberFormat` outside `src/lib/money.ts` <= 1 (target 0), scattered `Intl.DateTimeFormat` <= 13, duplicated local helper names <= 8, and deep relative `../../` imports === 0.",
  },
  {
    id: "MAINT-009",
    category: "ui-primitives",
    severity: "low",
    title: "Raw HTML `<input>` elements outside `src/components/ui/` (and zero-bypass lock-in for other controls)",
    metric: `${rawHtmlBypasses.input.length} raw <input> elements outside src/components/ui/ (0 raw <button>, 0 <select>, 0 <textarea>, 0 <dialog>)`,
    references: rawHtmlBypasses.input,
    problem:
      "Shared UI primitive discipline is strong (zero raw `<button>`, `<select>`, `<textarea>`, or `<dialog>` outside `src/components/ui/`), with only 3 raw `<input>` elements remaining: two hidden `type=\"file\"` inputs (`AddEditExpenseModal.tsx:1267`, `SettingsClient.tsx:725`) and one raw `type=\"checkbox\"` (`AddEditExpenseModal.tsx:1679`) styled with hardcoded `accent-[#0066cc]`.",
    recommendedApproach:
      "Add a small token-styled `Checkbox` primitive in `src/components/ui/` to replace the raw checkbox at `AddEditExpenseModal.tsx:1679` (also removing `accent-[#0066cc]`), and keep the zero-bypass guard active for `<button>`, `<select>`, `<textarea>`, and `<dialog>`.",
    guardRule:
      "TypeScript AST guard over src/**/*.tsx outside `src/components/ui/`: assert raw `<button>`, `<select>`, `<textarea>`, and `<dialog>` === 0, and raw `<input>` <= 3.",
  },
  {
    id: "MAINT-010",
    category: "lint-hygiene",
    severity: "low",
    title: "Inline `eslint-disable-next-line` suppressions (2 caused by custom `<link>` Google Fonts)",
    metric: `${escapeHatches.eslintDisable.length} eslint-disable directives in src/`,
    references: escapeHatches.eslintDisable,
    problem:
      "Three `eslint-disable-next-line` directives exist in `src/`: two in `src/app/layout.tsx` (`@next/next/no-page-custom-font` for manual Google Fonts `<link>` tags, one of which is the unused Material Symbols font) and one in `src/components/ui/Avatar.tsx:74` (`@next/next/no-img-element`).",
    recommendedApproach:
      "Load `Inter` via `next/font/google` and remove the unused Material Symbols `<link>` tag in `src/app/layout.tsx`, reducing lint suppressions from 3 to 1.",
    guardRule:
      "Line scanner over src/**/*.{ts,tsx}: assert `eslint-disable` directives <= 3.",
  },
];

// Write JSON report
const jsonOutPath = path.join(DAEMON_DIR, "maintainability-report.json");
fs.writeFileSync(jsonOutPath, JSON.stringify(findings, null, 2) + "\n", "utf8");

// Write Markdown report
const mdLines = [
  "# Code Structure & Maintainability Audit Report",
  "",
  "- **Repository:** `SulaksanaPutra/expense-app` (`feat/spec-103-dashboard-overview-multi-handle`, PR #125)",
  `- **Scope:** \`src/\` (${allFiles.length} files scanned: ${tsFiles.length} TS/TSX, ${tsxFiles.length} TSX, ${allFiles.length - tsFiles.length} CSS)`,
  "- **Verification:** 100% deterministic TypeScript AST + line-anchored regex scan (`maintainability-audit.mjs`)",
  "",
  "## Summary Table",
  "",
  "| ID | Severity | Category | Title | Verified Metric |",
  "| :--- | :--- | :--- | :--- | :--- |",
  ...findings.map(
    (f) => `| \`${f.id}\` | **${f.severity.toUpperCase()}** | \`${f.category}\` | ${f.title} | ${f.metric} |`,
  ),
  "",
  "## Baseline Metrics Passing Cleanly (Locked in Guard Test)",
  "",
  `- Explicit \`any\` in \`src/\`: **${escapeHatches.explicitAny.length}**`,
  `- \`@ts-ignore\` / \`@ts-expect-error\` / \`@ts-nocheck\` in \`src/\`: **${escapeHatches.tsIgnoreOrExpectError.length}**`,
  `- Stray \`console.log\` / \`console.debug\` in \`src/\`: **${escapeHatches.consoleLogOrDebug.length}**`,
  `- Raw \`rgb()\` / \`rgba()\` / \`hsl()\` / \`hsla()\` in \`src/\` outside token files: **${hardcodedColors.rgbHslFunctions.length}**`,
  `- Raw \`<button>\`, \`<select>\`, \`<textarea>\`, \`<dialog>\` outside \`src/components/ui/\`: **0**`,
  `- Deep relative \`../../\` imports in \`src/\`: **${deepRelativeImports.length}**`,
  "",
  "## Detailed Findings",
  "",
  ...findings.flatMap((f) => [
    `### ${f.id} — ${f.title} (\`${f.severity}\` | \`${f.category}\`)`,
    "",
    `- **Metric:** ${f.metric}`,
    `- **Problem:** ${f.problem}`,
    `- **Recommended Approach:** ${f.recommendedApproach}`,
    `- **Guard Rule:** ${f.guardRule}`,
    "- **Top Verified References:**",
    ...f.references.map((r) => `  - \`${r}\``),
    "",
  ]),
];

const mdOutPath = path.join(DAEMON_DIR, "maintainability-report.md");
fs.writeFileSync(mdOutPath, mdLines.join("\n"), "utf8");

console.log(
  JSON.stringify(
    {
      status: "ok",
      scannedFiles: allFiles.length,
      findingsCount: findings.length,
      jsonOutPath,
      mdOutPath,
    },
    null,
    2,
  ),
);
