#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-typed-constants.mjs
 *
 * Deterministic Tier 1 AST guard prohibiting direct string literals in
 * `src/controllers/**` and `src/services/**`.
 *
 * Controllers and services MUST reference typed `enum` or `as const` constants
 * defined in `src/types/<domain>.ts` (or `src/types/common.ts` for cross-domain
 * constants outside a single DB domain scope), or canonical error definitions in
 * `@/lib/errors`.
 *
 * Exports:
 *   - auditTypedConstants(rootDir, options)
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-typed-constants.mjs [--root=.] [--json] [--verbose] [--rule=<ruleId>] [--path=<prefix1,prefix2>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx"]);

const SUPABASE_QUERY_METHODS = new Set([
  "from",
  "rpc",
  "select",
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "in",
  "is",
  "ilike",
  "like",
  "not",
  "or",
  "order",
  "contains",
  "containedBy",
  "overlaps",
  "match",
  "filter",
  "textSearch",
  "rangeGt",
  "rangeGte",
  "rangeLt",
  "rangeLte",
  "rangeAdjacent",
]);

const SUPABASE_OPTION_KEYS = new Set([
  "count",
  "onConflict",
  "referencedTable",
  "foreignTable",
  "cacheControl",
]);

const TYPEOF_VALUES = new Set([
  "string",
  "number",
  "boolean",
  "object",
  "undefined",
  "function",
  "symbol",
  "bigint",
]);

const ENCODING_VALUES = new Set([
  "utf8",
  "utf-8",
  "hex",
  "base64",
  "base64url",
  "ascii",
  "latin1",
]);

const STRING_DELIM_METHODS = new Set([
  "split",
  "join",
  "replace",
  "replaceAll",
  "startsWith",
  "endsWith",
  "includes",
  "indexOf",
  "lastIndexOf",
  "padStart",
  "padEnd",
]);

const FETCH_HTTP_METHODS = new Set([
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
]);

const FETCH_CACHE_MODES = new Set([
  "default",
  "no-store",
  "reload",
  "no-cache",
  "force-cache",
  "only-if-cached",
]);

const CONSOLE_METHODS = new Set(["warn", "error", "info", "debug"]);

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === "out" ||
      entry.name === "build" ||
      entry.name === "coverage"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, out);
    } else if (
      entry.isFile() &&
      CODE_EXTENSIONS.has(path.extname(entry.name)) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function getLine(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function parseSourceFile(fullPath) {
  const text = fs.readFileSync(fullPath, "utf8");
  const scriptKind = fullPath.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : ts.ScriptKind.TS;
  return ts.createSourceFile(
    fullPath,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
}

function getPropNameText(propName) {
  if (!propName) return null;
  if (
    ts.isIdentifier(propName) ||
    ts.isStringLiteral(propName) ||
    ts.isNumericLiteral(propName)
  ) {
    return propName.text;
  }
  return null;
}

function isEmptyOrPunctuation(text) {
  return text === "" || /^[^A-Za-z0-9]+$/.test(text);
}

function isPropertyKey(node) {
  const p = node.parent;
  return (
    (ts.isPropertyAssignment(p) && p.name === node) ||
    (ts.isPropertySignature(p) && p.name === node) ||
    (ts.isMethodDeclaration(p) && p.name === node)
  );
}

function isTypeofComparison(node) {
  const p = node.parent;
  if (!ts.isBinaryExpression(p) || !TYPEOF_VALUES.has(node.text)) {
    return false;
  }
  const other = p.left === node ? p.right : p.left;
  return ts.isTypeOfExpression(other);
}

function isSupabaseSchemaString(node, sf) {
  const p = node.parent;
  if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression)) {
    const method = p.expression.name.text;
    if (SUPABASE_QUERY_METHODS.has(method)) {
      const recvText = p.expression.expression.getText(sf);
      const looksLikeSupabaseChain =
        method === "from" ||
        method === "rpc" ||
        /(?:supabase|client|db|query|builder|\.from\s*\(|\.select\s*\(|\.insert\s*\(|\.update\s*\(|\.delete\s*\(|\.eq\s*\()/i.test(
          recvText,
        );
      if (looksLikeSupabaseChain) {
        if (p.arguments[0] === node) return true;
        if (method === "not" && p.arguments[1] === node) return true;
      }
    }
  }
  if (ts.isPropertyAssignment(p) && p.initializer === node) {
    const key = getPropNameText(p.name);
    if (key && SUPABASE_OPTION_KEYS.has(key)) return true;
  }
  return false;
}

function isEncodingArg(node) {
  const p = node.parent;
  if (!ts.isCallExpression(p) || !ENCODING_VALUES.has(node.text)) {
    return false;
  }
  if (ts.isPropertyAccessExpression(p.expression)) {
    const m = p.expression.name.text;
    return m === "from" || m === "toString" || m === "digest" || m === "update";
  }
  return false;
}

function isStringDelimiterArg(node) {
  const p = node.parent;
  if (!ts.isCallExpression(p) || !ts.isPropertyAccessExpression(p.expression)) {
    return false;
  }
  const m = p.expression.name.text;
  if (!STRING_DELIM_METHODS.has(m)) return false;
  if (p.arguments[0] === node) {
    // Only exempt punctuation / short non-alphabetic delimiters (e.g. ",", "-", "/", " ")
    // so domain strings like status.includes("ACTIVE") are not bypassed.
    // Only exempt non-alphabetic delimiters or 1-char tokens so domain strings like .split("ACTIVE") are not bypassed
    return !/[A-Za-z]{2,}/.test(node.text);
  }
  if (
    (m === "padStart" || m === "padEnd") &&
    p.arguments[1] === node &&
    node.text.length <= 1
  ) {
    return true;
  }
  return false;
}

function isConsoleDiagnosticArg(node) {
  const p = node.parent;
  if (!ts.isCallExpression(p) || !ts.isPropertyAccessExpression(p.expression)) {
    return false;
  }
  return (
    ts.isIdentifier(p.expression.expression) &&
    p.expression.expression.text === "console" &&
    CONSOLE_METHODS.has(p.expression.name.text) &&
    p.arguments[0] === node
  );
}

function isFetchProtocolOption(node) {
  const p = node.parent;
  if (!ts.isPropertyAssignment(p) || p.initializer !== node) return false;
  const key = getPropNameText(p.name);
  const objLit = p.parent;
  if (!ts.isObjectLiteralExpression(objLit)) return false;
  const callExpr = objLit.parent;
  if (
    !ts.isCallExpression(callExpr) ||
    !ts.isIdentifier(callExpr.expression) ||
    callExpr.expression.text !== "fetch"
  ) {
    return false;
  }
  if (key === "method" && FETCH_HTTP_METHODS.has(node.text)) return true;
  if (key === "cache" && FETCH_CACHE_MODES.has(node.text)) return true;
  return false;
}

function isUrlPathOrSearchParamKey(node, sf) {
  // Only exempt genuine URL paths (lowercase path segments, 2+ segments, or inside URL/fetch/redirect calls), not "/ACTIVE"
  if (
    /^\/(?:[a-z0-9_\-:.{}?=&%]+(?:\/[a-z0-9_\-:.{}?=&%]*)+|(?:api|auth|login|logout|groups|expenses|settlements|settings|dashboard|invites|health|webhooks)(?:\/.*)?)$/i.test(
      node.text,
    ) &&
    !/^\/[A-Z][A-Z0-9_]{2,}$/.test(node.text)
  ) {
    return true;
  }
  const p = node.parent;
  if (
    ts.isNewExpression(p) &&
    ts.isIdentifier(p.expression) &&
    p.expression.text === "URL" &&
    /^https?:\/\//i.test(node.text)
  ) {
    return true;
  }
  if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression)) {
    const m = p.expression.name.text;
    const recv = p.expression.expression.getText(sf);
    if (
      /searchParams\b/.test(recv) &&
      (m === "set" ||
        m === "get" ||
        m === "delete" ||
        m === "has" ||
        m === "append") &&
      p.arguments[0] === node
    ) {
      return true;
    }
  }
  return false;
}

function isRegExpArg(node) {
  const p = node.parent;
  if (!(
    (ts.isNewExpression(p) || ts.isCallExpression(p)) &&
    ts.isIdentifier(p.expression) &&
    p.expression.text === "RegExp"
  )) {
    return false;
  }
  if (p.arguments?.[1] === node) {
    return /^[gimsuydv]*$/.test(node.text);
  }
  return /[\\^$.*+?()[\]{}|]/.test(node.text);
}

function isExemptTechnicalString(node, sf) {
  return (
    isEmptyOrPunctuation(node.text) ||
    isPropertyKey(node) ||
    isTypeofComparison(node) ||
    isSupabaseSchemaString(node, sf) ||
    isEncodingArg(node) ||
    isStringDelimiterArg(node) ||
    isConsoleDiagnosticArg(node) ||
    isFetchProtocolOption(node) ||
    isUrlPathOrSearchParamKey(node, sf) ||
    isRegExpArg(node)
  );
}

function checkControllerOrServiceFile(sf, rel, add) {
  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      return;
    }
    if (ts.isLiteralTypeNode(node)) {
      return;
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!isExemptTechnicalString(node, sf)) {
        add(
          "no-direct-strings-in-controller-or-service",
          rel,
          getLine(sf, node),
          `Direct string literal ${JSON.stringify(node.text)} is forbidden in ${rel}; use a typed enum or as-const constant from src/types/<domain>.ts (or src/types/common.ts for cross-domain constants, or @/lib/errors for error codes).`,
        );
      }
      return;
    }

    if (ts.isTemplateExpression(node)) {
      const staticText =
        node.head.text + node.templateSpans.map((s) => s.literal.text).join("");
      const isUrlTemplate = /^\/|^https?:\/\//i.test(node.head.text);
      if (
        !isUrlTemplate &&
        /[A-Za-z]{2,}/.test(staticText) &&
        !isConsoleDiagnosticArg(node)
      ) {
        add(
          "no-direct-strings-in-controller-or-service",
          rel,
          getLine(sf, node),
          `Direct template string literal in ${rel} must use typed constants from src/types/<domain>.ts or @/lib/errors.`,
        );
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
}

function isValidAsConstInitializer(init) {
  if (!init) return false;
  if (ts.isAsExpression(init)) {
    const typeText = init.type.getText();
    if (typeText !== "const") return false;
    let inner = init.expression;
    while (ts.isParenthesizedExpression(inner)) inner = inner.expression;
    if (ts.isCallExpression(inner) || ts.isNewExpression(inner)) {
      return false;
    }
    return true;
  }
  if (ts.isSatisfiesExpression(init)) {
    return isValidAsConstInitializer(init.expression);
  }
  return false;
}

function checkCommonTypesContract(rootDir, add) {
  const commonPath = path.join(rootDir, "src", "types", "common.ts");
  const indexPath = path.join(rootDir, "src", "types", "index.ts");
  const commonRel = "src/types/common.ts";
  const indexRel = "src/types/index.ts";

  if (!fs.existsSync(commonPath)) {
    add(
      "types-common-constants-contract",
      commonRel,
      1,
      `Missing ${commonRel}; define shared non-domain enums and as-const constants in src/types/common.ts and re-export from src/types/index.ts.`,
    );
    return 0;
  }

  const sf = parseSourceFile(commonPath);

  for (const stmt of sf.statements) {
    if (
      ts.isImportDeclaration(stmt) &&
      ts.isStringLiteral(stmt.moduleSpecifier)
    ) {
      const spec = stmt.moduleSpecifier.text;
      const isSiblingType =
        (spec.startsWith("./") && !spec.startsWith("./database")) ||
        (spec.startsWith("@/types/") && spec !== "@/types/database");
      if (!isSiblingType) {
        add(
          "types-common-constants-contract",
          commonRel,
          getLine(sf, stmt),
          `Forbidden import "${spec}" in ${commonRel}; src/types/common.ts may only import sibling src/types/ modules (never database.ts or runtime layers).`,
        );
      }
    } else if (ts.isInterfaceDeclaration(stmt)) {
      add(
        "types-common-constants-contract",
        commonRel,
        getLine(sf, stmt),
        `Interface "${stmt.name.text}" is forbidden in ${commonRel}; src/types/common.ts must contain only shared enums, as-const constants, and derived union types (move data shapes to src/dto/ or DB entities to src/types/<table-slug>.ts).`,
      );
    } else if (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) {
      add(
        "types-common-constants-contract",
        commonRel,
        getLine(sf, stmt),
        `Runtime function/class declaration is forbidden in ${commonRel}; only enums, pure as-const constants, and derived union types are allowed.`,
      );
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      const typeText = stmt.type.getText(sf);
      const isDerivedUnion = /\btypeof\s+[A-Za-z0-9_]+/.test(typeText);
      if (!isDerivedUnion) {
        add(
          "types-common-constants-contract",
          commonRel,
          getLine(sf, stmt),
          `Type alias "${stmt.name.text}" in ${commonRel} must derive from an as-const constant (e.g. (typeof X)[keyof typeof X]); move object shapes to src/dto/.`,
        );
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!isValidAsConstInitializer(decl.initializer)) {
          const name = ts.isIdentifier(decl.name) ? decl.name.text : "<expr>";
          add(
            "types-common-constants-contract",
            commonRel,
            getLine(sf, decl),
            `Constant "${name}" in ${commonRel} must be declared with "as const" (or as a TypeScript enum).`,
          );
        }
      }
    } else if (!ts.isEnumDeclaration(stmt)) {
      add(
        "types-common-constants-contract",
        commonRel,
        getLine(sf, stmt),
        `Unexpected statement in ${commonRel}; only exported enums, as-const constants, and derived union types are permitted.`,
      );
    }
  }

  if (fs.existsSync(indexPath)) {
    const indexSf = parseSourceFile(indexPath);
    let reExportsCommon = false;
    for (const stmt of indexSf.statements) {
      if (
        ts.isExportDeclaration(stmt) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        stmt.moduleSpecifier.text === "./common"
      ) {
        reExportsCommon = true;
        break;
      }
    }
    if (!reExportsCommon) {
      add(
        "types-common-constants-contract",
        indexRel,
        1,
        `${indexRel} must re-export "./common" (export * from "./common";) so cross-domain constants are available via @/types.`,
      );
    }
  }

  return 1;
}

function matchesPathPrefix(fileRel, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  const norm = fileRel.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((p) => norm.startsWith(p));
}

export function auditTypedConstants(rootDir = process.cwd(), options = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const srcDir = path.join(resolvedRoot, "src");
  const violations = [];
  const filesScanned = {
    controllers: 0,
    services: 0,
    commonTypes: 0,
  };

  const add = (ruleId, file, line, message) => {
    violations.push({ ruleId, file, line, message });
  };

  for (const full of walkTsFiles(path.join(srcDir, "controllers")).sort()) {
    const rel = toPosixRel(resolvedRoot, full);
    filesScanned.controllers += 1;
    checkControllerOrServiceFile(parseSourceFile(full), rel, add);
  }

  for (const full of walkTsFiles(path.join(srcDir, "services")).sort()) {
    const rel = toPosixRel(resolvedRoot, full);
    filesScanned.services += 1;
    checkControllerOrServiceFile(parseSourceFile(full), rel, add);
  }

  filesScanned.commonTypes = checkCommonTypesContract(resolvedRoot, add);

  const ruleFilter = options.rule ?? null;
  const pathPrefixes = options.paths ?? null;
  const filtered = violations.filter((v) => {
    if (ruleFilter && v.ruleId !== ruleFilter) return false;
    if (pathPrefixes && !matchesPathPrefix(v.file, pathPrefixes)) return false;
    return true;
  });

  const summaryByRule = {};
  for (const v of filtered) {
    summaryByRule[v.ruleId] = (summaryByRule[v.ruleId] ?? 0) + 1;
  }

  return {
    ok: filtered.length === 0,
    filesScanned,
    totalViolations: filtered.length,
    summaryByRule,
    violations: filtered,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    verbose: false,
    rule: null,
    paths: null,
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg.startsWith("--root=")) {
      args.root = path.resolve(arg.slice("--root=".length));
    } else if (arg.startsWith("--rule=")) {
      args.rule = arg.slice("--rule=".length);
    } else if (arg.startsWith("--path=")) {
      args.paths = arg
        .slice("--path=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const result = auditTypedConstants(args.root, {
    rule: args.rule,
    paths: args.paths,
  });

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    const total =
      result.filesScanned.controllers +
      result.filesScanned.services +
      result.filesScanned.commonTypes;
    console.log(
      `[tier1:typed-constants] PASS — scanned ${total} file(s) with 0 direct-string or common-type violations.`,
    );
  } else {
    const byRule = new Map();
    for (const v of result.violations) {
      const list = byRule.get(v.ruleId) ?? [];
      list.push(v);
      byRule.set(v.ruleId, list);
    }
    console.log(
      `[tier1:typed-constants] FAIL — ${result.totalViolations} violation(s) across ${byRule.size} rule(s):\n`,
    );
    const maxPerRule = args.verbose ? Infinity : 15;
    for (const [ruleId, list] of byRule.entries()) {
      console.log(`  [${ruleId}] (${list.length})`);
      for (const v of list.slice(0, maxPerRule)) {
        console.log(`    - ${v.file}:${v.line} — ${v.message}`);
      }
      if (list.length > maxPerRule) {
        console.log(
          `    ... and ${list.length - maxPerRule} more (run with --verbose to list all)`,
        );
      }
    }
  }

  process.exit(result.ok ? 0 : 1);
}

const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
