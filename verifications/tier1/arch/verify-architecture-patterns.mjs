#!/usr/bin/env node
/**
 * verifications/tier1/arch/verify-architecture-patterns.mjs
 *
 * Deterministic Tier 1 AST architecture pattern guard for LedgerSplit.
 * Uses TypeScript's Compiler API (already installed in devDependencies) — zero LLM calls.
 *
 * CLI usage:
 *   node verifications/tier1/arch/verify-architecture-patterns.mjs [--root=.] [--json] [--verbose] [--rule=<ruleId>] [--path=<prefix1,prefix2>]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const CODE_EXTENSIONS = new Set([".ts", ".tsx"]);

/** Single-table ownership map for src/services/<domain>.service.ts (ADR-0011 #7). */
const SERVICE_OWNED_TABLES = {
  account: new Set([]),
  "audit-logs": new Set(["group_audit_logs"]),
  auth: new Set([]),
  "billing-cycles": new Set(["billing_cycles"]),
  cron: new Set([]), // Cron orchestrates via RPC/services, not direct multi-table queries
  dashboard: new Set([]),
  "expense-adjustments": new Set(["expense_adjustments"]),
  "expense-reports": new Set(["expense_reports"]),
  "expense-revisions": new Set(["expense_revisions"]),
  expenses: new Set(["expenses"]),
  fx: new Set(["fx_rates"]),
  "group-balances": new Set(["group_balances"]),
  "group-cycle-summaries": new Set(["group_cycle_summaries"]),
  "group-debts": new Set(["group_debts"]),
  "group-invites": new Set(["group_invites"]),
  "group-members": new Set(["group_members"]),
  "group-settings": new Set(["group_settings"]),
  groups: new Set(["groups"]),
  health: new Set([]),
  notifications: new Set(["notifications"]),
  realtime: new Set([]),
  receipts: new Set([]),
  reminders: new Set(["reminder_logs"]),
  "report-outbox": new Set(["report_outbox"]),
  search: new Set([]),
  "security-sessions": new Set([]),
  session: new Set([]),
  settings: new Set([]),
  "settlement-handles": new Set(["settlement_handles"]),
  settlements: new Set(["settlements"]),
  shell: new Set([]),
  transactions: new Set([]),
  "user-settings": new Set(["user_settings"]),
  users: new Set(["users"]),
};

const ALLOWED_META_KEYS = new Set([
  "pagination",
  "truncated",
  "totalCount",
  "limit",
  "groupId",
  "cycleSlug",
  "lastSyncedAt",
]);

const HTTP_STATUS_CODES = new Set([400, 401, 403, 404, 409, 422, 429, 500, 503]);

const BANNED_VERB_PREFIX_RE = /^(append|fetch|load|build)(?:[A-Z]|$)/i;
const NON_SCOPED_DELETE_RE = /^delete(?!By[A-Z])[A-Z][A-Za-z0-9]*$/;
const REDUNDANT_CRUD_VERB_RE = /^(get|list|create|update|delete|remove)([A-Z][A-Za-z0-9]*)$/;

const MAGIC_DOMAIN_STRINGS = new Set([
  "ACTIVE",
  "ARCHIVED",
  "ADMIN",
  "MEMBER",
  "FORMER_MEMBER",
  "OPEN",
  "CLOSED",
  "PENDING_CONFIRMATION",
  "AUTO_SETTLED",
  "MEMBER_JOINED",
  "MEMBER_REJOINED",
  "MEMBER_REMOVED",
  "MEMBER_MARKED_FORMER",
  "MEMBER_LEFT",
  "MEMBER_ROLE_CHANGED",
  "INVITE_LINK_REGENERATED",
  "BILLING_CYCLE_CLOSED",
  "CYCLE_CLOSE_REMINDER",
  "GROUP_CREATED",
  "RATIOS_UPDATED",
  "SPLIT_MODE_CHANGED",
  "GROUP_ARCHIVED",
  "GROUP_UNARCHIVED",
  "ARCHIVE_RULES_UPDATED",
  "EQUAL",
  "PERCENTAGE",
  "EXACT",
  "SHARES",
  "VENMO",
  "ZELLE",
  "CASH_APP",
  "PAYPAL",
  "WISE",
  "REVOLUT",
  "BANK_TRANSFER",
  "CUSTOM",
]);

const MAX_CONTROLLER_OR_SERVICE_LINES = 350;
const NEXT_APP_RESERVED_FILES = new Set([
  "page.tsx",
  "layout.tsx",
  "loading.tsx",
  "error.tsx",
  "global-error.tsx",
  "not-found.tsx",
  "template.tsx",
  "default.tsx",
  "route.ts",
]);
const ALLOWED_DTO_SUFFIX_RE = /(?:Input|Output|Request|Resource|Response)$/;
const KEBAB_FILENAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:ts|tsx)$/;
const SHARED_CROSS_CUTTING_SERVICES = new Set([
  "session",
  "users",
  "transactions",
]);

const SERVER_UI_FORMATTER_MODULES = new Set([
  "@/utils/money",
  "@/utils/formatters",
]);

const HTTP_MIDDLEWARE_ONLY_MODULES = new Set(["@/lib/security/rate-limit"]);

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
    } else if (entry.isFile() && CODE_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

function toPosixRel(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).replace(/\\/g, "/");
}

function resolveLocalImportRel(rootDir, srcDir, fromFullPath, spec) {
  let baseTarget = null;
  if (spec.startsWith("@/")) {
    baseTarget = path.join(srcDir, spec.slice(2));
  } else if (spec.startsWith("./") || spec.startsWith("../")) {
    baseTarget = path.resolve(path.dirname(fromFullPath), spec);
  } else {
    return null;
  }

  const candidates = [
    baseTarget,
    `${baseTarget}.ts`,
    `${baseTarget}.tsx`,
    path.join(baseTarget, "index.ts"),
    path.join(baseTarget, "index.tsx"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return toPosixRel(rootDir, candidate);
    }
  }
  return null;
}

function functionTouchesDbOrIo(sf, fnDecl, localFnMap, visited = new Set()) {
  if (!fnDecl?.body) return false;
  const name = fnDecl.name?.text;
  if (name) {
    if (visited.has(name)) return false;
    visited.add(name);
  }
  const text = fnDecl.body.getText(sf);
  if (
    /\b(?:sessionService|supabase)\b|\.from\s*\(|\.rpc\s*\(|\bfetch\s*\(/.test(
      text,
    )
  ) {
    return true;
  }
  for (const [helperName, helperDecl] of localFnMap.entries()) {
    if (helperName !== name && new RegExp(`\\b${helperName}\\s*\\(`).test(text)) {
      if (functionTouchesDbOrIo(sf, helperDecl, localFnMap, visited)) {
        return true;
      }
    }
  }
  return false;
}

function countExternalIdentifierRefs(sf, fnDecl, targetName) {
  let count = 0;
  function walk(node) {
    if (node === fnDecl) return;
    if (ts.isIdentifier(node) && node.text === targetName) {
      const parent = node.parent;
      const isPropertyKey =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isMethodDeclaration(parent) && parent.name === node) ||
        (ts.isPropertySignature(parent) && parent.name === node);
      if (!isPropertyKey) {
        count += 1;
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  return count;
}

function normalizeTokenStream(text) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true);
  scanner.setText(text);
  const tokens = [];
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) {
    tokens.push(scanner.getTokenText());
  }
  return tokens.join(" ");
}

function normalizeFunctionBody(sf, fnNode) {
  if (!fnNode.body) return "";
  return normalizeTokenStream(fnNode.body.getText(sf));
}

function collectDuplicateBlockCandidates(sf, fnDecl, rel, out) {
  if (!fnDecl.body || !fnDecl.name) return;
  const fnName = fnDecl.name.text;
  const minNormalizedLen = 120;

  function recordChunk(startPos, endPos, rawText) {
    const normalized = normalizeTokenStream(rawText);
    if (normalized.length < minNormalizedLen) return;
    const startLine = sf.getLineAndCharacterOfPosition(startPos).line + 1;
    const endLine = sf.getLineAndCharacterOfPosition(endPos).line + 1;
    out.push({
      file: rel,
      fnName,
      startPos,
      endPos,
      startLine,
      lineCount: endLine - startLine + 1,
      normalized,
    });
  }

  function visitBlock(node) {
    if (ts.isBlock(node)) {
      const stmts = node.statements;
      if (stmts.length >= 3) {
        recordChunk(
          node.getStart(sf),
          node.getEnd(),
          node.getText(sf),
        );
        for (let i = 0; i <= stmts.length - 3; i += 1) {
          const first = stmts[i];
          const last = stmts[i + 2];
          const sliceText = sf
            .getFullText()
            .slice(first.getStart(sf), last.getEnd());
          recordChunk(first.getStart(sf), last.getEnd(), sliceText);
        }
      }
    }
    ts.forEachChild(node, visitBlock);
  }

  visitBlock(fnDecl.body);
}

function getDomainNounVariants(domainSlug) {
  if (!domainSlug) return new Set();
  const camel = kebabToCamel(domainSlug);
  const pascal = camel.charAt(0).toUpperCase() + camel.slice(1);
  const variants = new Set([pascal]);
  if (pascal.endsWith("ies") && pascal.length > 3) {
    variants.add(`${pascal.slice(0, -3)}y`);
  } else if (pascal.endsWith("s") && pascal.length > 1) {
    variants.add(pascal.slice(0, -1));
  } else {
    variants.add(`${pascal}s`);
  }
  return variants;
}

function camelToKebab(str) {
  return str.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function findMatchingSubResourceService(
  domainSlug,
  subNoun,
  serviceDomainSlugs,
) {
  const subKebab = camelToKebab(subNoun);
  const baseSingular = domainSlug.endsWith("s")
    ? domainSlug.slice(0, -1)
    : domainSlug;
  const candidatePrefixes = [domainSlug, baseSingular];

  for (const svcSlug of serviceDomainSlugs) {
    if (svcSlug === domainSlug) continue;
    if (getDomainNounVariants(svcSlug).has(subNoun)) {
      return svcSlug;
    }
    for (const prefix of candidatePrefixes) {
      if (svcSlug === `${prefix}-${subKebab}`) {
        return svcSlug;
      }
    }
  }
  return null;
}

function getCrudVerbViolation(
  name,
  label,
  domainSlug,
  expectedExportName,
  options = {},
) {
  const bannedMatch = BANNED_VERB_PREFIX_RE.exec(name);
  if (bannedMatch) {
    const banned = bannedMatch[1].toLowerCase();
    return `${label} "${name}" uses banned verb "${banned}" (ADR-0011 #11); use standard CRUD verbs (get, list, create, update, remove).`;
  }

  if (domainSlug && domainSlug !== "transactions") {
    if (name === "delete") {
      return `${label} "delete" on "${expectedExportName}" uses the JS reserved keyword "delete" (ADR-0011 #11); rename to "remove" so function and export names match.`;
    }
    const crudMatch = REDUNDANT_CRUD_VERB_RE.exec(name);
    if (crudMatch) {
      const [, verb, noun] = crudMatch;
      const normalizedVerb = verb === "delete" ? "remove" : verb;
      const domainNouns = getDomainNounVariants(domainSlug);
      if (domainNouns.has(noun)) {
        return `${label} "${name}" repeats the domain noun on "${expectedExportName}" (ADR-0011 #11); rename to "${normalizedVerb}".`;
      }
      if (options.isController && options.serviceDomainSlugs) {
        const subService = findMatchingSubResourceService(
          domainSlug,
          noun,
          options.serviceDomainSlugs,
        );
        if (subService) {
          return `${label} "${name}" handles sub-resource "${subService}" inside "${domainSlug}.controller.ts" (ADR-0011 modularity); move it to "${subService}.controller.ts" as "${normalizedVerb}".`;
        }
      }
    }
    if (NON_SCOPED_DELETE_RE.test(name)) {
      return `${label} "${name}" on "${expectedExportName}" uses a non-standard delete name (ADR-0011 #11); rename to "remove" (or "deleteBy...") or move to its owning domain.`;
    }
  }

  return null;
}

function kebabToCamel(str) {
  return str.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function scanComments(sourceFile) {
  const seen = new Map();
  const text = sourceFile.getFullText();

  const recordRanges = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      if (seen.has(r.pos)) continue;
      const { line } = sourceFile.getLineAndCharacterOfPosition(r.pos);
      const preview = text.slice(r.pos, r.end).replace(/\s+/g, " ").slice(0, 60);
      seen.set(r.pos, { line: line + 1, preview });
    }
  };

  function walk(node) {
    recordRanges(ts.getLeadingCommentRanges(text, node.pos));
    recordRanges(ts.getTrailingCommentRanges(text, node.end));
    // Also check inside empty blocks (e.g., catch { // comment })
    if (ts.isBlock(node) && node.statements.length === 0) {
      const openBracePos = node.getStart(sourceFile);
      recordRanges(ts.getLeadingCommentRanges(text, openBracePos + 1));
      recordRanges(ts.getTrailingCommentRanges(text, openBracePos + 1));
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  if (sourceFile.endOfFileToken) {
    recordRanges(ts.getLeadingCommentRanges(text, sourceFile.endOfFileToken.pos));
  }

  return Array.from(seen.values()).sort((a, b) => a.line - b.line);
}

function getLine(sourceFile, node) {
  const { line } = sourceFile.getLineAndCharacterOfPosition(
    node.getStart(sourceFile),
  );
  return line + 1;
}

function hasExportModifier(node) {
  return Boolean(
    node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
  );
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

function isSimplePrimitiveTypeNode(typeNode) {
  if (!typeNode) return true;
  if (
    typeNode.kind === ts.SyntaxKind.StringKeyword ||
    typeNode.kind === ts.SyntaxKind.NumberKeyword ||
    typeNode.kind === ts.SyntaxKind.BooleanKeyword ||
    typeNode.kind === ts.SyntaxKind.NullKeyword ||
    typeNode.kind === ts.SyntaxKind.UndefinedKeyword ||
    typeNode.kind === ts.SyntaxKind.LiteralType
  ) {
    return true;
  }
  if (ts.isUnionTypeNode(typeNode)) {
    return typeNode.types.every(isSimplePrimitiveTypeNode);
  }
  if (ts.isTypeReferenceNode(typeNode)) {
    const name = typeNode.typeName.getText();
    // Known scalar alias types (Uuid, CurrencyCode, IsoDateString, enums, etc.)
    if (
      name === "Uuid" ||
      name === "CurrencyCode" ||
      name === "IsoDateString" ||
      name.endsWith("Status") ||
      name.endsWith("Role") ||
      name.endsWith("Type") ||
      name.endsWith("Mode") ||
      name.endsWith("Method") ||
      name.endsWith("Rail") ||
      name.endsWith("Action") ||
      name.endsWith("Category") ||
      name.endsWith("Provider")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Computes the nesting depth of a TypeNode within DTO interfaces.
 * Depth 0 = scalar/primitive.
 * Depth 1 = array of scalars, OR flat object / *Resource containing only depth-0 scalars.
 * Depth >= 2 = array of objects with nested objects/arrays, OR object with nested object/array > 1 sub-level.
 */
function computeTypeNestingDepth(typeNode, interfaceMap, visited = new Set()) {
  if (!typeNode) return 0;
  if (isSimplePrimitiveTypeNode(typeNode)) return 0;

  if (ts.isParenthesizedTypeNode(typeNode)) {
    return computeTypeNestingDepth(typeNode.type, interfaceMap, visited);
  }

  if (ts.isUnionTypeNode(typeNode)) {
    let maxDepth = 0;
    for (const member of typeNode.types) {
      const d = computeTypeNestingDepth(member, interfaceMap, visited);
      if (d > maxDepth) maxDepth = d;
    }
    return maxDepth;
  }

  if (ts.isArrayTypeNode(typeNode)) {
    return 1 + computeTypeNestingDepth(typeNode.elementType, interfaceMap, visited);
  }

  if (ts.isTypeReferenceNode(typeNode)) {
    const name = typeNode.typeName.getText();
    if (
      (name === "Array" || name === "ReadonlyArray") &&
      typeNode.typeArguments?.length === 1
    ) {
      return (
        1 +
        computeTypeNestingDepth(typeNode.typeArguments[0], interfaceMap, visited)
      );
    }
    if (name === "Record") {
      return 2;
    }
    if (interfaceMap.has(name) && !visited.has(name)) {
      const nextVisited = new Set(visited);
      nextVisited.add(name);
      const decl = interfaceMap.get(name);
      let maxProp = 0;
      for (const member of decl.members) {
        if (ts.isPropertySignature(member) && member.type) {
          const d = computeTypeNestingDepth(member.type, interfaceMap, nextVisited);
          if (d > maxProp) maxProp = d;
        }
      }
      return 1 + maxProp;
    }
    // Unresolved non-scalar type reference (e.g., imported *Resource): treat as 1 object level
    if (name.endsWith("Resource") || name.endsWith("Meta") || name.endsWith("Summary")) {
      return 1;
    }
    return 0;
  }

  if (ts.isTypeLiteralNode(typeNode)) {
    let maxProp = 0;
    for (const member of typeNode.members) {
      if (ts.isPropertySignature(member) && member.type) {
        const d = computeTypeNestingDepth(member.type, interfaceMap, visited);
        if (d > maxProp) maxProp = d;
      }
    }
    return 1 + maxProp;
  }

  return 0;
}

function hasThrowStatement(node) {
  let found = false;
  function walk(n) {
    if (found) return;
    if (ts.isThrowStatement(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  }
  if (node) walk(node);
  return found;
}

function isRecordNotFoundInstanceCheck(expr) {
  let found = false;
  function walk(n) {
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
      ts.isIdentifier(n.right) &&
      n.right.text === "RecordNotFoundError"
    ) {
      found = true;
    }
    ts.forEachChild(n, walk);
  }
  if (expr) walk(expr);
  return found;
}

function hasRecordNotFoundRethrow(block) {
  let hasNonNotFoundRethrow = false;
  let hasGuardIf = false;
  let hasTopLevelThrow = false;

  for (const stmt of block.statements) {
    if (ts.isThrowStatement(stmt)) {
      hasTopLevelThrow = true;
      continue;
    }
    if (ts.isIfStatement(stmt) && isRecordNotFoundInstanceCheck(stmt.expression)) {
      hasGuardIf = true;
      const isNegated = ts.isPrefixUnaryExpression(stmt.expression) &&
        stmt.expression.operator === ts.SyntaxKind.ExclamationToken;
      if (isNegated && hasThrowStatement(stmt.thenStatement)) {
        hasNonNotFoundRethrow = true;
      } else if (stmt.elseStatement && hasThrowStatement(stmt.elseStatement)) {
        hasNonNotFoundRethrow = true;
      }
    }
  }

  return hasNonNotFoundRethrow || (hasGuardIf && hasTopLevelThrow);
}

function collectAsyncLocalStorageTypeNames(sf) {
  const names = new Set();
  function walk(n) {
    if (
      (ts.isNewExpression(n) || ts.isTypeReferenceNode(n)) &&
      ts.isIdentifier(n.expression ?? n.typeName) &&
      (n.expression ?? n.typeName).text === "AsyncLocalStorage" &&
      n.typeArguments?.length
    ) {
      for (const arg of n.typeArguments) {
        if (ts.isTypeReferenceNode(arg) && ts.isIdentifier(arg.typeName)) {
          names.add(arg.typeName.text);
        }
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(sf);
  return names;
}

function isSessionCachePlumbingType(node, alsTypeNames) {
  const isExported = Boolean(
    node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
  );
  if (!isExported && alsTypeNames.has(node.name.text)) {
    return true;
  }
  if (
    ts.isTypeAliasDeclaration(node) &&
    ts.isTypeReferenceNode(node.type) &&
    ts.isIdentifier(node.type.typeName) &&
    node.type.typeName.text.endsWith("Client")
  ) {
    return true;
  }
  return false;
}

function isSilentCatchBlock(block) {
  if (!block || !ts.isBlock(block)) return false;
  if (hasRecordNotFoundRethrow(block)) return false;
  if (block.statements.length === 0) return true;
  if (block.statements.length === 1) {
    const stmt = block.statements[0];
    if (ts.isReturnStatement(stmt)) {
      const expr = stmt.expression;
      if (!expr) return true;
      if (
        expr.kind === ts.SyntaxKind.NullKeyword ||
        expr.kind === ts.SyntaxKind.FalseKeyword ||
        expr.kind === ts.SyntaxKind.UndefinedKeyword
      ) {
        return true;
      }
    }
  }
  return false;
}

function isSilentCatchCallback(fnNode) {
  if (!fnNode) return false;
  if (ts.isArrowFunction(fnNode) || ts.isFunctionExpression(fnNode)) {
    if (ts.isBlock(fnNode.body)) {
      return isSilentCatchBlock(fnNode.body);
    }
    const expr = fnNode.body;
    if (
      expr.kind === ts.SyntaxKind.NullKeyword ||
      expr.kind === ts.SyntaxKind.FalseKeyword ||
      expr.kind === ts.SyntaxKind.UndefinedKeyword
    ) {
      return true;
    }
  }
  return false;
}

function isNullCheckCondition(expr, identName) {
  if (!expr) return false;
  if (
    ts.isPrefixUnaryExpression(expr) &&
    expr.operator === ts.SyntaxKind.ExclamationToken &&
    ts.isIdentifier(expr.operand) &&
    expr.operand.text === identName
  ) {
    return true;
  }
  return false;
}

function isEmptyArrayCheck(expr) {
  if (!expr) return false;
  const text = expr.getText().trim();
  // Standalone x.length === 0
  if (/^[A-Za-z_$][\w$.]*\.length\s*===?\s*0$/.test(text)) {
    return true;
  }
  // !x || x.length === 0
  if (
    ts.isBinaryExpression(expr) &&
    expr.operatorToken.kind === ts.SyntaxKind.BarBarToken
  ) {
    const leftText = expr.left.getText().trim();
    const rightText = expr.right.getText().trim();
    if (
      leftText.startsWith("!") &&
      /\.length\s*===?\s*0\b/.test(rightText)
    ) {
      return true;
    }
  }
  return false;
}

function containsDbOrServiceCall(node) {
  let found = false;
  function visit(n) {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const exprText = n.expression.getText();
      if (
        exprText.endsWith(".from") ||
        exprText.endsWith(".rpc") ||
        exprText.includes("supabase.") ||
        /Service\.\w+$/.test(exprText) ||
        /^(?:list|get|create|update|delete)[A-Z]\w*$/.test(exprText)
      ) {
        found = true;
        return;
      }
    }
    ts.forEachChild(n, visit);
  }
  visit(node);
  return found;
}

function matchesPathPrefix(fileRel, prefixes) {
  if (!prefixes || prefixes.length === 0) return true;
  const normFile = fileRel.replace(/\\/g, "/").replace(/^\.\//, "");
  return prefixes.some((prefix) => normFile.startsWith(prefix));
}

export function runArchitecturePatternAudit(rootDir, options = {}) {
  const violations = [];
  const add = (ruleId, file, line, message) => {
    violations.push({ ruleId, file, line, message });
  };

  const srcDir = path.join(rootDir, "src");
  const controllersDir = path.join(srcDir, "controllers");
  const servicesDir = path.join(srcDir, "services");
  const dtoDir = path.join(srcDir, "dto");
  const routesDir = path.join(srcDir, "routes");

  // Rule 14a: Forbidden paths (src/controllers/pagination.ts & src/services/engines/)
  const paginationFile = path.join(controllersDir, "pagination.ts");
  if (fs.existsSync(paginationFile)) {
    add(
      "no-controller-pagination-or-engines",
      "src/controllers/pagination.ts",
      1,
      "src/controllers/pagination.ts is forbidden (ADR-0011 #16); execute pagination at the DB/service query layer and move helpers out of src/controllers/.",
    );
  }

  const enginesDir = path.join(servicesDir, "engines");
  if (fs.existsSync(enginesDir)) {
    add(
      "no-controller-pagination-or-engines",
      "src/services/engines",
      1,
      "src/services/engines/ is forbidden (ADR-0011 #17); delete unused engine code and keep required business logic directly in its owning service.",
    );
  }

  // Collect all DTO interfaces first for cross-interface depth checks
  const dtoInterfaceMap = new Map();
  const dtoSourceFiles = [];
  for (const fullPath of walkTsFiles(dtoDir)) {
    const sf = parseSourceFile(fullPath);
    const rel = toPosixRel(rootDir, fullPath);
    dtoSourceFiles.push({ sf, rel });
    for (const stmt of sf.statements) {
      if (ts.isInterfaceDeclaration(stmt)) {
        dtoInterfaceMap.set(stmt.name.text, stmt);
      }
    }
  }

  // Audit DTO files (Rules 8, 9, 12)
  for (const { sf, rel } of dtoSourceFiles) {
    const domainBase = path.basename(rel, ".ts");
    if (domainBase === "common" || domainBase === "index") continue;

    for (const stmt of sf.statements) {
      if (
        (ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt)) &&
        stmt.name
      ) {
        const dtoName = stmt.name.text;
        if (!ALLOWED_DTO_SUFFIX_RE.test(dtoName)) {
          add(
            "dto-naming-and-purity",
            rel,
            getLine(sf, stmt),
            `DTO "${dtoName}" must end with Input, Output, Request, Resource, or Response (inline sub-objects/arrays directly on the parent interface instead of separate Item/Params/Data types).`,
          );
        }
        if (ts.isInterfaceDeclaration(stmt)) {
          for (const member of stmt.members) {
            if (
              ts.isPropertySignature(member) &&
              member.type &&
              ts.isFunctionTypeNode(member.type)
            ) {
              add(
                "dto-naming-and-purity",
                rel,
                getLine(sf, member),
                `DTO property "${dtoName}.${member.name.getText(sf)}" uses a function/callback type; DTOs must be pure data contracts.`,
              );
            }
          }
        }
      }

      // Rule 8 & 9 & 12b: Inspect *Resource interfaces
      if (
        ts.isInterfaceDeclaration(stmt) &&
        stmt.name.text.endsWith("Resource")
      ) {
        const resName = stmt.name.text;
        for (const member of stmt.members) {
          if (!ts.isPropertySignature(member) || !member.type) continue;
          const propName = member.name.getText(sf);
          const typeText = member.type.getText(sf).trim();
          const line = getLine(sf, member);

          // Rule 8: No raw JSONB / Record<string, unknown> / Json / unknown
          if (
            /\bRecord<\s*string\s*,\s*unknown\s*>/.test(typeText) ||
            typeText === "unknown" ||
            typeText === "Json" ||
            /\bunknown\b/.test(typeText)
          ) {
            add(
              "no-raw-jsonb-in-resource",
              rel,
              line,
              `${resName}.${propName} leaks untyped "${typeText}" (ADR-0011 #9); expose explicit typed fields only.`,
            );
          }

          // Rule 9: Max 1 sub-level nesting inside *Resource
          const depth = computeTypeNestingDepth(member.type, dtoInterfaceMap);
          if (depth > 2) {
            add(
              "max-one-sublevel-resource",
              rel,
              line,
              `${resName}.${propName} nests deeper than 1 sub-level (depth=${depth}, type="${typeText}") (ADR-0011 #10).`,
            );
          }

          // Rule 12b: No god-resource embedding sibling *Resource[] arrays
          const resourceArrMatch = typeText.match(
            /\b([A-Z][A-Za-z0-9]*Resource)\s*\[\]/,
          );
          if (resourceArrMatch) {
            const embeddedName = resourceArrMatch[1];
            const isSameDomain = embeddedName
              .toLowerCase()
              .includes(domainBase.replace(/-/g, "").replace(/s$/, ""));
            if (!isSameDomain) {
              add(
                "lightweight-meta-and-no-god-resource",
                rel,
                line,
                `${resName}.${propName} embeds sibling resource array "${embeddedName}[]" (ADR-0011 #13); split into separate focused endpoints.`,
              );
            }
          }
        }
      }

      // Rule 12a: Lightweight meta on ApiResponse<T, M>
      if (ts.isTypeAliasDeclaration(stmt) && ts.isTypeReferenceNode(stmt.type)) {
        const refName = stmt.type.typeName.getText(sf);
        if (
          refName === "ApiResponse" &&
          stmt.type.typeArguments &&
          stmt.type.typeArguments.length >= 2
        ) {
          const metaArg = stmt.type.typeArguments[1];
          if (ts.isTypeLiteralNode(metaArg)) {
            for (const m of metaArg.members) {
              if (ts.isPropertySignature(m)) {
                const key = m.name.getText(sf);
                if (!ALLOWED_META_KEYS.has(key)) {
                  add(
                    "lightweight-meta-and-no-god-resource",
                    rel,
                    getLine(sf, m),
                    `${stmt.name.text} smuggles "${key}" inside ApiResponse meta (ADR-0011 #13); meta must stay strictly lightweight (${Array.from(ALLOWED_META_KEYS).join(", ")}).`,
                  );
                }
              }
            }
          }
        }
      }
    }
  }

  // Audit all TypeScript files in src/
  const allSrcFiles = walkTsFiles(srcDir);
  const serviceDomainSlugs = new Set(
    allSrcFiles
      .map((fullPath) => toPosixRel(rootDir, fullPath))
      .filter(
        (rel) =>
          rel.startsWith("src/services/") &&
          !rel.startsWith("src/services/engines/") &&
          rel.endsWith(".service.ts"),
      )
      .map((rel) => path.basename(rel, ".service.ts")),
  );
  const controllerDomainSlugs = new Set(
    allSrcFiles
      .map((fullPath) => toPosixRel(rootDir, fullPath))
      .filter(
        (rel) =>
          rel.startsWith("src/controllers/") && rel.endsWith(".controller.ts"),
      )
      .map((rel) => path.basename(rel, ".controller.ts")),
  );
  const internalHelpers = [];
  const blockCandidates = [];
  const importedRelTargets = new Set();
  if (fs.existsSync(rootDir)) {
    for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
      if (
        entry.isFile() &&
        /\.(?:ts|tsx|js|mjs|cjs)$/.test(entry.name)
      ) {
        const cfgPath = path.join(rootDir, entry.name);
        const cfgSf = parseSourceFile(cfgPath);
        for (const stmt of cfgSf.statements) {
          if (
            (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
            stmt.moduleSpecifier &&
            ts.isStringLiteral(stmt.moduleSpecifier)
          ) {
            const resolved = resolveLocalImportRel(
              rootDir,
              srcDir,
              cfgPath,
              stmt.moduleSpecifier.text,
            );
            if (resolved) importedRelTargets.add(resolved);
          }
        }
      }
    }
  }
  for (const fullPath of allSrcFiles) {
    const rel = toPosixRel(rootDir, fullPath);
    const sf = parseSourceFile(fullPath);

    for (const stmt of sf.statements) {
      if (
        (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        const resolved = resolveLocalImportRel(
          rootDir,
          srcDir,
          fullPath,
          stmt.moduleSpecifier.text,
        );
        if (resolved) importedRelTargets.add(resolved);
      }
    }

    // Rule 18: No comments anywhere in src/**
    for (const comment of scanComments(sf)) {
      add(
        "no-comments",
        rel,
        comment.line,
        `Comment is forbidden in src/** (ADR-0011 #24): ${comment.preview}`,
      );
    }

    const isController =
      rel.startsWith("src/controllers/") && rel.endsWith(".controller.ts");
    const isAnyControllerFile = rel.startsWith("src/controllers/");
    const isService =
      rel.startsWith("src/services/") &&
      !rel.startsWith("src/services/engines/") &&
      rel.endsWith(".service.ts");
    const isAnyServiceFile = rel.startsWith("src/services/");
    const isRouteFile = rel.startsWith("src/routes/");
    const isUtilsFile = rel.startsWith("src/utils/");
    const isLibFile = rel.startsWith("src/lib/");

    if (rel.startsWith("src/hooks/")) {
      add(
        "no-top-level-hooks-dir",
        rel,
        1,
        "Top-level src/hooks/ is forbidden; colocate feature hooks inside src/app/<route>/hooks/.",
      );
    }

    if (
      (rel.startsWith("src/app/") || rel.startsWith("src/components/")) &&
      (path.basename(rel) === "index.ts" || path.basename(rel) === "index.tsx")
    ) {
      add(
        "no-barrel-index",
        rel,
        1,
        `Barrel file "${rel}" is forbidden; import directly from each component, hook, or util file.`,
      );
    }

    if (rel.startsWith("src/app/")) {
      const base = path.basename(rel);
      const isNextReserved = NEXT_APP_RESERVED_FILES.has(base);
      const isHookFile = /^use(?:[A-Z]|-)/.test(base) && base.endsWith(".ts");

      if (!KEBAB_FILENAME_RE.test(base)) {
        add(
          "kebab-case-filenames",
          rel,
          1,
          `Filename "${base}" under src/app/ must use kebab-case.`,
        );
      }

      if (isHookFile && !rel.includes("/hooks/")) {
        add(
          "app-route-folder-structure",
          rel,
          1,
          `Hook "${base}" must live inside a hooks/ directory (not components/).`,
        );
      } else if (
        base.endsWith(".ts") &&
        !isNextReserved &&
        base !== "index.ts" &&
        !isHookFile &&
        !rel.includes("/utils/")
      ) {
        add(
          "app-route-folder-structure",
          rel,
          1,
          `Non-hook .ts file "${base}" must live inside a utils/ directory (not components/).`,
        );
      } else if (
        base.endsWith(".tsx") &&
        !isNextReserved &&
        !rel.includes("/components/")
      ) {
        add(
          "app-route-folder-structure",
          rel,
          1,
          `Component "${base}" must live inside a components/ directory.`,
        );
      }
    }
    const alsTypeNames = collectAsyncLocalStorageTypeNames(sf);
    const isHttpErrorMapper =
      /^src\/lib\/errors\/.*(?:http|mapper).*\.ts$/.test(rel);
    const isDomainErrorScope =
      isAnyServiceFile ||
      isAnyControllerFile ||
      rel.startsWith("src/lib/supabase/") ||
      rel === "src/lib/errors.ts" ||
      (rel.startsWith("src/lib/errors/") && !isHttpErrorMapper) ||
      (rel.startsWith("src/lib/") && !rel.startsWith("src/lib/security/") && !isHttpErrorMapper);

    const domainSlug = isController
      ? path.basename(rel, ".controller.ts")
      : isService
        ? path.basename(rel, ".service.ts")
        : null;
    const expectedExportName = domainSlug
      ? `${kebabToCamel(domainSlug)}${isController ? "Controller" : "Service"}`
      : null;

    // Rule 1 & 2: Namespaced single export for controllers & services
    const exportedMemberRefNames = new Set();
    if (isController || isService) {
      const ruleId = isController
        ? "controller-namespace-export"
        : "service-namespace-export";
      const exportedValueNames = [];

      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && hasExportModifier(stmt)) {
          const fnName = stmt.name?.text ?? "<anonymous>";
          exportedValueNames.push({ name: fnName, node: stmt, kind: "function" });
        } else if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name)) {
              exportedValueNames.push({
                name: decl.name.text,
                node: decl,
                kind: "const",
              });
              if (
                decl.name.text === expectedExportName &&
                decl.initializer &&
                ts.isObjectLiteralExpression(decl.initializer)
              ) {
                const targetToKeys = new Map();
                for (const prop of decl.initializer.properties) {
                  let targetIdent = null;
                  if (
                    ts.isShorthandPropertyAssignment(prop) &&
                    ts.isIdentifier(prop.name)
                  ) {
                    targetIdent = prop.name.text;
                    exportedMemberRefNames.add(targetIdent);
                  } else if (
                    ts.isPropertyAssignment(prop) &&
                    ts.isIdentifier(prop.initializer)
                  ) {
                    targetIdent = prop.initializer.text;
                    exportedMemberRefNames.add(targetIdent);
                  }
                  if (
                    targetIdent &&
                    prop.name &&
                    ts.isIdentifier(prop.name)
                  ) {
                    const existingKey = targetToKeys.get(targetIdent);
                    if (existingKey) {
                      add(
                        "no-duplicate-method-aliases",
                        rel,
                        getLine(sf, prop),
                        `Method "${prop.name.text}" on "${expectedExportName}" is a duplicate alias of "${existingKey}" (both point to "${targetIdent}"); keep only one canonical method.`,
                      );
                    } else {
                      targetToKeys.set(targetIdent, prop.name.text);
                    }
                  }
                  if (
                    (ts.isMethodDeclaration(prop) ||
                      ts.isPropertyAssignment(prop) ||
                      ts.isShorthandPropertyAssignment(prop)) &&
                    prop.name &&
                    ts.isIdentifier(prop.name)
                  ) {
                    const msg = getCrudVerbViolation(
                      prop.name.text,
                      "Method",
                      domainSlug,
                      expectedExportName,
                      { isController, isService, serviceDomainSlugs },
                    );
                    if (msg) {
                      add(
                        "standard-crud-verbs",
                        rel,
                        getLine(sf, prop),
                        msg,
                      );
                    }
                  }
                }
              }
            }
          }
        }
      }

      const hasExpected = exportedValueNames.some(
        (e) => e.name === expectedExportName && e.kind === "const",
      );

      for (const exp of exportedValueNames) {
        if (exp.name !== expectedExportName || exp.kind === "function") {
          add(
            ruleId,
            rel,
            getLine(sf, exp.node),
            `Export "${exp.name}" violates namespaced export rule (ADR-0011 #${isController ? "1" : "2"}); export a single "${expectedExportName}" object instead of standalone functions/helpers.`,
          );
        }

        // Rule 10: Banned CRUD verb prefixes on exported functions
        const expViolation = getCrudVerbViolation(
          exp.name,
          "Export",
          domainSlug,
          expectedExportName,
          { isController, isService, serviceDomainSlugs },
        );
        if (expViolation) {
          add(
            "standard-crud-verbs",
            rel,
            getLine(sf, exp.node),
            expViolation,
          );
        }
      }

      if (!hasExpected && exportedValueNames.length === 0) {
        add(
          ruleId,
          rel,
          1,
          `Missing expected namespaced export "${expectedExportName}" (ADR-0011 #${isController ? "1" : "2"}).`,
        );
      }
    }

    // Rule 17 & 19: No server UI formatters or HTTP rate-limit imports in services/controllers
    if (isAnyServiceFile || isAnyControllerFile) {
      const lineCount = sf.getFullText().split(/\r?\n/).length;
      if (lineCount > MAX_CONTROLLER_OR_SERVICE_LINES) {
        add(
          "max-module-lines",
          rel,
          1,
          `File has ${lineCount} lines (max ${MAX_CONTROLLER_OR_SERVICE_LINES}) (ADR-0011 #27); split multi-domain god-files into focused single-domain modules.`,
        );
      }

      for (const stmt of sf.statements) {
        if (
          ts.isImportDeclaration(stmt) &&
          ts.isStringLiteral(stmt.moduleSpecifier)
        ) {
          const mod = stmt.moduleSpecifier.text;
          if (SERVER_UI_FORMATTER_MODULES.has(mod)) {
            add(
              "no-server-ui-formatters",
              rel,
              getLine(sf, stmt),
              `Server module imports UI formatter "${mod}" (ADR-0011 #15); aesthetic/currency formatting belongs strictly on the client.`,
            );
          }
          if (HTTP_MIDDLEWARE_ONLY_MODULES.has(mod)) {
            add(
              "no-service-rate-limit",
              rel,
              getLine(sf, stmt),
              `Module imports HTTP middleware concern "${mod}" (ADR-0011 #25); rate-limiting belongs strictly in the HTTP route/middleware layer.`,
            );
          }
        }
      }
    }

    // Rule 20: No hand-rolled validate*/normalize* helpers inside services
    if (isService) {
      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name) {
          const fnName = stmt.name.text;
          if (/^(?:validate|normalize)[A-Z]/.test(fnName)) {
            add(
              "no-duplicate-service-validation",
              rel,
              getLine(sf, stmt),
              `Hand-rolled "${fnName}()" inside service (ADR-0011 #26); validate once with shared Zod schemas at the entry boundary.`,
            );
          }
        }
      }
    }

    // AST walk for all remaining rules
    function visit(node, loopDepth, inAnyMapOrLoop = false) {
      // Rule 11: No silent catch across all src/**
      if (ts.isCatchClause(node) && isSilentCatchBlock(node.block)) {
        add(
          "no-silent-catch",
          rel,
          getLine(sf, node),
          "Silent/empty catch block is forbidden (ADR-0011 #12); propagate errors or explicitly log/report them.",
        );
      }
      if (
        isController &&
        ts.isCatchClause(node) &&
        hasRecordNotFoundRethrow(node.block) &&
        /(?:return\s*\[\s*\]|:\s*\[\s*\]|=\s*\[\s*\])/.test(
          node.block.getText(sf),
        )
      ) {
        add(
          "no-empty-fallback-return",
          rel,
          getLine(sf, node),
          "Catching RecordNotFoundError to return an empty-array fallback in controller is forbidden; let RecordNotFoundError (404) propagate to the frontend.",
        );
      }
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "catch" &&
        node.arguments.length >= 1 &&
        isSilentCatchCallback(node.arguments[0])
      ) {
        add(
          "no-silent-catch",
          rel,
          getLine(sf, node),
          "Silent .catch(() => ... ) handler is forbidden (ADR-0011 #12).",
        );
      }

      // Rule 15: No mutant types/interfaces outside src/types/ and src/dto/ (allow AsyncLocalStorage/client plumbing patterns)
      if (
        (isAnyServiceFile ||
          isAnyControllerFile ||
          isRouteFile ||
          isUtilsFile ||
          isLibFile) &&
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
        !isSessionCachePlumbingType(node, alsTypeNames)
      ) {
        add(
          "no-mutant-types",
          rel,
          getLine(sf, node),
          `Local ${ts.isInterfaceDeclaration(node) ? "interface" : "type"} "${node.name.text}" is forbidden outside src/types/ and src/dto/ (ADR-0011 #18).`,
        );
      }

      // Rule 28: No inline error strings/constructors or HTTP status codes in domain/service/controller/supabase/errors
      if (isDomainErrorScope) {
        if (ts.isNewExpression(node)) {
          const ctorName = node.expression.getText(sf);
          if (ctorName === "Error") {
            add(
              "no-inline-errors-or-http-in-domain",
              rel,
              getLine(sf, node),
              'Inline "new Error(...)" is forbidden below HTTP middleware (ADR-0011 #28); use a canonical domain error from @/lib/errors.',
            );
          } else if (ctorName.endsWith("Error") && node.arguments) {
            const checkErrorExpr = (expr, contextLabel) => {
              if (
                ts.isTemplateExpression(expr) ||
                (ts.isNoSubstitutionTemplateLiteral(expr) &&
                  !/^[A-Z][A-Z0-9_]*$/.test(expr.text))
              ) {
                add(
                  "no-inline-errors-or-http-in-domain",
                  rel,
                  getLine(sf, expr),
                  `Hand-written template error message in "${contextLabel}" is forbidden (ADR-0011 #28); use canonical domain error cases from @/lib/errors.`,
                );
              } else if (
                ts.isStringLiteral(expr) &&
                !/^[A-Z][A-Z0-9_]*$/.test(expr.text)
              ) {
                add(
                  "no-inline-errors-or-http-in-domain",
                  rel,
                  getLine(sf, expr),
                  `Hand-written prose error string in "${contextLabel}" is forbidden (ADR-0011 #28); use canonical domain error cases from @/lib/errors.`,
                );
              }
            };

            for (const arg of node.arguments) {
              checkErrorExpr(arg, `new ${ctorName}(...)`);
              if (ts.isObjectLiteralExpression(arg)) {
                for (const prop of arg.properties) {
                  if (
                    ts.isPropertyAssignment(prop) &&
                    (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) &&
                    prop.name.text === "message"
                  ) {
                    checkErrorExpr(prop.initializer, `new ${ctorName}({ message: ... })`);
                  }
                }
              }
            }
          }
        }

        if (
          ts.isNumericLiteral(node) &&
          HTTP_STATUS_CODES.has(Number(node.text))
        ) {
          const parent = node.parent;
          const isStatusProp =
            (ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) &&
            parent.initializer === node &&
            ["status", "statusCode", "httpStatus"].includes(parent.name.getText(sf));
          const isStatusAssign =
            ts.isBinaryExpression(parent) &&
            parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            parent.right === node &&
            ts.isPropertyAccessExpression(parent.left) &&
            ["status", "statusCode", "httpStatus"].includes(parent.left.name.text);
          const isErrorOrResponseCtorArg =
            (ts.isNewExpression(parent) || ts.isCallExpression(parent)) &&
            Boolean(parent.arguments?.includes(node)) &&
            (parent.expression.kind === ts.SyntaxKind.SuperKeyword ||
              /(?:Error|Response|json|status)$/i.test(parent.expression.getText(sf)));

          if (isStatusProp || isStatusAssign || isErrorOrResponseCtorArg) {
            add(
              "no-inline-errors-or-http-in-domain",
              rel,
              getLine(sf, node),
              `HTTP status code ${node.text} is forbidden in ${rel} (ADR-0011 #28); HTTP status mapping belongs strictly in HTTP middleware / error mapper.`,
            );
          }
        }
      }

      // Rule 7: No unused _request parameter in controllers & services
      if (
        (isAnyControllerFile || isAnyServiceFile) &&
        ts.isParameter(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "_request"
      ) {
        add(
          "no-unused-request-param",
          rel,
          getLine(sf, node),
          `Unused "_request" parameter indicates a dead/fake Request DTO (ADR-0011 #8); remove it.`,
        );
      }

      // Service-only checks (Rules 3, 4, 5, 6)
      if (isService) {
        // Rule 3: No if (!supabase) or if (!userId) boilerplate
        if (ts.isIfStatement(node)) {
          if (isNullCheckCondition(node.expression, "supabase")) {
            add(
              "no-session-null-boilerplate",
              rel,
              getLine(sf, node),
              'Redundant "if (!supabase)" guard in service (ADR-0011 #3); getRequestSupabaseClient() must fail fast.',
            );
          } else if (
            isNullCheckCondition(node.expression, "userId") &&
            !/\bthrow\s+new\s+UnauthenticatedError\b/.test(node.thenStatement.getText(sf))
          ) {
            add(
              "no-session-null-boilerplate",
              rel,
              getLine(sf, node),
              'Redundant "if (!userId)" guard in service (ADR-0011 #4); getAuthenticatedUserId() must fail fast.',
            );
          } else if (isEmptyArrayCheck(node.expression)) {
            const thenText = node.thenStatement.getText(sf);
            if (/\breturn\b/.test(thenText)) {
              add(
                "no-empty-fallback-return",
                rel,
                getLine(sf, node),
                "Manual empty-array fallback return in service (ADR-0011 #6); empty results should be handled at the Supabase layer (404).",
              );
            }
          }
        }

        // Rule 3b: Silent fallback for adminSupabase ?? supabase
        if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
          node.left.getText(sf).includes("admin") &&
          node.right.getText(sf).includes("supabase")
        ) {
          add(
            "no-session-null-boilerplate",
            rel,
            getLine(sf, node),
            "Silent fallback from admin Supabase client to RLS client is forbidden (ADR-0011 #21); fail fast if admin env is missing.",
          );
        }

        // Rule 4: Raw destructured { ..., error } = await supabase.from(...)
        if (
          ts.isVariableDeclaration(node) &&
          ts.isObjectBindingPattern(node.name) &&
          node.initializer &&
          ts.isAwaitExpression(node.initializer)
        ) {
          const hasErrorBinding = node.name.elements.some(
            (el) =>
              (el.propertyName?.getText(sf) ?? el.name.getText(sf)) === "error",
          );
          const initText = node.initializer.expression.getText(sf);
          if (hasErrorBinding && /\.from\s*\(/.test(initText)) {
            add(
              "no-raw-supabase-error-checks",
              rel,
              getLine(sf, node),
              "Manual destructuring of Supabase query { error } in service (ADR-0011 #5); handle query errors centrally in the Supabase layer.",
            );
          }
        }

      }

      // Rule 6: Single-table ownership per domain service (including zero-DB session.service.ts)
      if (
        isService &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "from" &&
        !(
          ts.isPropertyAccessExpression(node.expression.expression) &&
          node.expression.expression.name.text === "storage"
        ) &&
        node.arguments.length >= 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const tableName = node.arguments[0].text;
        const ownedTables = SERVICE_OWNED_TABLES[domainSlug];
        if (ownedTables && !ownedTables.has(tableName)) {
          add(
            "single-table-service-ownership",
            rel,
            getLine(sf, node),
            `${domainSlug}.service.ts queries foreign table "${tableName}" (ADR-0011 #7); allowed table(s): ${ownedTables.size ? Array.from(ownedTables).join(", ") : "none (orchestrate in controller)"}.`,
          );
        }
      }

      // Rule 14b: Controller thinness (no .slice() pagination, for/while loops, or in-memory .find/.filter by ID in controllers)
      if (isController) {
        if (
          ts.isForStatement(node) ||
          ts.isForOfStatement(node) ||
          ts.isForInStatement(node) ||
          ts.isWhileStatement(node)
        ) {
          add(
            "no-controller-pagination-or-engines",
            rel,
            getLine(sf, node),
            "Imperative loop inside controller (ADR-0011 #17); keep controllers thin and move data processing/calculations into services.",
          );
        }
        if (
          ts.isConditionalExpression(node) &&
          containsDbOrServiceCall(node.whenTrue) &&
          containsDbOrServiceCall(node.whenFalse)
        ) {
          add(
            "no-controller-query-branching",
            rel,
            getLine(sf, node),
            "Controller branches between multiple service queries; pass optional filters into a single service query method instead.",
          );
        }
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          (node.expression.name.text === "find" ||
            node.expression.name.text === "filter") &&
          node.arguments.length >= 1 &&
          (ts.isArrowFunction(node.arguments[0]) ||
            ts.isFunctionExpression(node.arguments[0])) &&
          /\.\s*id\s*===?/.test(node.arguments[0].getText(sf))
        ) {
          add(
            "no-controller-in-memory-lookup",
            rel,
            getLine(sf, node),
            `In-memory .${node.expression.name.text}() by ID inside controller is forbidden; query via the service's getById()/getBy*() method instead.`,
          );
        }
      }

      // Rule 13: No magic domain strings in controllers & services
      if (
        (isController || isService) &&
        ts.isStringLiteral(node) &&
        MAGIC_DOMAIN_STRINGS.has(node.text)
      ) {
        // Ignore import paths and type literals inside type annotations
        if (
          !ts.isImportDeclaration(node.parent) &&
          !ts.isLiteralTypeNode(node.parent)
        ) {
          add(
            "no-magic-domain-strings",
            rel,
            getLine(sf, node),
            `Magic domain string "${node.text}" (ADR-0011 #14); reference a canonical domain constant instead.`,
          );
        }
      }

      // Rule 16: No N+1 DB/service queries inside loops or .map(async ...)
      const isLoopNode =
        ts.isForStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isWhileStatement(node);

      const isAnyMapCall =
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "map" &&
        node.arguments.length >= 1 &&
        (ts.isArrowFunction(node.arguments[0]) ||
          ts.isFunctionExpression(node.arguments[0]));

      const isAsyncMapCallback =
        isAnyMapCall &&
        Boolean(
          node.arguments[0].modifiers?.some(
            (m) => m.kind === ts.SyntaxKind.AsyncKeyword,
          ),
        );

      if (
        (isController || isService) &&
        inAnyMapOrLoop &&
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "from" &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text.endsWith("Resource")
      ) {
        const resourceName = node.expression.expression.text;
        add(
          "prefer-resource-from-many",
          rel,
          getLine(sf, node),
          `Calling ${resourceName}.from(...) inside .map() or a loop is forbidden (ADR-0011); use ${resourceName}.fromMany(...) instead.`,
        );
      }

      if (
        (isController || isService) &&
        ts.isAwaitExpression(node) &&
        loopDepth > 0 &&
        containsDbOrServiceCall(node.expression)
      ) {
        add(
          "no-n-plus-one-queries",
          rel,
          getLine(sf, node),
          "Awaited DB/service query inside a loop or .map(async ...) (ADR-0011 #20); batch with .in(...) or a Postgres RPC.",
        );
      }

      const nextLoopDepth =
        isLoopNode || isAsyncMapCallback ? loopDepth + 1 : loopDepth;
      const nextInAnyMapOrLoop = inAnyMapOrLoop || isLoopNode || isAnyMapCall;
      ts.forEachChild(node, (child) =>
        visit(child, nextLoopDepth, nextInAnyMapOrLoop),
      );
    }

    // Collect internal (non-exported, non-endpoint) helper functions and code-block candidates
    if (isController || isService) {
      if (isService && domainSlug !== "session") {
        const localFnMap = new Map();
        for (const stmt of sf.statements) {
          if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
            localFnMap.set(stmt.name.text, stmt);
          }
        }
        for (const fnName of exportedMemberRefNames) {
          if (fnName.endsWith("ForTests")) continue;
          const fnDecl = localFnMap.get(fnName);
          if (fnDecl && !functionTouchesDbOrIo(sf, fnDecl, localFnMap)) {
            add(
              "no-pure-utils-in-service",
              rel,
              getLine(sf, fnDecl),
              `Exported service method "${fnName}" does not touch the database or external I/O; move pure logic to src/utils/ or src/lib/.`,
            );
          }
        }
      }
      if (isController) {
        const orphanServices = new Map();
        for (const stmt of sf.statements) {
          if (
            ts.isImportDeclaration(stmt) &&
            ts.isStringLiteral(stmt.moduleSpecifier)
          ) {
            const mod = stmt.moduleSpecifier.text;
            const match = /^@\/services\/([a-z0-9-]+)\.service$/.exec(mod);
            if (!match) continue;
            const svcSlug = match[1];
            if (
              svcSlug !== domainSlug &&
              !controllerDomainSlugs.has(svcSlug) &&
              !SHARED_CROSS_CUTTING_SERVICES.has(svcSlug)
            ) {
              orphanServices.set(`${kebabToCamel(svcSlug)}Service`, svcSlug);
            }
          }
        }
        if (orphanServices.size > 0) {
          for (const stmt of sf.statements) {
            if (
              ts.isFunctionDeclaration(stmt) &&
              stmt.name &&
              stmt.body &&
              exportedMemberRefNames.has(stmt.name.text)
            ) {
              const bodyText = stmt.body.getText(sf);
              for (const [svcVar, svcSlug] of orphanServices.entries()) {
                if (new RegExp(`\\b${svcVar}\\.`).test(bodyText)) {
                  add(
                    "missing-controller-module",
                    rel,
                    getLine(sf, stmt),
                    `Method "${stmt.name.text}" in "${domainSlug}.controller.ts" drives "${svcSlug}.service.ts" which has no matching controller; extract into "src/controllers/${svcSlug}.controller.ts".`,
                  );
                }
              }
            }
          }
        }
      }
      for (const stmt of sf.statements) {
        if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
          collectDuplicateBlockCandidates(sf, stmt, rel, blockCandidates);
          if (
            !hasExportModifier(stmt) &&
            !exportedMemberRefNames.has(stmt.name.text)
          ) {
            const startLine = getLine(sf, stmt);
            const endLine =
              sf.getLineAndCharacterOfPosition(stmt.getEnd()).line + 1;
            const lineSpan = endLine - startLine + 1;
            const externalRefs = countExternalIdentifierRefs(
              sf,
              stmt,
              stmt.name.text,
            );
            internalHelpers.push({
              file: rel,
              line: startLine,
              lineSpan,
              externalRefs,
              name: stmt.name.text,
              normalizedBody: normalizeFunctionBody(sf, stmt),
            });
          }
        }
      }
    }

    visit(sf, 0);
  }

  // Rule 21: Detect duplicated internal helper functions across controllers & services
  const helpersByName = new Map();
  const helpersByBody = new Map();
  for (const helper of internalHelpers) {
    const byName = helpersByName.get(helper.name) ?? [];
    byName.push(helper);
    helpersByName.set(helper.name, byName);

    if (helper.normalizedBody.length >= 80) {
      const byBody = helpersByBody.get(helper.normalizedBody) ?? [];
      byBody.push(helper);
      helpersByBody.set(helper.normalizedBody, byBody);
    }
  }

  const reportedHelperKeys = new Set();
  for (const [fnName, group] of helpersByName.entries()) {
    const distinctFiles = new Set(group.map((h) => h.file));
    if (distinctFiles.size < 2) continue;
    for (const helper of group) {
      const key = `${helper.file}:${helper.line}:${helper.name}`;
      reportedHelperKeys.add(key);
      const others = group
        .filter((o) => o.file !== helper.file)
        .slice(0, 3)
        .map((o) => `${path.basename(o.file)}:${o.line}`);
      const moreCount = distinctFiles.size - 1 - others.length;
      const suffix = moreCount > 0 ? ` (+${moreCount} more)` : "";
      add(
        "no-duplicate-helpers",
        helper.file,
        helper.line,
        `Duplicate internal helper "${fnName}" also defined in ${others.join(", ")}${suffix}; extract to src/utils/ or src/lib/.`,
      );
    }
  }

  for (const group of helpersByBody.values()) {
    const distinctFiles = new Set(group.map((h) => h.file));
    if (distinctFiles.size < 2) continue;
    for (const helper of group) {
      const key = `${helper.file}:${helper.line}:${helper.name}`;
      if (reportedHelperKeys.has(key)) continue;
      reportedHelperKeys.add(key);
      const other = group.find((o) => o.file !== helper.file);
      add(
        "no-duplicate-helpers",
        helper.file,
        helper.line,
        `Internal helper "${helper.name}" duplicates "${other.name}" in ${other.file}:${other.line}; extract to src/utils/ or src/lib/.`,
      );
    }
  }

  // Rule 22: Detect duplicated code blocks (same file -> local helper; across files -> src/utils/ or src/lib/)
  const reportedHelperFnKeys = new Set(
    Array.from(reportedHelperKeys).map((k) => {
      const parts = k.split(":");
      return `${parts[0]}:${parts[parts.length - 1]}`;
    }),
  );
  const blocksByNorm = new Map();
  for (const cand of blockCandidates) {
    if (reportedHelperFnKeys.has(`${cand.file}:${cand.fnName}`)) continue;
    const list = blocksByNorm.get(cand.normalized) ?? [];
    list.push(cand);
    blocksByNorm.set(cand.normalized, list);
  }

  const dupBlockFindings = [];
  for (const group of blocksByNorm.values()) {
    const distinctFiles = new Set(group.map((c) => c.file));
    const distinctFnKeys = new Set(group.map((c) => `${c.file}:${c.fnName}`));
    if (distinctFnKeys.size < 2) continue;

    if (distinctFiles.size >= 2) {
      for (const cand of group) {
        const others = group
          .filter((o) => o.file !== cand.file)
          .slice(0, 2)
          .map((o) => `${path.basename(o.file)}:${o.startLine}`);
        dupBlockFindings.push({
          ...cand,
          message: `Similar logic (${cand.lineCount} lines) in "${cand.fnName}()" is duplicated across files (${others.join(", ")}); extract to src/utils/ or src/lib/.`,
        });
      }
    } else {
      for (const cand of group) {
        const otherFns = Array.from(
          new Set(
            group
              .filter((o) => o.fnName !== cand.fnName)
              .map((o) => `"${o.fnName}()"`),
          ),
        );
        if (otherFns.length === 0) continue;
        dupBlockFindings.push({
          ...cand,
          message: `Similar logic (${cand.lineCount} lines) in "${cand.fnName}()" is duplicated in ${otherFns.join(", ")} in this file; extract to a local helper function.`,
        });
      }
    }
  }

  // Keep only non-overlapping block findings per (file, fnName)
  dupBlockFindings.sort((a, b) => b.normalized.length - a.normalized.length);
  const acceptedBlockSpans = [];
  for (const finding of dupBlockFindings) {
    const overlaps = acceptedBlockSpans.some(
      (s) =>
        s.file === finding.file &&
        s.fnName === finding.fnName &&
        finding.startPos < s.endPos &&
        finding.endPos > s.startPos,
    );
    if (overlaps) continue;
    acceptedBlockSpans.push(finding);
    add("no-duplicate-blocks", finding.file, finding.startLine, finding.message);
  }

  // Rule 23: Flag orphan/unused modules in src/ that are never imported anywhere in src/
  for (const fullPath of allSrcFiles) {
    const rel = toPosixRel(rootDir, fullPath);
    const base = path.basename(rel);
    const isNextEntry =
      rel.startsWith("src/app/") && NEXT_APP_RESERVED_FILES.has(base);
    const isTopLevelEntry =
      rel === "src/proxy.ts" ||
      rel === "src/middleware.ts" ||
      rel === "src/types/database.ts" ||
      rel.endsWith(".d.ts");
    if (isNextEntry || isTopLevelEntry) continue;
    if (!importedRelTargets.has(rel)) {
      add(
        "no-unused-modules",
        rel,
        1,
        `Orphan module "${rel}" is never imported anywhere in src/; remove unused leftover code.`,
      );
    }
  }

  // Rule 22: Flag single-use internal helper functions (unnecessary boilerplate)
  for (const helper of internalHelpers) {
    const key = `${helper.file}:${helper.line}:${helper.name}`;
    if (reportedHelperKeys.has(key)) continue;
    if (helper.externalRefs <= 1) {
      add(
        "no-single-use-helpers",
        helper.file,
        helper.line,
        `Internal helper "${helper.name}" (${helper.lineSpan} lines) is only used ${helper.externalRefs === 0 ? "0 times" : "once"} in this file; inline it instead of adding single-use boilerplate.`,
      );
    }
  }

  const paths = Array.isArray(options.paths) ? options.paths : [];
  const rule = options.rule ?? null;
  const scopedViolations = violations.filter((v) => {
    if (rule && v.ruleId !== rule) return false;
    if (paths.length > 0 && !matchesPathPrefix(v.file, paths)) return false;
    return true;
  });

  return {
    ok: scopedViolations.length === 0,
    totalViolations: scopedViolations.length,
    violations: scopedViolations,
  };
}

function parseCliArgs(argv) {
  const args = {
    root: process.cwd(),
    json: false,
    verbose: false,
    rule: null,
    paths: [],
  };
  for (const arg of argv) {
    if (arg === "--json") args.json = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg.startsWith("--root=")) args.root = arg.slice("--root=".length);
    else if (arg.startsWith("--rule=")) args.rule = arg.slice("--rule=".length);
    else if (arg.startsWith("--path=")) {
      const raw = arg.slice("--path=".length);
      for (const p of raw.split(",")) {
        const norm = p.trim().replace(/\\/g, "/").replace(/^\.\//, "");
        if (norm) args.paths.push(norm);
      }
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const rootDir = path.resolve(args.root);
  const result = runArchitecturePatternAudit(rootDir, {
    paths: args.paths,
    rule: args.rule,
  });

  const filtered = result.violations;

  const byRule = new Map();
  for (const v of filtered) {
    const list = byRule.get(v.ruleId) ?? [];
    list.push(v);
    byRule.set(v.ruleId, list);
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: filtered.length === 0,
          totalViolations: filtered.length,
          summaryByRule: Object.fromEntries(
            Array.from(byRule.entries()).map(([k, list]) => [k, list.length]),
          ),
          violations: filtered,
        },
        null,
        2,
      ),
    );
  } else if (filtered.length === 0) {
    console.log("[tier1:arch-patterns] PASS — 0 architecture pattern violations found.");
  } else {
    console.log(
      `[tier1:arch-patterns] FAIL — ${filtered.length} violation(s) across ${byRule.size} rule(s):\n`,
    );
    const maxPerRule = args.verbose ? Infinity : 5;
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

  process.exit(filtered.length === 0 ? 0 : 1);
}

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
