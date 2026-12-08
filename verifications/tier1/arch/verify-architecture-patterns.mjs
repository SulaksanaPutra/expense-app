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

const BANNED_VERB_PREFIXES = ["append", "fetch", "load"];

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

function hasRecordNotFoundRethrow(block) {
  let hasInstanceCheck = false;
  let hasThrow = false;
  function walk(n) {
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
      ts.isIdentifier(n.right) &&
      n.right.text === "RecordNotFoundError"
    ) {
      hasInstanceCheck = true;
    }
    if (ts.isThrowStatement(n)) {
      hasThrow = true;
    }
    ts.forEachChild(n, walk);
  }
  walk(block);
  return hasInstanceCheck && hasThrow;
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
  for (const fullPath of allSrcFiles) {
    const rel = toPosixRel(rootDir, fullPath);
    const sf = parseSourceFile(fullPath);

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
    const isSessionService = rel === "src/services/session.service.ts";
    const isHttpErrorMapper =
      /^src\/lib\/errors\/.*(?:http|mapper).*\.ts$/.test(rel) ||
      rel === "src/lib/errors/http.ts";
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
        const lower = exp.name.toLowerCase();
        for (const banned of BANNED_VERB_PREFIXES) {
          if (lower.startsWith(banned) && exp.name.length > banned.length) {
            add(
              "standard-crud-verbs",
              rel,
              getLine(sf, exp.node),
              `Export "${exp.name}" uses banned verb prefix "${banned}" (ADR-0011 #11); use standard CRUD prefixes (get, list, create, update, delete).`,
            );
          }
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
    if (isService && !isSessionService) {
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
    function visit(node, loopDepth) {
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

      // Rule 15: No mutant types/interfaces outside src/types/ and src/dto/ (exempt session.service.ts cache plumbing)
      if (
        ((isAnyServiceFile && !isSessionService) || isAnyControllerFile || isRouteFile) &&
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node))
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

      // Rule 10: Banned verb prefixes on methods inside *Controller / *Service object literals
      if (
        (isController || isService) &&
        (ts.isMethodDeclaration(node) || ts.isPropertyAssignment(node)) &&
        ts.isIdentifier(node.name)
      ) {
        const methodName = node.name.text;
        const lower = methodName.toLowerCase();
        for (const banned of BANNED_VERB_PREFIXES) {
          if (lower.startsWith(banned) && methodName.length > banned.length) {
            add(
              "standard-crud-verbs",
              rel,
              getLine(sf, node),
              `Method "${methodName}" uses banned verb prefix "${banned}" (ADR-0011 #11); use standard CRUD verbs (get, list, create, update, delete).`,
            );
          }
        }
      }

      // Service-only checks (Rules 3, 4, 5, 6)
      if (isService && !isSessionService) {
        // Rule 3: No if (!supabase) or if (!userId) boilerplate
        if (ts.isIfStatement(node)) {
          if (isNullCheckCondition(node.expression, "supabase")) {
            add(
              "no-session-null-boilerplate",
              rel,
              getLine(sf, node),
              'Redundant "if (!supabase)" guard in service (ADR-0011 #3); getRequestSupabaseClient() must fail fast.',
            );
          } else if (isNullCheckCondition(node.expression, "userId")) {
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

      // Rule 14b: Controller thinness (no .slice() pagination or for/while loops in controllers)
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
      }

      // Rule 13: No magic domain strings in controllers & services
      if (
        (isController || (isService && !isSessionService)) &&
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

      const isAsyncMapCallback =
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "map" &&
        node.arguments.length >= 1 &&
        (ts.isArrowFunction(node.arguments[0]) ||
          ts.isFunctionExpression(node.arguments[0])) &&
        Boolean(
          node.arguments[0].modifiers?.some(
            (m) => m.kind === ts.SyntaxKind.AsyncKeyword,
          ),
        );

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
      ts.forEachChild(node, (child) => visit(child, nextLoopDepth));
    }

    visit(sf, 0);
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
